import json
import os
import shutil
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.app.main import app
from backend.app.core.database import Base, get_db
from backend.app.core.security import create_access_token, hash_password
from backend.app.core.hashing import compute_infrastructure_hash
from backend.app.db.models import (
    User,
    Regulation,
    RegulatoryRequirement,
    TechnicalControl,
    RequirementControlMapping,
    EvaluationRun,
)
from backend.app.api.v1 import projects as projects_api


FAILING_OPERATOR_TF = """terraform {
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

resource "aws_db_instance" "operator_test_db" {
  identifier          = "regulacloud-operator-test"
  allocated_storage   = 20
  engine              = "mysql"
  engine_version      = "8.0"
  instance_class      = "db.t3.micro"
  username            = "testadmin"
  publicly_accessible = true
  storage_encrypted   = false
  skip_final_snapshot = true
}

resource "aws_cloudwatch_log_group" "operator_test_logs" {
  name              = "/regulacloud/operator-test"
  retention_in_days = 30
}

resource "aws_instance" "operator_test_server" {
  ami           = "ami-12345678"
  instance_type = "t3.micro"

  metadata_options {
    http_tokens = "optional"
  }
}

resource "aws_ebs_volume" "operator_test_volume" {
  availability_zone = "ap-south-1a"
  size              = 8
  encrypted         = false
}

resource "aws_kms_key" "operator_test_key" {
  description         = "RegulaCloud operator test key"
  enable_key_rotation = false
}

resource "aws_security_group" "operator_test_sg" {
  name        = "regulacloud-operator-test-sg"
  description = "Intentional compliance test"

  ingress {
    description = "INTENTIONALLY INSECURE SSH"
    from_port   = 22
    to_port     = 22
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
"""


def _seed_regulatory_kb(db):
    seed_dir = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "app", "db", "seeds")
    )
    for filename in ["india_dpdp_2023.json", "india_dpdp_rules_2025.json", "cert_in_2022.json"]:
        with open(os.path.join(seed_dir, filename), "r", encoding="utf-8") as f:
            data = json.load(f)
        reg = Regulation(**data["regulation"])
        db.add(reg)
        db.flush()
        for req_data in data["requirements"]:
            db.add(RegulatoryRequirement(regulation_id=reg.id, **req_data))

    with open(os.path.join(seed_dir, "control_mappings.json"), "r", encoding="utf-8") as f:
        mapping_data = json.load(f)
    for ctrl in mapping_data["controls"]:
        db.add(TechnicalControl(**ctrl))
    db.flush()
    for m in mapping_data["mappings"]:
        db.add(RequirementControlMapping(**m))


@pytest.fixture()
def isolated_remediation_env(tmp_path, monkeypatch):
    db_file = tmp_path / "isolated_remediation.db"
    engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False},
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(projects_api, "UPLOAD_BASE_DIR", str(upload_dir))

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db

    db = TestingSessionLocal()
    _seed_regulatory_kb(db)
    db.add_all([
        User(
            id="usr-iso-admin",
            username="admin_iso",
            email="admin_iso@regulacloud.gov.in",
            hashed_password=hash_password("AdminPass123!"),
            role="ADMIN",
            is_active=True,
        ),
        User(
            id="usr-iso-op",
            username="operator_iso",
            email="op_iso@regulacloud.gov.in",
            hashed_password=hash_password("OpPass123!"),
            role="USER",
            is_active=True,
        ),
    ])
    db.commit()
    db.close()

    client = TestClient(app)
    yield {
        "client": client,
        "SessionLocal": TestingSessionLocal,
        "upload_dir": upload_dir,
        "op_headers": {"Authorization": f"Bearer {create_access_token({'sub': 'operator_iso'})}"},
        "admin_headers": {"Authorization": f"Bearer {create_access_token({'sub': 'admin_iso'})}"},
    }

    app.dependency_overrides.pop(get_db, None)
    engine.dispose()
    shutil.rmtree(upload_dir, ignore_errors=True)


