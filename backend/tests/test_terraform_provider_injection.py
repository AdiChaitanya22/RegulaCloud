import json
import os
import shutil
import subprocess
import tempfile
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.app.core.database import Base
from backend.app.db.models import (
    Project,
    Regulation,
    RegulatoryRequirement,
    RequirementControlMapping,
    TechnicalControl,
)
from backend.app.engines.compliance_engine import ComplianceEngine
from backend.app.engines.opa_evaluator import OPAPolicyEvaluator
from backend.app.engines.terraform_cli import TerraformCLI
from backend.app.engines.terraform_plan_adapter import TerraformPlanAdapter


REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SEEDS_DIR = os.path.join(REPO_ROOT, "backend", "app", "db", "seeds")

COMPACT_COMPLIANT_HCL = '''terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
      version = "6.67.0"
    }
  }
}

provider "aws" { region = "ap-south-1" }

resource "aws_db_instance" "demo_db" {
  identifier = "regulacloud-green-demo"
  allocated_storage = 20
  engine = "mysql"
  engine_version = "8.0"
  instance_class = "db.t3.micro"
  username = "testadmin"
  publicly_accessible = false
  storage_encrypted = true
  skip_final_snapshot = true
}

resource "aws_s3_bucket" "demo_bucket" {
  bucket = "regulacloud-green-demo-bucket"
}

resource "aws_s3_bucket_server_side_encryption_configuration" "demo_bucket_crypto" {
  bucket = aws_s3_bucket.demo_bucket.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "aws:kms"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "demo_pab" {
  bucket = aws_s3_bucket.demo_bucket.id
  block_public_acls = true
  block_public_policy = true
  ignore_public_acls = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_lifecycle_configuration" "demo_lifecycle" {
  bucket = aws_s3_bucket.demo_bucket.id
  rule {
    id = "retention"
    status = "Enabled"
    filter {}
    expiration { days = 365 }
  }
}

resource "aws_cloudwatch_log_group" "demo_logs" {
  name = "/regulacloud/green-demo"
  retention_in_days = 180
}

resource "aws_cloudtrail" "demo_trail" {
  name = "regulacloud-green-demo"
  s3_bucket_name = aws_s3_bucket.demo_bucket.id
  is_multi_region_trail = true
  include_global_service_events = true
  enable_logging = true
}

resource "aws_instance" "demo_server" {
  ami = "ami-12345678"
  instance_type = "t3.micro"
  metadata_options { http_tokens = "required" }
}

resource "aws_ebs_volume" "demo_volume" {
  availability_zone = "ap-south-1a"
  size = 8
  encrypted = true
}

resource "aws_kms_key" "demo_key" {
  description = "RegulaCloud green demonstration key"
  enable_key_rotation = true
}

resource "aws_iam_account_password_policy" "demo_password_policy" {
  minimum_password_length = 14
  require_lowercase_characters = true
  require_numbers = true
  require_uppercase_characters = true
  require_symbols = true
  allow_users_to_change_password = true
  password_reuse_prevention = 5
  max_password_age = 90
}

resource "aws_vpc_dhcp_options" "demo_dhcp" {
  domain_name = "ap-south-1.compute.internal"
  domain_name_servers = ["AmazonProvidedDNS"]
  ntp_servers = ["169.254.169.123"]
}
'''


def _validate_with_terraform_fmt_and_validate(hcl_text: str):
    providers_dir = os.path.abspath(
        os.path.join(REPO_ROOT, "backend", "app", "engines", ".terraform_providers")
    )
    with tempfile.TemporaryDirectory() as td:
        tf_file = os.path.join(td, "main.tf")
        with open(tf_file, "w", encoding="utf-8") as f:
            f.write(hcl_text)
        fmt_proc = subprocess.run(["terraform", "fmt", "-no-color", tf_file], capture_output=True, text=True)
        assert fmt_proc.returncode == 0, fmt_proc.stderr
        init_proc = subprocess.run(
            ["terraform", "init", "-input=false", "-no-color", "-backend=false", f"-plugin-dir={providers_dir}"],
            cwd=td,
            capture_output=True,
            text=True,
        )
        assert init_proc.returncode == 0, init_proc.stderr
        val_proc = subprocess.run(["terraform", "validate", "-json"], cwd=td, capture_output=True, text=True)
        assert val_proc.returncode == 0, val_proc.stdout + val_proc.stderr
        assert json.loads(val_proc.stdout)["valid"] is True


def test_case_a_multiline_provider_block_succeeds(tmp_path):
    hcl = '''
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

resource "aws_s3_bucket" "b" {
  bucket = "multiline-provider-test"
}
'''
    transformed, matched = TerraformCLI._inject_offline_aws_provider(hcl)
    assert matched is True
    assert 'skip_credentials_validation = true' in transformed
    assert 'region = "ap-south-1"' in transformed
    _validate_with_terraform_fmt_and_validate(transformed)

    (tmp_path / "main.tf").write_text(hcl, encoding="utf-8")
    res = TerraformCLI.generate_plan_json(str(tmp_path))
    assert res.success is True
    assert res.validation_status == "PASS"
    assert len(res.plan_json["planned_values"]["root_module"]["resources"]) == 1


