import time
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.app.main import app
from backend.app.core import database as db_core
from backend.app.core.security import create_access_token
from backend.app.db import init_db as init_db_module
from backend.app.db.models import (
    User,
    Regulation,
    RegulatoryRequirement,
    TechnicalControl,
    Project,
    AuditLog,
)


@pytest.fixture()
def isolated_cold_db(tmp_path, monkeypatch):
    db_path = tmp_path / "fresh_cold_start.db"
    assert not db_path.exists()

    engine = create_engine(
        f"sqlite:///{db_path}",
        connect_args={"check_same_thread": False, "timeout": 30},
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    monkeypatch.setattr(db_core, "engine", engine)
    monkeypatch.setattr(db_core, "SessionLocal", TestingSessionLocal)
    monkeypatch.setattr(init_db_module, "engine", engine)
    monkeypatch.setattr(init_db_module, "SessionLocal", TestingSessionLocal)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[db_core.get_db] = override_get_db
    yield {"db_path": db_path, "SessionLocal": TestingSessionLocal}
    app.dependency_overrides.pop(db_core.get_db, None)
    engine.dispose()


def test_fresh_database_initialization_does_not_deadlock(isolated_cold_db):
    start = time.monotonic()
    init_db_module.init_database()
    elapsed = time.monotonic() - start

    # Must complete well under SQLite lock timeout (30s) without deadlocking
    assert elapsed < 10.0, f"init_database took too long ({elapsed:.2f}s)"
    assert isolated_cold_db["db_path"].exists()

    db = isolated_cold_db["SessionLocal"]()
    try:
        assert db.query(User).filter(User.username == "admin", User.role == "ADMIN").count() == 1
        assert db.query(User).filter(User.username == "operator", User.role == "USER").count() == 1
        assert db.query(Regulation).count() == 3
        assert db.query(RegulatoryRequirement).count() > 0
        assert db.query(TechnicalControl).count() > 0
        assert db.query(Project).count() == 2

        audit_entries = db.query(AuditLog).all()
        assert len(audit_entries) == 1
        assert audit_entries[0].action == "INITIALIZE_REGULATORY_KNOWLEDGE_BASE"
        assert audit_entries[0].resource_id == "CORPUS-INDIA-V1"
    finally:
        db.close()

    client = TestClient(app)
    token = create_access_token({"sub": "admin", "role": "ADMIN", "id": "usr-admin-01"})
    verify_res = client.get("/api/v1/audit/verify", headers={"Authorization": f"Bearer {token}"})
    assert verify_res.status_code == 200
    assert verify_res.json()["valid"] is True
    assert verify_res.json()["entries_checked"] == 1


def test_init_database_idempotency(isolated_cold_db):
    init_db_module.init_database()

    db = isolated_cold_db["SessionLocal"]()
    try:
        first_counts = {
            "users": db.query(User).count(),
            "regulations": db.query(Regulation).count(),
            "requirements": db.query(RegulatoryRequirement).count(),
            "controls": db.query(TechnicalControl).count(),
            "projects": db.query(Project).count(),
            "audits": db.query(AuditLog).count(),
        }
    finally:
        db.close()

    # Second invocation must be idempotent without locks or duplicate seed errors
    init_db_module.init_database()

    db = isolated_cold_db["SessionLocal"]()
    try:
        second_counts = {
            "users": db.query(User).count(),
            "regulations": db.query(Regulation).count(),
            "requirements": db.query(RegulatoryRequirement).count(),
            "controls": db.query(TechnicalControl).count(),
            "projects": db.query(Project).count(),
            "audits": db.query(AuditLog).count(),
        }
        assert second_counts == first_counts
    finally:
        db.close()

    client = TestClient(app)
    token = create_access_token({"sub": "admin", "role": "ADMIN", "id": "usr-admin-01"})
    verify_res = client.get("/api/v1/audit/verify", headers={"Authorization": f"Bearer {token}"})
    assert verify_res.status_code == 200
    assert verify_res.json()["valid"] is True