def test_remediation_re_evaluation_uses_remediated_hcl(isolated_remediation_env):
    client = isolated_remediation_env["client"]
    SessionLocal = isolated_remediation_env["SessionLocal"]
    op_headers = isolated_remediation_env["op_headers"]

    # 1. Create own project as operator
    create_res = client.post(
        "/api/v1/projects",
        json={
            "name": "operator-reval-test",
            "organization": "Healthcare Services",
            "sector": "Healthcare",
            "cloud_provider": "AWS",
            "aws_region": "ap-south-1",
            "owner": "security team",
        },
        headers=op_headers,
    )
    assert create_res.status_code == 200, create_res.text
    project_id = create_res.json()["id"]

    # 2. Upload failing .tf artifact
    up_res = client.post(
        f"/api/v1/projects/{project_id}/upload/infrastructure",
        files={"file": ("operator_test.tf", FAILING_OPERATOR_TF.encode("utf-8"), "text/plain")},
        headers=op_headers,
    )
    assert up_res.status_code == 200, up_res.text

    # 3. Initial evaluation -> assert all 6 target controls + manual SSH fail in OPA
    eval_before = client.post(
        "/api/v1/compliance/evaluate",
        json={"project_id": project_id, "hcl_code": FAILING_OPERATOR_TF},
        headers=op_headers,
    )
    assert eval_before.status_code == 200, eval_before.text
    before_data = eval_before.json()
    before_opa = {v["control_id"] for v in before_data["opa_violations"]}
    expected_remediated_controls = {
        "CTRL-AWS-RDS-NO-PUBLIC",
        "CTRL-AWS-RDS-STORAGE-ENC",
        "CTRL-AWS-LOG-180D",
        "CTRL-AWS-EC2-IMDSV2",
        "CTRL-AWS-EBS-ENC",
        "CTRL-AWS-KMS-ROTATION",
    }
    assert expected_remediated_controls.issubset(before_opa)
    assert "CTRL-AWS-SG-NO-OPEN-SSH" in before_opa

    # 4. Remediate all 6 RL-supported actions
    rem_res = client.post(
        f"/api/v1/projects/{project_id}/remediate",
        json={
            "action_ids": [
                "ACT_DISABLE_RDS_PUBLIC",
                "ACT_ENABLE_RDS_ENC",
                "ACT_EXTEND_LOG_RETENTION_180",
                "ACT_ENFORCE_IMDSV2",
                "ACT_ENABLE_EBS_ENC",
                "ACT_ENABLE_KMS_ROTATION",
            ]
        },
        headers=op_headers,
    )
    assert rem_res.status_code == 200, rem_res.text
    rem_data = rem_res.json()
    remediated_hcl = rem_data["hcl_code"]

    # 5. Read stored HCL via API and physical disk file -> assert mutation persisted in both
    hcl_res = client.get(f"/api/v1/projects/{project_id}/hcl", headers=op_headers)
    assert hcl_res.status_code == 200
    assert hcl_res.json()["hcl_code"] == remediated_hcl
    disk_file = isolated_remediation_env["upload_dir"] / project_id / "infrastructure" / "operator_test.tf"
    assert disk_file.exists()
    assert disk_file.read_text(encoding="utf-8") == remediated_hcl
    assert "publicly_accessible = false" in remediated_hcl
    assert "storage_encrypted = true" in remediated_hcl
    assert "retention_in_days = 180" in remediated_hcl
    assert 'http_tokens = "required"' in remediated_hcl
    assert "encrypted = true" in remediated_hcl
    assert "enable_key_rotation = true" in remediated_hcl

    # 6. Re-evaluate -> assert all 6 remediated controls PASS and only manual SSH remains in OPA
    eval_after = client.post(
        "/api/v1/compliance/evaluate",
        json={"project_id": project_id, "hcl_code": remediated_hcl},
        headers=op_headers,
    )
    assert eval_after.status_code == 200, eval_after.text
    after_data = eval_after.json()
    after_opa = {v["control_id"] for v in after_data["opa_violations"]}
    assert expected_remediated_controls.isdisjoint(after_opa)
    assert after_opa == {"CTRL-AWS-SG-NO-OPEN-SSH"}
    assert after_data["evaluation_run_id"] != before_data["evaluation_run_id"]
    assert after_data["failed_count"] < before_data["failed_count"]

    certin_log_eval = next(
        e for e in after_data["evaluations"] if e["requirement_id"] == "CERTIN-2022-LOG-RETENTION"
    )
    assert certin_log_eval["status"] == "PASS"

    # 7. Assert new EvaluationRun exists with matching remediated infrastructure_hash
    db = SessionLocal()
    try:
        runs = (
            db.query(EvaluationRun)
            .filter(EvaluationRun.project_id == project_id)
            .order_by(EvaluationRun.evaluated_at.desc())
            .all()
        )
        assert len(runs) == 2
        latest_run = runs[0]
        assert latest_run.id == after_data["evaluation_run_id"]
        assert latest_run.evidence_payload["infrastructure_hash"] == compute_infrastructure_hash(remediated_hcl)
        assert latest_run.evidence_payload["plan_hash"] != runs[1].evidence_payload["plan_hash"]
    finally:
        db.close()

    # 8. Operator remains blocked from ADMIN-only deployment apply
    plan_res = client.post(
        "/api/v1/deployments/plan",
        json={"projectId": project_id, "hcl_code": remediated_hcl},
        headers=op_headers,
    )
    assert plan_res.status_code == 200
    dep_id = plan_res.json()["id"]
    apply_res = client.post(f"/api/v1/deployments/{dep_id}/apply", headers=op_headers)
    assert apply_res.status_code == 403
