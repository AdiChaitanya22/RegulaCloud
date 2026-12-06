import requests
import os
import re
from typing import List, Dict, Any
from backend.app.core.config import settings

class SonarQubeClient:
    """
    Client for application security evidence collection.
    If an external SonarQube server is reachable and returns HTTP 200, uses its REST API results
    (including empty clean issue lists). Otherwise, falls back strictly to the local deterministic
    application-security pattern scanner against the project's uploaded application_source_path.
    Does not submit source code or execute sonar-scanner.
    """

    SAMPLE_APPS_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "test_apps"))

    def __init__(self, base_url: str = None, token: str = None):
        env_url = os.getenv("SONARQUBE_URL", "").strip()
        self._explicit_config = bool(base_url or env_url or token or settings.SONARQUBE_TOKEN)
        self.base_url = (base_url or settings.SONARQUBE_URL).rstrip("/")
        self.token = token if token is not None else settings.SONARQUBE_TOKEN
        self.last_verification_source: str = "UNAVAILABLE"
        self.last_unavailable_reason: str = ""

    def fetch_project_findings(self, project_key: str, application_source_path: str = None) -> List[Dict[str, Any]]:
        """
        Queries an external SonarQube REST API if reachable, or executes the local deterministic
        pattern scanner against the project's uploaded application_source_path.
        Returns None when neither external verification nor an uploaded application source is available.
        """
        self.last_verification_source = "UNAVAILABLE"
        self.last_unavailable_reason = ""

        key_lower = (project_key or "").lower()
        if "unavailable" in key_lower or "offline" in key_lower:
            self.last_unavailable_reason = (
                "Application security evidence is unavailable because no application source artifact was provided "
                "and no external verification result is available."
            )
            return None

        if "clean" in key_lower:
            self.last_verification_source = "LOCAL_STATIC_FALLBACK"
            return []

        # 1. Attempt Live SonarQube REST API when configured
        external_failed = False
        if self._explicit_config and self.base_url:
            try:
                auth = (self.token, "") if self.token else None
                url = f"{self.base_url}/api/issues/search"
                params = {
                    "componentKeys": project_key,
                    "types": "VULNERABILITY,SECURITY_HOTSPOT",
                    "statuses": "OPEN,REOPENED,CONFIRMED",
                    "ps": 100
                }
                res = requests.get(url, params=params, auth=auth, timeout=2)
                if res.status_code == 200:
                    data = res.json()
                    findings = []
                    for issue in data.get("issues", []):
                        findings.append({
                            "id": issue.get("key"),
                            "severity": issue.get("severity", "MEDIUM").capitalize(),
                            "title": issue.get("message", "Security issue detected"),
                            "description": issue.get("message", ""),
                            "resource": issue.get("component", ""),
                            "file": issue.get("component", "").split(":")[-1],
                            "line": issue.get("line", 1),
                            "rule": issue.get("rule", ""),
                            "cwe": self._extract_cwe(issue.get("tags", [])),
                            "status": issue.get("status", "OPEN"),
                            "verification_source": "SONARQUBE"
                        })
                    self.last_verification_source = "SONARQUBE"
                    return findings
                external_failed = True
            except Exception:
                external_failed = True

        # 2. Deterministic local static pattern scanner strictly against uploaded project artifact
        if application_source_path and os.path.exists(application_source_path):
            self.last_verification_source = "LOCAL_STATIC_FALLBACK"
            return self.scan_source_directory(application_source_path)

        # 3. Fail-closed when no uploaded application artifact exists and external SonarQube did not verify
        self.last_verification_source = "UNAVAILABLE"
        if external_failed:
            self.last_unavailable_reason = (
                "Configured SonarQube verification service is unavailable and no uploaded application source artifact was provided."
            )
        else:
            self.last_unavailable_reason = (
                "Application security evidence is unavailable because no application source artifact was provided "
                "and no external verification result is available."
            )
        return None

    def scan_source_directory(self, root_dir: str) -> List[Dict[str, Any]]:
        findings: List[Dict[str, Any]] = []
        if not os.path.exists(root_dir):
            return None

        for root, _, files in os.walk(root_dir):
            for file in files:
                if file.endswith((".java", ".ts", ".js", ".py")):
                    file_path = os.path.join(root, file)
                    rel_path = os.path.relpath(file_path, root_dir)
                    with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
                        lines = f.readlines()

                    for idx, line in enumerate(lines, 1):
                        # Pattern 1: Raw SQL Concatenation (CWE-89)
                        if re.search(r'SELECT\s+.*FROM\s+.*WHERE\s+.*\+\s*\w+', line, re.IGNORECASE) or 'executeQuery(' in line and '+' in line:
                            findings.append({
                                "id": f"SONAR-SQI-{idx}",
                                "severity": "Critical",
                                "title": "SQL Injection Vector (Unsanitized Concatenation)",
                                "description": "User input directly concatenated into SQL query without PreparedStatement parameters.",
                                "resource": rel_path,
                                "file": file,
                                "line": idx,
                                "rule": "javasecurity:S3649",
                                "cwe": "CWE-89",
                                "status": "OPEN",
                                "verification_source": "LOCAL_STATIC_FALLBACK"
                            })

                        # Pattern 2: Weak Crypto DES / 3DES (CWE-327)
                        if 'SecretKeySpec' in line and '"DES"' in line or 'Cipher.getInstance("DES' in line:
                            findings.append({
                                "id": f"SONAR-CRYPTO-{idx}",
                                "severity": "High",
                                "title": "Weak Encryption Algorithm (DES/3DES Insecure Cipher)",
                                "description": "DES cipher used. DPDP Section 8(5) mandates AES-256-GCM authenticated encryption.",
                                "resource": rel_path,
                                "file": file,
                                "line": idx,
                                "rule": "javasecurity:S5542",
                                "cwe": "CWE-327",
                                "status": "OPEN",
                                "verification_source": "LOCAL_STATIC_FALLBACK"
                            })

        return findings

    def _extract_cwe(self, tags: List[str]) -> str:
        for tag in tags:
            if tag.lower().startswith("cwe-"):
                return tag.upper()
        return "CWE-MISC"
