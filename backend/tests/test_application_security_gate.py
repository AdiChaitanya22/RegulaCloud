import io
import json
import os
import shutil
import tempfile
import zipfile
from unittest.mock import MagicMock, patch
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.app.core.database import Base, get_db
from backend.app.core.security import hash_password
from backend.app.db.models import (
    Project,
    Regulation,
    RegulatoryRequirement,
    RequirementControlMapping,
    TechnicalControl,
    User,
)
from backend.app.engines.compliance_engine import ComplianceEngine
from backend.app.engines.sonarqube_client import SonarQubeClient
from backend.app.main import app


REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SEEDS_DIR = os.path.join(REPO_ROOT, "backend", "app", "db", "seeds")

COMPLIANT_INFRA_HCL = '''
terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "6.67.0"
    }
  }
}

provider "aws" {
  region = "ap-south-1"
}

resource "aws_db_instance" "db" {
  identifier          = "rc-app-sec-db"
  allocated_storage   = 20
  engine              = "mysql"
  engine_version      = "8.0"
  instance_class      = "db.t3.micro"
  username            = "adminuser"
  publicly_accessible = false
  storage_encrypted   = true
  skip_final_snapshot = true
}

resource "aws_s3_bucket" "b" {
  bucket = "rc-app-sec-bucket"
}

resource "aws_s3_bucket_server_side_encryption_configuration" "sse" {
  bucket = aws_s3_bucket.b.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "pab" {
  bucket                  = aws_s3_bucket.b.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_lifecycle_configuration" "lc" {
  bucket = aws_s3_bucket.b.id
  rule {
    id     = "ret"
    status = "Enabled"
    filter {}
    expiration {
      days = 365
    }
  }
}

resource "aws_cloudwatch_log_group" "logs" {
  name              = "/regulacloud/app-sec"
  retention_in_days = 180
}

resource "aws_cloudtrail" "trail" {
  name                          = "rc-app-sec-trail"
  s3_bucket_name                = aws_s3_bucket.b.id
  is_multi_region_trail         = true
  include_global_service_events = true
  enable_logging                = true
}

resource "aws_instance" "web" {
  ami           = "ami-12345678"
  instance_type = "t3.micro"
  metadata_options {
    http_tokens = "required"
  }
}

resource "aws_ebs_volume" "vol" {
  availability_zone = "ap-south-1a"
  size              = 8
  encrypted         = true
}

resource "aws_kms_key" "kms" {
  description         = "rc-app-sec-kms"
  enable_key_rotation = true
}

resource "aws_iam_account_password_policy" "pw" {
  minimum_password_length        = 14
  require_lowercase_characters   = true
  require_numbers                = true
  require_uppercase_characters   = true
  require_symbols                = true
  allow_users_to_change_password = true
  password_reuse_prevention      = 5
  max_password_age               = 90
}

resource "aws_vpc_dhcp_options" "dhcp" {
  domain_name         = "ap-south-1.compute.internal"
  domain_name_servers = ["AmazonProvidedDNS"]
  ntp_servers         = ["169.254.169.123"]
}
'''

CLEAN_JAVA = '''package com.regulacloud.demo;
import java.sql.*;
public class PatientRecordController {
    public String find(Connection conn, String id) throws SQLException {
        try (PreparedStatement ps = conn.prepareStatement("SELECT name FROM patients WHERE id = ?")) {
            ps.setString(1, id);
            try (ResultSet rs = ps.executeQuery()) { return rs.next() ? rs.getString(1) : ""; }
        }
    }
}
'''

VULN_SQLI_JAVA = '''package com.regulacloud.demo;
import java.sql.*;
public class VulnerableController {
    public void getPatient(Statement stmt, String id) throws SQLException {
        String q = "SELECT * FROM patients WHERE id = " + id;
        stmt.executeQuery(q);
    }
}
'''

VULN_CRYPTO_JAVA = '''package com.regulacloud.demo;
import javax.crypto.Cipher;
public class CryptoService {
    public Cipher weak() throws Exception {
        return Cipher.getInstance("DES/ECB/PKCS5Padding");
    }
}
'''


def _make_zip_bytes(filename: str, content: str) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(filename, content)
    return buf.getvalue()


