import hashlib
import json
import os
import tempfile
from datetime import datetime, timezone
from typing import Dict, Any, List
from sqlalchemy.orm import Session
from backend.app.db.models import (
    RegulatoryRequirement,
    RequirementControlMapping,
    TechnicalControl,
    EvaluationRun,
    RequirementEvaluation,
    Project
)
from backend.app.engines.applicability_engine import ApplicabilityEngine
from backend.app.engines.opa_evaluator import OPAPolicyEvaluator
from backend.app.engines.sonarqube_client import SonarQubeClient
from backend.app.engines.terraform_engine import TerraformEngine
from backend.app.core.hashing import compute_application_hash, compute_infrastructure_hash

class ComplianceEngine:
    """
    Central authoritative deterministic compliance engine.
    Calculates PASS, FAIL, UNKNOWN, NOT_APPLICABLE states and computes verifiable evidence hashes.
    """

    @classmethod
    def evaluate_compliance(
        cls,
        db: Session,
        project_id: str,
        hcl_code: str = None,
        tfplan_json: Dict[str, Any] = None,
        sonar_project_key: str = None,
        trigger_type: str = "PRE_DEPLOY"
    ) -> Dict[str, Any]:
        project = db.query(Project).filter(Project.id == project_id).first()
        if not project:
            raise ValueError(f"Project with ID '{project_id}' not found.")

        # 1. Applicability Engine Evaluation
        project_profile = {
            "jurisdiction": project.jurisdiction,
            "sector": project.sector,
            "data_categories": project.data_categories or [],
            "environment": project.environment,
            "cloud_provider": project.cloud_provider
        }
        applicable_reqs = ApplicabilityEngine.evaluate_applicability(project_profile, db)
        applicable_req_ids = {r["requirement_id"]: r for r in applicable_reqs}

        # 2. Collect Evidence
        # Evidence A: OPA / Terraform Plan Evaluation
        hcl_code_to_use = hcl_code or project.hcl_content
        terraform_evaluation_source = "TERRAFORM_SYNTHETIC_FALLBACK"
        terraform_validation_status = "PASS"
        terraform_diagnostics = []
        terraform_failure_message = ""

        native_plan_json = None
        if not tfplan_json and hcl_code_to_use:
            # Attempt Native Terraform Pipeline
            if project.infrastructure_path:
                from backend.app.engines.terraform_cli import TerraformCLI
                from backend.app.engines.terraform_plan_adapter import TerraformPlanAdapter

                # Check whether on-disk .tf files match hcl_code_to_use; if caller passed
                # overridden HCL or disk is out of sync, evaluate hcl_code_to_use in isolation.
                disk_tf_files: List[str] = []
                if os.path.exists(project.infrastructure_path):
                    for root, _, files in os.walk(project.infrastructure_path):
                        for fname in files:
                            if fname.endswith(".tf"):
                                disk_tf_files.append(os.path.join(root, fname))
                disk_tf_files.sort()
                disk_hcl = "\n\n".join(open(p, "r", encoding="utf-8").read() for p in disk_tf_files) if disk_tf_files else ""

                if disk_tf_files and disk_hcl.strip() == hcl_code_to_use.strip():
                    cli_res = TerraformCLI.generate_plan_json(project.infrastructure_path)
                else:
                    with tempfile.TemporaryDirectory() as tmp_infra_dir:
                        with open(os.path.join(tmp_infra_dir, "main.tf"), "w", encoding="utf-8") as tf_out:
                            tf_out.write(hcl_code_to_use)
                        cli_res = TerraformCLI.generate_plan_json(tmp_infra_dir)
                
                if cli_res.success:
                    native_plan_json = cli_res.plan_json
                    tfplan_json = TerraformPlanAdapter.adapt(native_plan_json)
                    terraform_evaluation_source = "TERRAFORM_NATIVE_PLAN"
                else:
                    # Fail-closed on Terraform processing error and surface exact diagnostic
                    tfplan_json = {"resource_changes": []}
                    terraform_evaluation_source = "TERRAFORM_NATIVE_PLAN"
                    terraform_validation_status = cli_res.validation_status
                    terraform_diagnostics = cli_res.diagnostics
                    error_diags = [
                        d for d in (cli_res.diagnostics or []) if d.get("severity") == "error"
                    ] or (cli_res.diagnostics or [])
                    diag_parts = []
                    for d in error_diags:
                        summary = (d.get("summary") or "").strip()
                        detail = (d.get("detail") or "").strip()
                        if summary and detail and detail not in summary:
                            diag_parts.append(f"{summary}: {detail}")
                        elif detail or summary:
                            diag_parts.append(detail or summary)
                    diag_text = "; ".join(diag_parts) or (cli_res.stderr or "").strip() or "Unknown Terraform error"
                    terraform_failure_message = f"Terraform plan generation failed during {cli_res.failure_stage}: {diag_text}"
            else:
                tfplan_json = TerraformEngine.hcl_to_plan_json(hcl_code_to_use)
        elif not tfplan_json:
            # Generate default plan for project
            default_hcl = TerraformEngine.generate_compliant_hcl({
                "aws_region": project.aws_region,
                "environment": project.environment
            })
            tfplan_json = TerraformEngine.hcl_to_plan_json(default_hcl)

        # Compute deterministic plan hash
        plan_hash = hashlib.sha256(json.dumps(native_plan_json or tfplan_json, sort_keys=True, separators=(',', ':')).encode()).hexdigest()

        opa_violations = OPAPolicyEvaluator.evaluate_terraform_plan(tfplan_json)

        # Evidence B: Application Security Evidence (External SonarQube or Local Static Pattern Scanner)
        sonar_client = SonarQubeClient()
        sonar_findings = sonar_client.fetch_project_findings(
            sonar_project_key or project.id, 
            application_source_path=project.application_source_path
        )
        app_verification_source = getattr(
            sonar_client,
            "last_verification_source",
            "UNAVAILABLE" if sonar_findings is None else "LOCAL_STATIC_FALLBACK",
        )
        app_unavailable_reason = getattr(sonar_client, "last_unavailable_reason", "") or (
            "Application security evidence is unavailable because no application source artifact was provided "
            "and no external verification result is available."
        )

        # 3. Deterministic Evaluation of All Requirements
        all_db_reqs = db.query(RegulatoryRequirement).all()
        
        req_evaluations: List[Dict[str, Any]] = []
        passed_count = 0
        failed_count = 0
        unknown_count = 0
        not_applicable_count = 0
        is_deployment_blocked = False

        for req in all_db_reqs:
            if req.id not in applicable_req_ids:
                req_evaluations.append({
                    "requirement_id": req.id,
                    "title": req.title,
                    "regulation_id": req.regulation_id,
                    "status": "NOT_APPLICABLE",
                    "mandatory": req.mandatory,
                    "reason": "Not applicable to current project profile or jurisdiction scope.",
                    "findings": []
                })
                not_applicable_count += 1
                continue

            app_info = applicable_req_ids[req.id]
            mappings = db.query(RequirementControlMapping).filter(
                RequirementControlMapping.requirement_id == req.id
            ).all()

            if not mappings:
                req_evaluations.append({
                    "requirement_id": req.id,
                    "title": req.title,
                    "regulation_id": req.regulation_id,
                    "status": "UNKNOWN",
                    "mandatory": req.mandatory,
                    "reason": "No approved technical control mapping exists for this requirement.",
                    "findings": []
                })
                unknown_count += 1
                if req.mandatory:
                    is_deployment_blocked = True
                continue

            req_status = "PASS"
            req_findings = []
            reasons = []

            for m in mappings:
                control = db.query(TechnicalControl).filter(TechnicalControl.id == m.control_id).first()
                if not control:
                    continue

                if control.verification_source == "OPA_TERRAFORM":
                    if terraform_validation_status != "PASS":
                        req_status = "FAIL"
                        err_msg = terraform_failure_message or "Terraform plan generation failed."
                        req_findings.append({
                            "source": "TERRAFORM_CLI",
                            "control_id": control.id,
                            "resource": "terraform",
                            "actual": terraform_validation_status,
                            "expected": "VALID_TERRAFORM_PLAN",
                            "explanation": err_msg,
                        })
                        if err_msg not in reasons:
                            reasons.append(err_msg)
                        continue

                    matching_opa = [v for v in opa_violations if v.get("control_id") == control.id]
                    if matching_opa:
                        req_status = "FAIL"
                        for v in matching_opa:
                            req_findings.append({
                                "source": "OPA",
                                "control_id": control.id,
                                "resource": v.get("resource"),
                                "actual": v.get("actual"),
                                "expected": v.get("expected"),
                                "explanation": v.get("explanation")
                            })
                            reasons.append(v.get("explanation"))
                    else:
                        # Fail-closed check for mandatory safeguards; negative prohibition controls
                        # (resource_presence_required=False) require zero violating resources and pass
                        # when absent, while still failing if present but unparseable.
                        expected_state = control.expected_state or {}
                        required_resource_type = expected_state.get("resource_type")
                        resource_presence_required = expected_state.get("resource_presence_required", True)
                        
                        if required_resource_type:
                            import re
                            hcl_resources = set(re.findall(r'resource\s+"([^"]+)"', hcl_code_to_use or ""))
                            parsed_resources = set(r.get("type") for r in tfplan_json.get("resource_changes", []))
                            
                            if required_resource_type not in hcl_resources:
                                if resource_presence_required:
                                    req_status = "FAIL"
                                    reasons.append(f"Required safeguard resource '{required_resource_type}' is missing from the infrastructure.")
                                    req_findings.append({
                                        "source": "OPA",
                                        "control_id": control.id,
                                        "resource": "global",
                                        "actual": "missing",
                                        "expected": required_resource_type,
                                        "explanation": f"Required safeguard '{required_resource_type}' is missing."
                                    })
                            elif required_resource_type not in parsed_resources:
                                req_status = "UNKNOWN"
                                reasons.append(f"Resource '{required_resource_type}' exists but could not be parsed for evaluation.")
                                req_findings.append({
                                    "source": "OPA",
                                    "control_id": control.id,
                                    "resource": "global",
                                    "actual": "unparseable",
                                    "expected": required_resource_type,
                                    "explanation": f"Required policy could not be evaluated for '{required_resource_type}'."
                                })

                elif control.verification_source == "SONARQUBE":
                    if sonar_findings is None:
                        req_status = "UNKNOWN"
                        reasons.append(app_unavailable_reason)
                    else:
                        # Check for Critical/Blocker vulnerabilities and statutory CWE flaws (SQLi, XSS, Weak Crypto)
                        critical_sonar = [
                            f for f in sonar_findings 
                            if f.get("severity") in ["Critical", "Blocker"] or f.get("cwe") in ["CWE-89", "CWE-79", "CWE-327"]
                        ]
                        if critical_sonar:
                            req_status = "FAIL"
                            for cs in critical_sonar:
                                finding_source = cs.get("verification_source", app_verification_source)
                                req_findings.append({
                                    "source": finding_source,
                                    "control_id": control.id,
                                    "file": cs.get("file"),
                                    "line": cs.get("line"),
                                    "rule": cs.get("rule"),
                                    "title": cs.get("title"),
                                    "cwe": cs.get("cwe"),
                                    "verification_source": finding_source,
                                })
                                source_label = (
                                    "External SonarQube finding"
                                    if finding_source == "SONARQUBE"
                                    else "Local static pattern scanner finding"
                                )
                                reasons.append(f"{source_label}: {cs.get('title')} at {cs.get('file')}:{cs.get('line')}")

            if req_status == "FAIL":
                failed_count += 1
                if req.mandatory:
                    is_deployment_blocked = True
            elif req_status == "UNKNOWN":
                unknown_count += 1
                if req.mandatory:
                    is_deployment_blocked = True
            else:
                passed_count += 1

            req_evaluations.append({
                "requirement_id": req.id,
                "title": req.title,
                "regulation_id": req.regulation_id,
                "status": req_status,
                "mandatory": req.mandatory,
                "reason": "; ".join(reasons) if reasons else app_info["reason"],
                "findings": req_findings
            })

        # Check for unmapped resources
        import re
        hcl_resources = set(re.findall(r'resource\s+"([^"]+)"', hcl_code_to_use or ""))
        parsed_resources = set(r.get("type") for r in tfplan_json.get("resource_changes", []))
        
        required_resource_types = set()
        for req in all_db_reqs:
            if req.id in applicable_req_ids:
                mappings = db.query(RequirementControlMapping).filter(RequirementControlMapping.requirement_id == req.id).all()
                for m in mappings:
                    control = db.query(TechnicalControl).filter(TechnicalControl.id == m.control_id).first()
                    if control and control.verification_source == "OPA_TERRAFORM":
                        rtype = (control.expected_state or {}).get("resource_type")
                        if rtype:
                            required_resource_types.add(rtype)

        unsupported_resources = hcl_resources - required_resource_types
        for ur in unsupported_resources:
            req_evaluations.append({
                "requirement_id": f"UNSUPPORTED-{ur.upper()}",
                "title": f"Unsupported Resource: {ur}",
                "regulation_id": "SYSTEM",
                "status": "NOT_APPLICABLE",
                "mandatory": False,
                "reason": f"Resource '{ur}' has no applicable policy.",
                "findings": []
            })
            not_applicable_count += 1

        # Calculate compliance score
        applicable_total = passed_count + failed_count + unknown_count
        score = (passed_count / applicable_total * 100.0) if applicable_total > 0 else 100.0
        overall_status = "FAIL" if is_deployment_blocked else ("PASS" if failed_count == 0 and unknown_count == 0 else "REVIEW_REQUIRED")

        # Enforce fail-closed if terraform processing failed
        if terraform_validation_status != "PASS":
            is_deployment_blocked = True
            overall_status = "FAIL"

        # 4. Generate Cryptographic Evidence Hash
        infra_hash = compute_infrastructure_hash(hcl_code_to_use or "")
        app_hash = compute_application_hash(project.application_source_path)

        evidence_payload = {
            "project_id": project_id,
            "score": score,
            "overall_status": overall_status,
            "deployment_allowed": not is_deployment_blocked,
            "passed": passed_count,
            "failed": failed_count,
            "unknown": unknown_count,
            "hcl_code": hcl_code_to_use or "",
            "infrastructure_hash": infra_hash,
            "application_source_hash": app_hash,
            "plan_hash": plan_hash,
            "terraform_evaluation_source": terraform_evaluation_source,
            "terraform_validation_status": terraform_validation_status,
            "terraform_diagnostics": terraform_diagnostics,
            "opa_violations": opa_violations,
            "sonar_findings": sonar_findings or [],
            "application_verification_source": app_verification_source,
            "timestamp": datetime.now(timezone.utc).isoformat()
        }
        if native_plan_json is not None:
            evidence_payload["native_plan_json"] = native_plan_json
        evidence_hash = hashlib.sha256(json.dumps(evidence_payload, sort_keys=True).encode()).hexdigest()

        # 5. Persist Evaluation Run to Database
        import uuid
        run_id = f"eval-run-{uuid.uuid4().hex[:8]}"
        run = EvaluationRun(
            id=run_id,
            project_id=project_id,
            trigger_type=trigger_type,
            overall_status=overall_status,
            compliance_score=score,
            passed_count=passed_count,
            failed_count=failed_count,
            unknown_count=unknown_count,
            not_applicable_count=not_applicable_count,
            evidence_payload=evidence_payload,
            evidence_hash=evidence_hash
        )
        db.add(run)
        db.flush()

        for re_item in req_evaluations:
            db.add(RequirementEvaluation(
                evaluation_run_id=run_id,
                requirement_id=re_item["requirement_id"],
                status=re_item["status"],
                reason=re_item["reason"],
                findings=re_item["findings"]
            ))

        # Update project score
        project.compliance_score = score
        project.status = "Protected" if overall_status == "PASS" else ("At Risk" if overall_status == "FAIL" else "Review")
        db.commit()

        return {
            "evaluation_run_id": run_id,
            "project_id": project_id,
            "overall_status": overall_status,
            "compliance_score": score,
            "deployment_allowed": not is_deployment_blocked,
            "passed_count": passed_count,
            "failed_count": failed_count,
            "unknown_count": unknown_count,
            "not_applicable_count": not_applicable_count,
            "evidence_hash": evidence_hash,
            "evaluations": req_evaluations,
            "opa_violations": opa_violations,
            "sonar_findings": sonar_findings or [],
            "application_verification_source": app_verification_source,
            "terraform_validation_status": terraform_validation_status,
            "terraform_diagnostics": terraform_diagnostics,
        }
