# 🛡️ RegulaCloud

> **"A Regulation-Aware Cloud Compliance Verification and Deployment Framework"**

[![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688.svg?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![React](https://img.shields.io/badge/Frontend-React%2018%20%2B%20Vite-61DAFB.svg?logo=react&logoColor=black)](https://react.dev)
[![OPA](https://img.shields.io/badge/Policy%20Engine-Open%20Policy%20Agent%20(Rego%20v1)-7D58C0.svg?logo=openpolicyagent&logoColor=white)](https://www.openpolicyagent.org)
[![Terraform](https://img.shields.io/badge/IaC-Controlled%20Terraform%20CLI%20%2B%20Templates-7B42BC.svg?logo=terraform&logoColor=white)](https://www.terraform.io)
[![Python](https://img.shields.io/badge/Python-3.9%2B-3776AB.svg?logo=python&logoColor=white)](https://www.python.org)
[![Tests](https://img.shields.io/badge/Backend%20Tests-99%2F99%20Passing-brightgreen.svg?logo=pytest&logoColor=white)](https://docs.pytest.org)
[![Benchmark Tests](https://img.shields.io/badge/Benchmark%20Tests-10%2F10%20Passing-brightgreen.svg?logo=pytest&logoColor=white)](https://docs.pytest.org)

---

## 📌 1. Project Purpose & Scope

**RegulaCloud** is an empirical, regulation-aware academic compliance engineering prototype designed for statutory auditing and cloud verification research.

The framework bridges the gap between statutory legislation and cloud infrastructure provisioning:

$$\text{Regulation} \longrightarrow \text{Regulatory Requirement} \longrightarrow \text{Technical Control} \longrightarrow \text{Technical Evidence} \longrightarrow \text{Compliance Decision} \longrightarrow \text{Remediation} \longrightarrow \text{Compliant Deployment}$$

### ⚠️ Statutory Boundary & Legal Disclaimer
> **RegulaCloud is NOT a legal-advice system and does NOT claim to provide legal certification.**
> All statutory requirement-to-control relationships are technical mappings pending authorized human/legal review. The deterministic compliance engine is strictly authoritative over all AI/RL components.

---

## 🏛️ 2. Core Architecture & Regulatory Corpus

### Indian Statutory Knowledge Base
1. **Digital Personal Data Protection Act (DPDP Act), 2023** (Act No. 22 of 2023):
   - *Section 8(1)*: Data processing purpose limitation & network isolation.
   - *Section 8(5)*: Mandatory reasonable security safeguards & KMS encryption at rest.
   - *Section 8(6)*: Data breach notification & logging telemetry.
2. **Digital Personal Data Protection Rules (DPDP Rules), 2025**:
   - *Rule 4.2*: Technical data erasure & lifecycle automation.
   - *Rule 6.1*: Multi-Factor Authentication & administrative access control.
   - *Rule 8.3*: Secure code development baseline & 0 critical vulnerability threshold.
3. **CERT-In Directions under Section 70B(6) of the IT Act, 2000 (2022)**:
   - *Section 2(v)*: Mandatory 180-day rolling log retention within Indian jurisdiction.
   - *Section 2(a)*: Time synchronization with National Physical Laboratory (NPL) NTP.
   - *Section 2(h)*: Cyber incident reporting readiness within 6 hours.

---

## ⚙️ 3. System Engines & Modules

```
                              ┌─────────────────────────────────────────┐
                              │       Project Profile & Metadata        │
                              └────────────────────┬────────────────────┘
                                                   │
                                                   ▼
                              ┌─────────────────────────────────────────┐
                              │      Deterministic Applicability        │
                              │        Predicate Engine (Rule)          │
                              └────────────────────┬────────────────────┘
                                                   │
                         ┌─────────────────────────┴─────────────────────────┐
                         ▼                                                   ▼
           ┌───────────────────────────┐                       ┌───────────────────────────┐
           │   OPA / Rego Evaluator    │                       │  SonarQube / Local Scanner│
           │ (Plan JSON Infrastructure)│                       │  (Source Code CWE Flaws)  │
           └─────────────┬─────────────┘                       └─────────────┬─────────────┘
                         │                                                   │
                         └─────────────────────────┬─────────────────────────┘
                                                   │
                                                   ▼
                              ┌─────────────────────────────────────────┐
                              │    Authoritative Deterministic Gate     │
                              │       (PASS / FAIL / UNKNOWN)           │
                              └────────────────────┬────────────────────┘
                                                   │
                         ┌─────────────────────────┴─────────────────────────┐
                         ▼                                                   ▼
            [ Mandatory FAIL / UNKNOWN ]                                 [ PASS ]
                         │                                                   │
                         ▼                                                   ▼
           ┌───────────────────────────┐                       ┌───────────────────────────┐
           │   Q-Learning Remediation  │                       │  Cryptographic Signoff    │
           │  Recommender (Sequenced)  │                       │ & Simulated Provisioning  │
           └───────────────────────────┘                       └───────────────────────────┘
```

1. **Deterministic Applicability Engine** (`applicability_engine.py`): Dynamically resolves applicable statutory sections based on jurisdiction, sector, regulated data categories, and environment.
2. **OPA Rego Policy Evaluator** (`opa_evaluator.py`): Executes compiled Rego v1 policies against synthesized or native Terraform Plan JSON outputs using a standalone OPA runtime.
3. **Local Static Pattern Scanner** (`sonarqube_client.py`): Performs pattern-based static code analysis across source repositories to detect real CWE flaws (e.g. CWE-89 SQLi, CWE-327 weak ciphers) and connects to live SonarQube instances when available.
4. **Controlled Terraform Template Engine** (`terraform_engine.py`): Generates safe Jinja2-templated HCL code and parses configurations into structured Terraform Plan JSON format.
5. **Deterministic Compliance Decision Engine** (`compliance_engine.py`): Authoritative gate calculating `PASS`, `FAIL`, `UNKNOWN`, `NOT_APPLICABLE` with fail-closed gating for mandatory controls.
6. **Q-Learning Remediation Recommender** (`rl_remediator.py`): Tabular Q-learning agent providing remediation recommendations within the defined discrete simulation model based on statutory penalty weights and implementation complexity.
7. **Grounded RAG AI Assistant Copilot** (`ai_copilot.py`, `rag_engine.py`): Context-grounded advisory assistant providing explainable compliance reasoning with citations, anti-jailbreak defenses, and zero deployment authority.
8. **SHA-256 Tamper-Evident Hash Chain** (`models.py`): Cryptographic parent-child hash-chained audit ledger recording all evaluations, policy overrides, and simulated deployments.

---

## 📂 4. Project Structure

```
REGULA-CLOUD-main/
├── backend/                             # Python FastAPI Backend
│   ├── app/
│   │   ├── api/v1/                     # 12 REST API Routers
│   │   │   ├── ai_copilot.py           # Advisory Grounded RAG Assistant (/api/v1/ai/chat)
│   │   │   ├── applicability.py        # Statutory Applicability (/api/v1/applicability)
│   │   │   ├── audit.py                # SHA-256 Audit Ledger (/api/v1/audit)
│   │   │   ├── compliance.py           # Evaluation Engine (/api/v1/compliance)
│   │   │   ├── deployments.py          # Simulated Deployment Gating (/api/v1/deployments)
│   │   │   ├── drift.py                # On-Demand Drift (/api/v1/drift)
│   │   │   ├── remediation_rl.py       # Q-Learning Recommendations (/api/v1/remediation)
│   │   │   ├── security_sonar.py       # Security Scanner (/api/v1/security)
│   │   │   └── terraform_opa.py        # IaC Synthesis (/api/v1/terraform)
│   │   ├── core/                       # App settings, DB engine & CORS
│   │   ├── db/
│   │   │   ├── models.py               # SQLAlchemy models & SHA-256 ledger
│   │   │   ├── init_db.py              # Knowledge base initialization
│   │   │   └── seeds/                  # Indian statutory corpus JSONs
│   │   ├── engines/                    # Core verification & AI engines
│   │   │   ├── applicability_engine.py # Statutory predicate evaluator
│   │   │   ├── compliance_engine.py    # Authoritative compliance gate
│   │   │   ├── guardrails.py           # AI safety & citation rules
│   │   │   ├── llm_client.py           # Gemini / Ollama / Fallback
│   │   │   ├── opa_evaluator.py        # OPA Rego v1 evaluator
│   │   │   ├── rag_engine.py           # Multi-source evidence RAG
│   │   │   ├── rl_remediator.py        # Tabular Q-learning recommender
│   │   │   ├── sonarqube_client.py     # Local pattern scanner / Sonar client
│   │   │   └── terraform_engine.py     # Controlled Jinja2 HCL engine
│   │   ├── main.py                     # FastAPI application root
│   │   └── schemas/                    # Pydantic data contracts
│   ├── opa_policies/                   # OPA Rego v1 compliance policies
│   ├── terraform_templates/            # Jinja2 controlled HCL templates
│   └── tests/                          # 99 Automated Pytest Suites
├── frontend/                            # React 18 + Vite + TypeScript UI
│   ├── src/
│   │   ├── components/                 # Reusable UI & Chart components
│   │   ├── pages/
│   │   │   ├── AIAssistant.tsx         # Advisory Grounded AI Copilot
│   │   │   ├── AuditLogs.tsx           # SHA-256 Tamper-Evident Hash Chain
│   │   │   ├── Compliance.tsx          # 5-Layer Traceability Matrix
│   │   │   ├── Dashboard.tsx           # Executive Overview
│   │   │   ├── Deploy.tsx              # Gating & Remediation Sequence
│   │   │   ├── Drift.tsx               # On-Demand Drift Telemetry
│   │   │   └── SecurityScanner.tsx     # CWE Findings & Scanner Engine
│   │   └── services/                   # Frontend Axios / Fetch API clients
├── test_apps/                           # Sample test code for static pattern inspection
│   └── sample_healthcare_app/          # Real CWE-89 & CWE-327 test cases
└── docker-compose.yml                   # PostgreSQL 16, SonarQube LTS, LocalStack
```

---

## 🚀 5. Getting Started & Demo Preparation

### Prerequisites
- Python 3.9+
- Node.js 18+
- Terraform CLI (v1.5+) (Optional: offline provider cache is bundled)
- Docker & Docker Compose (Optional, for local SonarQube & PostgreSQL)

> [!NOTE]
> Core evaluation can operate offline when Terraform/OPA binaries, provider cache, and local scanner dependencies are available. External Gemini and live SonarQube integrations are optional.

---

### Step 1: Clone Repository & Configure Environment
```bash
git clone https://github.com/AdiChaitanya22/RegulaCloud.git
cd RegulaCloud

# Copy environment configuration template
cp .env.example .env
```

---

### Step 2: Backend Setup & Demo Database Seeding
```bash
# Create and activate Python virtual environment
python3 -m venv backend/venv
source backend/venv/bin/activate

# Install Python dependencies
pip install -r backend/requirements.txt

# Reset and seed demo database (Indian statutory corpus, policies, and demo users)
RESET_DB=true PYTHONPATH=. JWT_SECRET_KEY=test python backend/app/db/init_db.py

# (Optional) Export Gemini API Key for AI Copilot reasoning:
export GEMINI_API_KEY="your-gemini-api-key"

# Start the FastAPI Backend Gateway (Port 8000)
PYTHONPATH=. JWT_SECRET_KEY=test uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
```

---

### Step 3: Frontend Setup
```bash
# In a new terminal window:
cd frontend
npm install
npm run dev -- --host 0.0.0.0 --port 5173
```

---

### Step 4: Access Portals & Pre-Seeded Demo Accounts

| Portal | URL | Description |
|---|---|---|
| **Web Portal** | [http://localhost:5173](http://localhost:5173) | Interactive Web Dashboard & Compliance Matrix |
| **API Gateway** | [http://127.0.0.1:8000](http://127.0.0.1:8000) | REST API Root |
| **Interactive Docs (Swagger)** | [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs) | OpenAPI interactive explorer |

#### Pre-Configured Demo Credentials:
| Username | Password | Role | Permissions |
|---|---|---|---|
| `admin` | `AdminPassword123!` | `ADMIN` | Full administrative access: view compliance, trigger scans, execute simulated deployment apply |
| `operator` | `UserPassword123!` | `USER` | Standard operator access: view projects, compliance, topology, advisory AI copilot; deployment apply blocked (403 Forbidden) |

---

## 🧪 6. Testing & Automated Verification

### Run the Full Production Pytest Suite (99 Tests Passing):
```bash
PYTHONPATH=. JWT_SECRET_KEY=test ./backend/venv/bin/pytest backend/tests/ -q
```

### Run Benchmark Harness Tests (10 Tests Passing):
```bash
PYTHONPATH=. ./backend/venv/bin/pytest benchmarks/tests/ -q
```

### Run Frontend Production Typecheck & Build:
```bash
cd frontend && npm run build
```

---

## ⚖️ 7. Honest Engineering Boundaries & System Truths

To maintain rigorous academic and engineering honesty, RegulaCloud adheres strictly to the following documented architectural boundaries:

1. **Target Cloud & Jurisdiction**: Primary statutory focus is Indian digital law (**DPDP Act 2023**, **DPDP Rules 2025**, **CERT-In Directions 2022**) mapped to Amazon Web Services (AWS) infrastructure in the **AWS India region (`ap-south-1`, Mumbai / Hyderabad)**.
2. **100% Simulated Deployment Execution**: RegulaCloud operates in **fail-closed simulated deployment mode**. The deployment pipeline parses Terraform Plan JSON, evaluates OPA Rego policies, validates SonarQube / static code evidence, executes state machine transitions, and cryptographically signs the parent-child SHA-256 tamper-evident ledger. It does **NOT** execute `terraform apply` against live cloud accounts or mutate live AWS infrastructure, eliminating cloud vendor spend and accidental destructive modification during evaluation and demos.
3. **Dual Verification Pipeline**:
   - **Infrastructure**: Validated using real Open Policy Agent (OPA) Rego v1 evaluating synthesized or native `terraform plan -json` outputs. If the Terraform CLI binary, provider cache, init step, or validation step fails, the system strictly **fails closed** (blocks deployment) with empty resource changes; no synthetic fallback occurs for uploaded infrastructure.
   - **Application Security**: Validated by SonarQube Client. If a live SonarQube server is reachable at `SONARQUBE_URL`, live issues are fetched; otherwise, the engine uses a local regex/pattern-based static scanner on `test_apps/` detecting real CWE-89 (SQL Injection) and CWE-327 (Weak Crypto) flaws with exact line numbers.
4. **Tabular Q-Learning RL Recommender**: The remediation engine utilizes discrete tabular Q-learning with statutory penalty weights and implementation cost penalties to recommend remediation sequences within the defined discrete simulation model. It does not claim deep reinforcement learning or neural policy gradients.
5. **Data Persistence**: Default local storage uses SQLite with WAL mode (`regulacloud.db`). Swapping to PostgreSQL requires setting `DATABASE_URL` in `.env`.
6. **On-Demand Drift Evaluation**: Drift detection compares registered state against desired compliance baselines on-demand; it does not run an unauthenticated daemon polling live AWS APIs.
7. **Advisory AI Copilot**: The RAG AI Assistant is strictly an explanatory co-pilot grounded in deterministic compliance evidence. It does **NOT** approve compliance, change deterministic OPA decisions, apply deployments, or modify source automatically.

---

## 🎬 8. Recommended 5-Minute Demonstration Walkthrough

When presenting RegulaCloud for evaluation or viva, follow this verified demonstration sequence:

1. **Admin Login**: Sign in with `admin` / `AdminPassword123!`.
2. **Executive Dashboard**: Review aggregated posture across projects, evaluated controls, and recent activity.
3. **Healthcare-A (Compliant Baseline)**: Inspect `proj-healthcare-india` showing **100.0% Compliant (Grade A)** across all applicable DPDP and CERT-In controls.
4. **Infrastructure Topology Graph**: View native SVG dependency graph compiled from Terraform Plan JSON.
5. **Healthcare-B (Vulnerable Scenario)**: Inspect Healthcare-B showing **11.1% Initial Compliance (1 PASS, 8 FAIL)** due to public RDS, unencrypted S3, short log retention, and application CWE flaws.
6. **CWE & OPA Findings**: Show OPA violations alongside static pattern findings (`CWE-89` SQLi in `PatientRecordController.java`, `CWE-327` DES in `CryptoUtil.java`).
7. **Q-Learning Remediation Sequence**: Review the 5 sequenced recommendations:
   - `ACT_DISABLE_RDS_PUBLIC`
   - `ACT_ENABLE_S3_ENC`
   - `ACT_EXTEND_LOG_RETENTION_180`
   - `ACT_PATCH_SONAR_INJECTION`
   - `ACT_UPGRADE_WEAK_CRYPTO`
8. **Re-Evaluation**: Re-evaluate to show compliance transition from **11.1% &rarr; 100.0% (Grade A)**.
9. **Simulated Deployment Authorization**: Trigger simulated deployment and observe the 5 pipeline stages completing in `SUCCESS` with explicit simulation indicators.
10. **Tamper-Evident Audit Ledger & Export**: Click **Verify Cryptographic Chain** to validate the unbroken parent-child SHA-256 hash chain, and download the **Statutory Compliance Audit Certificate CSV**.
11. **RBAC Operator Verification**: Switch user to `operator` / `UserPassword123!` to demonstrate that deployment apply is strictly blocked with **403 Forbidden**.

> [!NOTE]
> Compliance evaluation latency depends on evaluation mode. Lightweight in-memory evaluation can complete in roughly hundreds of milliseconds, while native Terraform planning commonly takes several seconds.

---

## 🐳 9. Docker Supporting Services (Optional)

To launch containerized PostgreSQL 16, SonarQube LTS Community, and LocalStack (AWS cloud API emulator):

```bash
docker compose up -d
```

- **SonarQube Server**: [http://localhost:9000](http://localhost:9000) (`admin` / `admin`)
- **PostgreSQL Database**: `localhost:5432` (`regulacloud` / `regulacloud_secret`)
- **LocalStack Gateway**: [http://localhost:4566](http://localhost:4566)

---

## 📜 10. License & Academic Attribution

Developed as a Major Academic Capstone Project:
**"A Regulation-Aware Cloud Compliance Verification and Deployment Framework"**

*Department of Computer Science & Engineering.*