@pytest.fixture()
def isolated_env(monkeypatch):
    tmpdir = tempfile.mkdtemp(prefix="rc_app_sec_gate_")
    db_path = os.path.join(tmpdir, "test.db")
    uploads_dir = os.path.join(tmpdir, "uploads", "projects")
    os.makedirs(uploads_dir, exist_ok=True)

    import backend.app.api.v1.projects as projects_mod
    monkeypatch.setattr(projects_mod, "UPLOAD_BASE_DIR", uploads_dir)
    monkeypatch.delenv("SONARQUBE_URL", raising=False)
    monkeypatch.delenv("SONARQUBE_TOKEN", raising=False)

    engine = create_engine(f"sqlite:///{db_path}", connect_args={"check_same_thread": False})
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)
    db = TestingSession()

    for seed_file in ("india_dpdp_2023.json", "india_dpdp_rules_2025.json", "cert_in_2022.json"):
        with open(os.path.join(SEEDS_DIR, seed_file), "r", encoding="utf-8") as f:
            data = json.load(f)
            reg = Regulation(**data["regulation"])
            db.add(reg)
            db.flush()
            for req in data["requirements"]:
                db.add(RegulatoryRequirement(regulation_id=reg.id, **req))

    with open(os.path.join(SEEDS_DIR, "control_mappings.json"), "r", encoding="utf-8") as f:
        mappings = json.load(f)
        for ctrl in mappings["controls"]:
            db.add(TechnicalControl(**ctrl))
        db.flush()
        for m in mappings["mappings"]:
            db.add(RequirementControlMapping(**m))

    db.add(User(
        id="u-op1",
        username="operator1",
        email="op1@test.local",
        hashed_password=hash_password("Pass123!"),
        role="USER",
        is_active=True,
    ))
    db.add(User(
        id="u-op2",
        username="operator2",
        email="op2@test.local",
        hashed_password=hash_password("Pass123!"),
        role="USER",
        is_active=True,
    ))
    db.add(User(
        id="u-adm",
        username="admin",
        email="adm@test.local",
        hashed_password=hash_password("Admin123!"),
        role="ADMIN",
        is_active=True,
    ))
    db.commit()

    def override_db():
        yield db

    app.dependency_overrides[get_db] = override_db
    client = TestClient(app)

    yield client, db, uploads_dir

    app.dependency_overrides.clear()
    db.close()
    engine.dispose()
    shutil.rmtree(tmpdir, ignore_errors=True)