def test_case_b_single_line_provider_block_succeeds(tmp_path):
    hcl = '''
terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "6.67.0"
    }
  }
}

provider "aws" { region = "ap-south-1" }

resource "aws_s3_bucket" "b" {
  bucket = "singleline-provider-test"
}
'''
    transformed, matched = TerraformCLI._inject_offline_aws_provider(hcl)
    assert matched is True
    assert 'region = "ap-south-1"\n}' in transformed
    _validate_with_terraform_fmt_and_validate(transformed)

    (tmp_path / "main.tf").write_text(hcl, encoding="utf-8")
    res = TerraformCLI.generate_plan_json(str(tmp_path))
    assert res.success is True
    assert res.validation_status == "PASS"
    resources = res.plan_json["planned_values"]["root_module"]["resources"]
    assert len(resources) == 1
    assert resources[0]["type"] == "aws_s3_bucket"


def test_case_c_resource_blocks_unchanged_by_provider_injection():
    hcl = '''provider "aws" { region = "ap-south-1" }

resource "aws_instance" "demo_server" {
  ami = "ami-12345678"
  instance_type = "t3.micro"
  metadata_options { http_tokens = "required" }
}

resource "aws_s3_bucket_lifecycle_configuration" "demo_lifecycle" {
  bucket = "my-bucket"
  rule {
    id = "retention"
    status = "Enabled"
    filter {}
    expiration { days = 365 }
  }
}
'''
    transformed, matched = TerraformCLI._inject_offline_aws_provider(hcl)
    assert matched is True
    orig_resources_part = hcl[hcl.index('resource "aws_instance"'):]
    new_resources_part = transformed[transformed.index('resource "aws_instance"'):]
    assert new_resources_part == orig_resources_part


def test_case_d_malformed_hcl_fails_closed_with_diagnostic_not_unparseable():
    tmpdir = tempfile.mkdtemp(prefix="rc_bad_hcl_")
    try:
        db_path = os.path.join(tmpdir, "test.db")
        infra_dir = os.path.join(tmpdir, "infra")
        app_dir = os.path.join(tmpdir, "app")
        os.makedirs(infra_dir, exist_ok=True)
        os.makedirs(app_dir, exist_ok=True)

        bad_hcl = '''
resource "aws_db_instance" "broken" {
  publicly_accessible =
}
'''
        with open(os.path.join(infra_dir, "main.tf"), "w", encoding="utf-8") as f:
            f.write(bad_hcl)
        with open(os.path.join(app_dir, "Clean.java"), "w", encoding="utf-8") as f:
            f.write("public class Clean {}")

        engine = create_engine(f"sqlite:///{db_path}", connect_args={"check_same_thread": False})
        Session = sessionmaker(bind=engine)
        Base.metadata.create_all(bind=engine)
        db = Session()

        for sf in ("india_dpdp_2023.json", "india_dpdp_rules_2025.json", "cert_in_2022.json"):
            with open(os.path.join(SEEDS_DIR, sf), "r", encoding="utf-8") as f:
                data = json.load(f)
                db.add(Regulation(**data["regulation"]))
                db.flush()
                for rq in data["requirements"]:
                    db.add(RegulatoryRequirement(regulation_id=data["regulation"]["id"], **rq))
        with open(os.path.join(SEEDS_DIR, "control_mappings.json"), "r", encoding="utf-8") as f:
            m = json.load(f)
            for c in m["controls"]:
                db.add(TechnicalControl(**c))
            db.flush()
            for mp in m["mappings"]:
                db.add(RequirementControlMapping(**mp))

        db.add(Project(
            id="proj-bad-hcl",
            name="BadHclProj",
            organization="RegulaCloud",
            sector="Healthcare",
            jurisdiction="India",
            data_categories=["personal_data", "health_data"],
            environment="production",
            cloud_provider="AWS",
            aws_region="ap-south-1",
            infrastructure_path=infra_dir,
            application_source_path=app_dir,
            hcl_content=bad_hcl,
            owner="operator",
        ))
        db.commit()

        res = ComplianceEngine.evaluate_compliance(db=db, project_id="proj-bad-hcl")
        assert res["overall_status"] == "FAIL"
        assert res["deployment_allowed"] is False
        assert res["terraform_validation_status"] == "ERROR"
        assert len(res["terraform_diagnostics"]) >= 1

        all_reasons = " | ".join(r.get("reason", "") for r in res["evaluations"])
        assert "exists but could not be parsed" not in all_reasons
        assert "Terraform plan generation failed during" in all_reasons

        db.close()
        engine.dispose()
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)


def test_case_e_full_compliant_compact_hcl_parses_all_12_resources(tmp_path):
    (tmp_path / "main.tf").write_text(COMPACT_COMPLIANT_HCL, encoding="utf-8")
    res = TerraformCLI.generate_plan_json(str(tmp_path))
    assert res.success is True
    assert res.validation_status == "PASS"

    planned_resources = res.plan_json.get("planned_values", {}).get("root_module", {}).get("resources", [])
    assert len(planned_resources) == 12
    expected_types = {
        "aws_db_instance",
        "aws_s3_bucket",
        "aws_s3_bucket_server_side_encryption_configuration",
        "aws_s3_bucket_public_access_block",
        "aws_s3_bucket_lifecycle_configuration",
        "aws_cloudwatch_log_group",
        "aws_cloudtrail",
        "aws_instance",
        "aws_ebs_volume",
        "aws_kms_key",
        "aws_iam_account_password_policy",
        "aws_vpc_dhcp_options",
    }
    assert {r["type"] for r in planned_resources} == expected_types

    adapted = TerraformPlanAdapter.adapt(res.plan_json)
    assert len(adapted["resource_changes"]) == 12
    opa_violations = OPAPolicyEvaluator.evaluate_terraform_plan(adapted)
    assert opa_violations == []
