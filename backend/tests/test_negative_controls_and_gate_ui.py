import json
import os
import re
import shutil
import tempfile
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.app.core.database import Base
from backend.app.db.models import (
    Regulation,
    RegulatoryRequirement,
    TechnicalControl,
    RequirementControlMapping,
    Project,
)
from backend.app.engines.compliance_engine import ComplianceEngine


REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SEEDS_DIR = os.path.join(REPO_ROOT, "backend", "app", "db", "seeds")
DEPLOY_TSX_PATH = os.path.join(REPO_ROOT, "frontend", "src", "pages", "Deploy.tsx")

BASE_COMPLIANT_HCL = '''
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

resource "aws_db_instance" "demo_db" {
  identifier          = "regulacloud-test-db"
  allocated_storage   = 20
  engine              = "mysql"
  engine_version      = "8.0"
  instance_class      = "db.t3.micro"
  username            = "testadmin"
  publicly_accessible = false
  storage_encrypted   = true
  skip_final_snapshot = true
}

resource "aws_s3_bucket" "demo_bucket" {
  bucket = "regulacloud-test-bucket"
}

resource "aws_s3_bucket_server_side_encryption_configuration" "demo_sse" {
  bucket = aws_s3_bucket.demo_bucket.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "demo_pab" {
  bucket                  = aws_s3_bucket.demo_bucket.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_lifecycle_configuration" "demo_lifecycle" {
  bucket = aws_s3_bucket.demo_bucket.id
  rule {
    id     = "retention"
    status = "Enabled"
    filter {}
    expiration {
      days = 365
    }
  }
}

resource "aws_cloudwatch_log_group" "demo_logs" {
  name              = "/regulacloud/test"
  retention_in_days = 180
}

resource "aws_cloudtrail" "demo_trail" {
  name                          = "regulacloud-test-trail"
  s3_bucket_name                = aws_s3_bucket.demo_bucket.id
  is_multi_region_trail         = true
  include_global_service_events = true
  enable_logging                = true
}

resource "aws_instance" "demo_server" {
  ami           = "ami-12345678"
  instance_type = "t3.micro"
  metadata_options {
    http_tokens = "required"
  }
}

resource "aws_ebs_volume" "demo_volume" {
  availability_zone = "ap-south-1a"
  size              = 8
  encrypted         = true
}

resource "aws_kms_key" "demo_key" {
  description         = "RegulaCloud test key"
  enable_key_rotation = true
}

resource "aws_iam_account_password_policy" "demo_password_policy" {
  minimum_password_length        = 14
  require_lowercase_characters   = true
  require_numbers                = true
  require_uppercase_characters   = true
  require_symbols                = true
  allow_users_to_change_password = true
  password_reuse_prevention      = 5
  max_password_age               = 90
}

resource "aws_vpc_dhcp_options" "demo_dhcp" {
  domain_name         = "ap-south-1.compute.internal"
  domain_name_servers = ["AmazonProvidedDNS"]
  ntp_servers         = ["169.254.169.123"]
}
'''

SAFE_SG_HCL = '''
resource "aws_security_group" "safe_sg" {
  name        = "safe-sg"
  description = "Restricted SG"
  ingress {
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["10.0.0.0/8"]
  }
}
'''

OPEN_SSH_SG_HCL = '''
resource "aws_security_group" "open_ssh_sg" {
  name        = "open-ssh-sg"
  description = "Unsafe SSH SG"
  ingress {
    from_port   = 22
    to_port     = 22
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
'''

OPEN_RDP_SG_HCL = '''
resource "aws_security_group" "open_rdp_sg" {
  name        = "open-rdp-sg"
  description = "Unsafe RDP SG"
  ingress {
    from_port   = 3389
    to_port     = 3389
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
'''

SAFE_IAM_POLICY_HCL = '''
resource "aws_iam_policy" "safe_policy" {
  name = "safe-least-priv-policy"
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject"]
        Resource = ["arn:aws:s3:::regulacloud-test-bucket/*"]
      }
    ]
  })
}
'''

WILDCARD_IAM_POLICY_HCL = '''
resource "aws_iam_policy" "wildcard_policy" {
  name = "unsafe-wildcard-policy"
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "*"
        Resource = "*"
      }
    ]
  })
}
'''

CLEAN_JAVA_SOURCE = '''package com.regulacloud.demo;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;

public final class PatientRecordController {
    public String findPatientName(Connection conn, String patientId) throws SQLException {
        try (PreparedStatement stmt = conn.prepareStatement("SELECT patient_name FROM patient_records WHERE patient_id = ?")) {
            stmt.setString(1, patientId);
            try (ResultSet rs = stmt.executeQuery()) {
                return rs.next() ? rs.getString("patient_name") : "Not found";
            }
        }
    }
}
'''


@pytest.fixture()
def seeded_env():
    tmpdir = tempfile.mkdtemp(prefix="rc_neg_ctrl_")
    db_path = os.path.join(tmpdir, "test.db")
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

    infra_dir = os.path.join(tmpdir, "infra")
    app_dir = os.path.join(tmpdir, "app")
    os.makedirs(infra_dir, exist_ok=True)
    os.makedirs(app_dir, exist_ok=True)
    with open(os.path.join(app_dir, "PatientRecordController.java"), "w", encoding="utf-8") as f:
        f.write(CLEAN_JAVA_SOURCE)

    proj = Project(
        id="proj-neg-ctrl-test",
        name="NegativeControlSemanticsTest",
        organization="RegulaCloud",
        sector="Healthcare",
        jurisdiction="India",
        data_categories=["personal_data", "health_data"],
        environment="production",
        cloud_provider="AWS",
        aws_region="ap-south-1",
        infrastructure_path=infra_dir,
        application_source_path=app_dir,
        owner="operator",
    )
    db.add(proj)
    db.commit()

    yield db, proj, infra_dir

    db.close()
    engine.dispose()
    shutil.rmtree(tmpdir, ignore_errors=True)


