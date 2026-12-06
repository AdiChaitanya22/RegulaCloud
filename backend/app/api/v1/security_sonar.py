from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import Dict, Any
from backend.app.core.database import get_db
from backend.app.core.auth import require_user
from backend.app.db.models import Project, User
from backend.app.engines.sonarqube_client import SonarQubeClient

router = APIRouter(prefix="/security", tags=["Application Security Scanner"])

client = SonarQubeClient()


def _authorize_and_scan(project_id: str, db: Session, current_user: User):
    project = db.query(Project).filter(Project.id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    if current_user.role != "ADMIN" and project.owner != current_user.username:
        raise HTTPException(
            status_code=403,
            detail="Forbidden: You do not have permission to access this project's security findings.",
        )

    sonar_key = getattr(project, "sonar_project_key", None) or project.id
    findings = client.fetch_project_findings(
        sonar_key,
        application_source_path=project.application_source_path,
    )
    return findings if findings is not None else []


@router.get("/findings")
def get_security_findings(
    project_key: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_user),
):
    return _authorize_and_scan(project_key, db, current_user)


@router.post("/scan")
def trigger_security_scan(
    payload: Dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_user),
):
    project_id = payload.get("projectId") or payload.get("project_id")
    if not project_id:
        raise HTTPException(status_code=400, detail="projectId is required")
    return _authorize_and_scan(project_id, db, current_user)