def _login(client: TestClient, username: str, password: str) -> dict:
    r = client.post("/api/v1/auth/login", json={"username": username, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _create_project_with_infra(client: TestClient, headers: dict, name: str) -> str:
    p = client.post("/api/v1/projects", json={
        "name": name,
        "description": name,
        "organization": "RegulaCloud",
        "owner": "ignored",
        "jurisdiction": "India",
        "sector": "Healthcare",
        "data_categories": ["personal_data", "health_data"],
        "environment": "production",
        "cloud_provider": "AWS",
        "aws_region": "ap-south-1",
    }, headers=headers)
    assert p.status_code == 200, p.text
    pid = p.json()["id"]
    up = client.post(
        f"/api/v1/projects/{pid}/upload/infrastructure",
        files={"file": ("main.tf", COMPLIANT_INFRA_HCL.encode("utf-8"), "text/plain")},
        headers=headers,
    )
    assert up.status_code == 200, up.text
    return pid


def test_case_a_clean_java_zip_passes_via_local_static_fallback(isolated_env):
    client, db, uploads_dir = isolated_env
    h1 = _login(client, "operator1", "Pass123!")
    pid = _create_project_with_infra(client, h1, "CleanAppProj")

    zip_bytes = _make_zip_bytes("src/PatientRecordController.java", CLEAN_JAVA)
    up_app = client.post(
        f"/api/v1/projects/{pid}/upload/application",
        files={"file": ("clean_app.zip", zip_bytes, "application/zip")},
        headers=h1,
    )
    assert up_app.status_code == 200
    proj = db.query(Project).filter(Project.id == pid).first()
    assert proj.application_source_path == os.path.join(uploads_dir, pid, "application")

    ev = ComplianceEngine.evaluate_compliance(db=db, project_id=pid)
    assert ev["application_verification_source"] == "LOCAL_STATIC_FALLBACK"
    assert ev["sonar_findings"] == []
    r83 = next(r for r in ev["evaluations"] if r["requirement_id"] == "DPDPR-2025-R8.3")
    assert r83["status"] == "PASS"
    assert ev["overall_status"] == "PASS"
    assert ev["deployment_allowed"] is True


def test_case_b_vulnerable_sqli_java_zip_fails(isolated_env):
    client, db, _ = isolated_env
    h1 = _login(client, "operator1", "Pass123!")
    pid = _create_project_with_infra(client, h1, "SqliAppProj")

    zip_bytes = _make_zip_bytes("src/VulnerableController.java", VULN_SQLI_JAVA)
    client.post(
        f"/api/v1/projects/{pid}/upload/application",
        files={"file": ("sqli.zip", zip_bytes, "application/zip")},
        headers=h1,
    )

    ev = ComplianceEngine.evaluate_compliance(db=db, project_id=pid)
    assert ev["application_verification_source"] == "LOCAL_STATIC_FALLBACK"
    assert any(f["cwe"] == "CWE-89" and f["verification_source"] == "LOCAL_STATIC_FALLBACK" for f in ev["sonar_findings"])
    r83 = next(r for r in ev["evaluations"] if r["requirement_id"] == "DPDPR-2025-R8.3")
    assert r83["status"] == "FAIL"
    assert "Local static pattern scanner" in r83["reason"]
    assert ev["deployment_allowed"] is False


def test_case_c_weak_crypto_java_zip_fails(isolated_env):
    client, db, _ = isolated_env
    h1 = _login(client, "operator1", "Pass123!")
    pid = _create_project_with_infra(client, h1, "CryptoAppProj")

    zip_bytes = _make_zip_bytes("src/CryptoService.java", VULN_CRYPTO_JAVA)
    client.post(
        f"/api/v1/projects/{pid}/upload/application",
        files={"file": ("crypto.zip", zip_bytes, "application/zip")},
        headers=h1,
    )

    ev = ComplianceEngine.evaluate_compliance(db=db, project_id=pid)
    assert ev["application_verification_source"] == "LOCAL_STATIC_FALLBACK"
    assert any(f["cwe"] == "CWE-327" for f in ev["sonar_findings"])
    r83 = next(r for r in ev["evaluations"] if r["requirement_id"] == "DPDPR-2025-R8.3")
    assert r83["status"] == "FAIL"
    assert ev["deployment_allowed"] is False


def test_case_d_no_application_artifact_returns_unknown_and_accurate_reason(isolated_env):
    client, db, _ = isolated_env
    h1 = _login(client, "operator1", "Pass123!")
    pid = _create_project_with_infra(client, h1, "NoAppProj")

    ev = ComplianceEngine.evaluate_compliance(db=db, project_id=pid)
    assert ev["application_verification_source"] == "UNAVAILABLE"
    assert ev["unknown_count"] >= 1
    assert ev["deployment_allowed"] is False
    r83 = next(r for r in ev["evaluations"] if r["requirement_id"] == "DPDPR-2025-R8.3")
    assert r83["status"] == "UNKNOWN"
    assert "no application source artifact was provided" in r83["reason"].lower()
    assert "SonarQube verification service is unavailable" not in r83["reason"]


def test_case_e_and_f_sonar_http_200_empty_and_nonempty_do_not_fall_through():
    with tempfile.TemporaryDirectory() as vuln_dir:
        with open(os.path.join(vuln_dir, "VulnerableController.java"), "w", encoding="utf-8") as f:
            f.write(VULN_SQLI_JAVA)

        client = SonarQubeClient(base_url="https://sonar.example.local", token="tok")

        # Case E: HTTP 200 + issues=[] MUST return [] without falling through to vuln_dir
        mock_empty = MagicMock(status_code=200)
        mock_empty.json.return_value = {"issues": []}
        with patch("backend.app.engines.sonarqube_client.requests.get", return_value=mock_empty):
            res_empty = client.fetch_project_findings("proj-x", application_source_path=vuln_dir)
        assert res_empty == []
        assert client.last_verification_source == "SONARQUBE"

        # Case F: HTTP 200 + findings returns findings tagged SONARQUBE
        mock_vuln = MagicMock(status_code=200)
        mock_vuln.json.return_value = {
            "issues": [
                {
                    "key": "AX1",
                    "severity": "CRITICAL",
                    "message": "SQLi",
                    "component": "proj-x:src/App.java",
                    "line": 12,
                    "rule": "javasecurity:S3649",
                    "tags": ["cwe-89"],
                    "status": "OPEN",
                }
            ]
        }
        with patch("backend.app.engines.sonarqube_client.requests.get", return_value=mock_vuln):
            res_vuln = client.fetch_project_findings("proj-x", application_source_path=vuln_dir)
        assert len(res_vuln) == 1
        assert res_vuln[0]["verification_source"] == "SONARQUBE"
        assert res_vuln[0]["cwe"] == "CWE-89"
        assert client.last_verification_source == "SONARQUBE"


def test_case_g_sonar_unreachable_scans_uploaded_app_only():
    with tempfile.TemporaryDirectory() as app_dir:
        with open(os.path.join(app_dir, "PatientRecordController.java"), "w", encoding="utf-8") as f:
            f.write(CLEAN_JAVA)

        client = SonarQubeClient(base_url="http://127.0.0.1:59999", token="tok")
        res = client.fetch_project_findings("proj-g", application_source_path=app_dir)
        assert res == []
        assert client.last_verification_source == "LOCAL_STATIC_FALLBACK"


def test_case_h_project_isolation_and_security_api_rbac(isolated_env):
    client, _, _ = isolated_env
    h1 = _login(client, "operator1", "Pass123!")
    h2 = _login(client, "operator2", "Pass123!")
    hadm = _login(client, "admin", "Admin123!")

    pid_a = _create_project_with_infra(client, h1, "ProjA")
    pid_b = _create_project_with_infra(client, h2, "ProjB")

    # Project A gets clean Java, Project B gets vulnerable Java
    client.post(
        f"/api/v1/projects/{pid_a}/upload/application",
        files={"file": ("clean.zip", _make_zip_bytes("Clean.java", CLEAN_JAVA), "application/zip")},
        headers=h1,
    )
    client.post(
        f"/api/v1/projects/{pid_b}/upload/application",
        files={"file": ("vuln.zip", _make_zip_bytes("Vuln.java", VULN_SQLI_JAVA), "application/zip")},
        headers=h2,
    )

    # Unauthenticated blocked -> 401
    assert client.get(f"/api/v1/security/findings?project_key={pid_a}").status_code == 401
    assert client.post("/api/v1/security/scan", json={"projectId": pid_a}).status_code == 401

    # Owner A sees 0 findings on Project A; cannot scan Project B -> 403
    ra = client.get(f"/api/v1/security/findings?project_key={pid_a}", headers=h1)
    assert ra.status_code == 200 and ra.json() == []
    assert client.get(f"/api/v1/security/findings?project_key={pid_b}", headers=h1).status_code == 403
    assert client.post("/api/v1/security/scan", json={"projectId": pid_b}, headers=h1).status_code == 403

    # Owner B sees CWE-89 on Project B; Admin can inspect Project B -> 200
    rb = client.post("/api/v1/security/scan", json={"projectId": pid_b}, headers=h2)
    assert rb.status_code == 200 and len(rb.json()) == 1 and rb.json()[0]["cwe"] == "CWE-89"
    assert client.get(f"/api/v1/security/findings?project_key={pid_b}", headers=hadm).status_code == 200

    # Re-uploading clean ZIP to Project B clears previous vulnerable file
    client.post(
        f"/api/v1/projects/{pid_b}/upload/application",
        files={"file": ("clean2.zip", _make_zip_bytes("Clean.java", CLEAN_JAVA), "application/zip")},
        headers=h2,
    )
    rb_after = client.post("/api/v1/security/scan", json={"projectId": pid_b}, headers=h2)
    assert rb_after.status_code == 200 and rb_after.json() == []


def test_frontend_terminology_accurately_reflects_local_scanner():
    with open(os.path.join(REPO_ROOT, "frontend", "src", "pages", "Deploy.tsx"), "r", encoding="utf-8") as f:
        deploy_src = f.read()
    with open(os.path.join(REPO_ROOT, "frontend", "src", "pages", "Compliance.tsx"), "r", encoding="utf-8") as f:
        comp_src = f.read()
    with open(os.path.join(REPO_ROOT, "frontend", "src", "pages", "SecurityScanner.tsx"), "r", encoding="utf-8") as f:
        scanner_src = f.read()

    assert "REAL SONARQUBE" not in comp_src
    assert "Regex-Based SAST" not in scanner_src
    assert "OPA & APPLICATION SECURITY GATE" in deploy_src
    assert "LOCAL_STATIC_FALLBACK" in deploy_src
    assert "Application Security: Local static analysis found 0 critical SQLi/XSS findings (PASS)." in deploy_src