def _eval_hcl(db, proj, infra_dir, hcl_text: str):
    main_tf = os.path.join(infra_dir, "main.tf")
    with open(main_tf, "w", encoding="utf-8") as f:
        f.write(hcl_text)
    proj.hcl_content = hcl_text
    db.commit()
    return ComplianceEngine.evaluate_compliance(db=db, project_id=proj.id, hcl_code=hcl_text)


def _req_map(result):
    return {r["requirement_id"]: r for r in result["evaluations"]}


def test_case_a_and_e_absent_optional_sg_and_iam_policy_pass(seeded_env):
    db, proj, infra_dir = seeded_env
    res = _eval_hcl(db, proj, infra_dir, BASE_COMPLIANT_HCL)
    reqs = _req_map(res)

    assert len(res["opa_violations"]) == 0
    assert len(res["sonar_findings"]) == 0
    assert reqs["DPDP-2023-SEC8.1"]["status"] == "PASS"
    assert reqs["DPDPR-2025-R6.1"]["status"] == "PASS"
    assert res["failed_count"] == 0
    assert res["overall_status"] == "PASS"
    assert res["deployment_allowed"] is True


def test_case_b_safe_security_group_passes(seeded_env):
    db, proj, infra_dir = seeded_env
    res = _eval_hcl(db, proj, infra_dir, BASE_COMPLIANT_HCL + SAFE_SG_HCL)
    reqs = _req_map(res)

    assert len(res["opa_violations"]) == 0
    assert reqs["DPDP-2023-SEC8.1"]["status"] == "PASS"
    assert res["failed_count"] == 0
    assert res["deployment_allowed"] is True


def test_case_c_open_ssh_security_group_fails(seeded_env):
    db, proj, infra_dir = seeded_env
    res = _eval_hcl(db, proj, infra_dir, BASE_COMPLIANT_HCL + OPEN_SSH_SG_HCL)
    reqs = _req_map(res)

    opa_controls = {v["control_id"] for v in res["opa_violations"]}
    assert "CTRL-AWS-SG-NO-OPEN-SSH" in opa_controls
    assert reqs["DPDP-2023-SEC8.1"]["status"] == "FAIL"
    assert res["deployment_allowed"] is False
    assert res["overall_status"] == "FAIL"


def test_case_d_open_rdp_security_group_fails(seeded_env):
    db, proj, infra_dir = seeded_env
    res = _eval_hcl(db, proj, infra_dir, BASE_COMPLIANT_HCL + OPEN_RDP_SG_HCL)
    reqs = _req_map(res)

    opa_controls = {v["control_id"] for v in res["opa_violations"]}
    assert "CTRL-AWS-SG-NO-OPEN-RDP" in opa_controls
    assert reqs["DPDP-2023-SEC8.1"]["status"] == "FAIL"
    assert res["deployment_allowed"] is False
    assert res["overall_status"] == "FAIL"


def test_case_f_safe_iam_policy_passes(seeded_env):
    db, proj, infra_dir = seeded_env
    res = _eval_hcl(db, proj, infra_dir, BASE_COMPLIANT_HCL + SAFE_IAM_POLICY_HCL)
    reqs = _req_map(res)

    assert len(res["opa_violations"]) == 0
    assert reqs["DPDPR-2025-R6.1"]["status"] == "PASS"
    assert res["failed_count"] == 0
    assert res["deployment_allowed"] is True


def test_case_g_wildcard_iam_policy_fails(seeded_env):
    db, proj, infra_dir = seeded_env
    res = _eval_hcl(db, proj, infra_dir, BASE_COMPLIANT_HCL + WILDCARD_IAM_POLICY_HCL)
    reqs = _req_map(res)

    opa_controls = {v["control_id"] for v in res["opa_violations"]}
    assert "CTRL-AWS-IAM-NO-WILDCARD" in opa_controls
    assert reqs["DPDPR-2025-R6.1"]["status"] == "FAIL"
    assert res["deployment_allowed"] is False
    assert res["overall_status"] == "FAIL"


def test_case_h_mandatory_positive_safeguard_absent_still_fails_closed(seeded_env):
    db, proj, infra_dir = seeded_env
    # Remove mandatory aws_cloudwatch_log_group safeguard while keeping everything else compliant
    hcl_without_logs = re.sub(
        r'resource\s+"aws_cloudwatch_log_group"\s+"demo_logs"\s*\{[^}]*\}',
        "",
        BASE_COMPLIANT_HCL,
    )
    res = _eval_hcl(db, proj, infra_dir, hcl_without_logs)
    reqs = _req_map(res)

    assert reqs["CERTIN-2022-LOG-RETENTION"]["status"] == "FAIL"
    assert "aws_cloudwatch_log_group" in reqs["CERTIN-2022-LOG-RETENTION"]["reason"]
    assert res["failed_count"] >= 1
    assert res["deployment_allowed"] is False
    assert res["overall_status"] == "FAIL"


def test_deploy_tsx_removes_hardcoded_cwe89_and_uses_technical_findings_stage2():
    with open(DEPLOY_TSX_PATH, "r", encoding="utf-8") as f:
        src = f.read()

    assert "PatientRecordController.java" not in src
    assert "CWE-89" not in src
    assert "techFindingsCount = opaCount + sonarFindings.length" in src
    assert "techFindingsCount > 0 || appVerificationSource === 'UNAVAILABLE'" in src
    assert "techFindingsCount > 0\n                ? `${techFindingsCount} Technical Findings`" in src
    assert "applicableEvaluations.map" in src
