import os
import shutil
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.app.main import app
from backend.app.core.database import Base, get_db
from backend.app.core.security import create_access_token, hash_password
from backend.app.db.models import User, Project
from backend.app.api.v1 import projects as projects_api


@pytest.fixture()
def isolated_env(tmp_path, monkeypatch):
    db_file = tmp_path / "isolated_ownership.db"
    engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False}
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
    admin_user = User(
        id="usr-iso-admin",
        username="admin_iso",
        email="admin_iso@regulacloud.gov.in",
        hashed_password=hash_password("AdminPass123!"),
        role="ADMIN",
        is_active=True,
    )
    op1 = User(
        id="usr-iso-op1",
        username="operator_one",
        email="op1@regulacloud.gov.in",
        hashed_password=hash_password("OpPass123!"),
        role="USER",
        is_active=True,
    )
    op2 = User(
        id="usr-iso-op2",
        username="operator_two",
        email="op2@regulacloud.gov.in",
        hashed_password=hash_password("OpPass123!"),
        role="USER",
        is_active=True,
    )
    db.add_all([admin_user, op1, op2])
    db.commit()
    db.close()

    client = TestClient(app)
    yield {
        "client": client,
        "SessionLocal": TestingSessionLocal,
        "admin_headers": {"Authorization": f"Bearer {create_access_token({'sub': 'admin_iso'})}"},
        "op1_headers": {"Authorization": f"Bearer {create_access_token({'sub': 'operator_one'})}"},
        "op2_headers": {"Authorization": f"Bearer {create_access_token({'sub': 'operator_two'})}"},
    }

    app.dependency_overrides.pop(get_db, None)
    engine.dispose()
    shutil.rmtree(upload_dir, ignore_errors=True)


def _create_project(client: TestClient, headers: dict, name: str, owner_label: str = "security team") -> dict:
    res = client.post(
        "/api/v1/projects",
        json={
            "name": name,
            "organization": "Healthcare Services",
            "sector": "Healthcare",
            "cloud_provider": "AWS",
            "aws_region": "ap-south-1",
            "owner": owner_label,
        },
        headers=headers,
    )
    assert res.status_code == 200, res.text
    return res.json()


def test_user_can_upload_artifact_to_own_project(isolated_env):
    client = isolated_env["client"]
    op1_headers = isolated_env["op1_headers"]

    # Even if UI passes a display label like "security team", backend sets owner=current_user.username
    proj = _create_project(client, op1_headers, "abc", owner_label="security team")
    assert proj["owner"] == "operator_one"

    # Operator can see their own project in list
    list_res = client.get("/api/v1/projects", headers=op1_headers)
    assert list_res.status_code == 200
    assert any(p["id"] == proj["id"] for p in list_res.json())

    # Operator can upload .tf artifact to their own project
    tf_bytes = b'resource "aws_s3_bucket" "op_bucket" {\n  bucket = "op-own-bucket"\n}\n'
    up_res = client.post(
        f"/api/v1/projects/{proj['id']}/upload/infrastructure",
        files={"file": ("operator_test.tf", tf_bytes, "text/plain")},
        headers=op1_headers,
    )
    assert up_res.status_code == 200, up_res.text

    # Operator can read their own project's HCL
    hcl_res = client.get(f"/api/v1/projects/{proj['id']}/hcl", headers=op1_headers)
    assert hcl_res.status_code == 200
    assert "op-own-bucket" in hcl_res.json()["hcl_code"]


def test_user_cannot_upload_artifact_to_other_project(isolated_env):
    client = isolated_env["client"]
    op1_headers = isolated_env["op1_headers"]
    op2_headers = isolated_env["op2_headers"]
    admin_headers = isolated_env["admin_headers"]

    op2_proj = _create_project(client, op2_headers, "op2-proj")
    admin_proj = _create_project(client, admin_headers, "admin-proj", owner_label="admin_iso")

    # Operator 1 -> Operator 2 project => 403
    res_other_op = client.post(
        f"/api/v1/projects/{op2_proj['id']}/upload/infrastructure",
        files={"file": ("evil.tf", b'resource "aws_s3_bucket" "x" {}', "text/plain")},
        headers=op1_headers,
    )
    assert res_other_op.status_code == 403

    # Operator 1 -> Admin project => 403
    res_admin = client.post(
        f"/api/v1/projects/{admin_proj['id']}/upload/infrastructure",
        files={"file": ("evil.tf", b'resource "aws_s3_bucket" "x" {}', "text/plain")},
        headers=op1_headers,
    )
    assert res_admin.status_code == 403

    # Unauthenticated upload & create => 401
    res_unauth_create = client.post(
        "/api/v1/projects",
        json={"name": "anon", "organization": "Org", "aws_region": "ap-south-1"},
    )
    assert res_unauth_create.status_code == 401

    res_unauth_upload = client.post(
        f"/api/v1/projects/{op2_proj['id']}/upload/infrastructure",
        data={"hcl_code": 'resource "aws_s3_bucket" "x" {}'},
    )
    assert res_unauth_upload.status_code == 401


def test_admin_can_upload_artifact_to_any_project(isolated_env):
    client = isolated_env["client"]
    op1_headers = isolated_env["op1_headers"]
    admin_headers = isolated_env["admin_headers"]

    op1_proj = _create_project(client, op1_headers, "op1-owned-proj")
    admin_proj = _create_project(client, admin_headers, "admin-owned-proj", owner_label="Custom Team")
    assert admin_proj["owner"] == "Custom Team"

    # Admin -> operator's project => 200
    res_op = client.post(
        f"/api/v1/projects/{op1_proj['id']}/upload/infrastructure",
        data={"hcl_code": 'resource "aws_s3_bucket" "admin_fix" {}'},
        headers=admin_headers,
    )
    assert res_op.status_code == 200, res_op.text

    # Admin -> admin project => 200
    res_adm = client.post(
        f"/api/v1/projects/{admin_proj['id']}/upload/infrastructure",
        data={"hcl_code": 'resource "aws_s3_bucket" "adm_bucket" {}'},
        headers=admin_headers,
    )
    assert res_adm.status_code == 200, res_adm.text
