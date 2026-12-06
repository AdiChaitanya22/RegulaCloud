import os
import re
import shutil
import subprocess
import tempfile
import pytest


REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SERVICES_DIR = os.path.join(REPO_ROOT, "frontend", "src", "services")


def _read_service(name: str) -> str:
    path = os.path.join(SERVICES_DIR, name)
    with open(path, "r", encoding="utf-8") as f:
        return f.read()


def test_global_api_default_timeout_preserved():
    api_src = _read_service("api.ts")
    assert re.search(r"timeoutMs\s*=\s*8000\b", api_src), "Global request() default timeout must remain 8000 ms"
    assert "new AbortController()" in api_src
    assert "controller.abort()" in api_src
    assert re.search(r"setTimeout\s*\(\s*\(\)\s*=>\s*controller\.abort\(\)\s*,\s*timeoutMs\s*\)", api_src)


def test_targeted_long_running_service_timeouts():
    compliance_src = _read_service("complianceService.ts")
    assert re.search(
        r"request<any>\(\s*'/compliance/evaluate'[\s\S]*?,\s*false,\s*120000\s*\)",
        compliance_src,
    ), "evaluateCompliance must pass 120000 ms timeout"
    assert re.search(
        r"request<any\[\]>\(\s*'/applicability/traceability-matrix'\s*\)",
        compliance_src,
    ), "Fast traceability-matrix lookup must keep default 8000 ms timeout"

    project_src = _read_service("projectService.ts")
    assert re.search(
        r"request<\{[^}]+\}>\(\s*`/projects/\$\{id\}/remediate`[\s\S]*?,\s*false,\s*120000\s*\)",
        project_src,
    ), "applyRemediations must pass 120000 ms timeout"
    assert re.search(r"request<Project\[\]>\(\s*'/projects'\s*\)", project_src)

    deployment_src = _read_service("deploymentService.ts")
    assert re.search(
        r"request<Deployment>\(\s*'/deployments/plan'[\s\S]*?,\s*false,\s*120000\s*\)",
        deployment_src,
    ), "createDeploymentPlan must pass 120000 ms timeout"
    assert re.search(
        r"request<Deployment>\(\s*`/deployments/\$\{id\}/apply`\s*,\s*\{\s*method:\s*'POST'\s*,?\s*\}\s*\)",
        deployment_src,
    )

    ai_src = _read_service("aiService.ts")
    assert re.search(
        r"request<AIChatResponsePayload>\(\s*'/ai/chat'[\s\S]*?,\s*false,\s*30000\s*\)",
        ai_src,
    ), "chatWithCopilot must pass 30000 ms timeout"
    assert re.search(
        r"request<any>\(\s*'/remediation/optimize'[\s\S]*?\}\s*\)",
        ai_src,
    )


def test_runtime_timeout_propagation_and_abort_controller():
    node_bin = shutil.which("node")
    if not node_bin:
        pytest.skip("Node.js not available in this environment")

    api_src = _read_service("api.ts")
    compliance_src = _read_service("complianceService.ts")

    # Strip TypeScript syntax via Node experimental strip-types or simple ES module adaptation
    with tempfile.TemporaryDirectory() as tmpdir:
        patched_api = re.sub(
            r"import\.meta\.env\.VITE_API_BASE_URL\s*\|\|\s*",
            "",
            api_src,
        )
        api_path = os.path.join(tmpdir, "api.ts")
        comp_path = os.path.join(tmpdir, "complianceService.ts")
        types_path = os.path.join(tmpdir, "types.ts")
        runner_path = os.path.join(tmpdir, "verify.mjs")

        with open(types_path, "w", encoding="utf-8") as f:
            f.write("export type ComplianceResult = Record<string, unknown>;\n")
        with open(api_path, "w", encoding="utf-8") as f:
            f.write(patched_api)
        patched_comp = (
            compliance_src.replace("from './api'", "from './api.ts'")
            .replace("from '../types'", "from './types.ts'")
        )
        with open(comp_path, "w", encoding="utf-8") as f:
            f.write(patched_comp)
        with open(runner_path, "w", encoding="utf-8") as f:
            f.write(
                """
import assert from 'node:assert/strict';

const capturedTimeouts = [];
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => {
  capturedTimeouts.push(ms);
  return realSetTimeout(fn, ms, ...args);
};
globalThis.localStorage = {
  getItem: () => null,
  removeItem: () => {},
};
let lastSignal = null;
globalThis.fetch = async (_url, init) => {
  lastSignal = init.signal;
  return {
    ok: true,
    status: 200,
    json: async () => ({ ok: true }),
  };
};

const { request } = await import('./api.ts');
const { complianceService } = await import('./complianceService.ts');

await request('/projects');
assert.equal(capturedTimeouts[0], 8000);
assert.equal(lastSignal instanceof AbortSignal, true);

await complianceService.evaluateCompliance('proj-1', 'resource "aws_s3_bucket" "b" {}');
assert.equal(capturedTimeouts[1], 120000);
assert.equal(lastSignal instanceof AbortSignal, true);

// Verify AbortController actually aborts when timeout expires
await assert.rejects(
  async () => {
    globalThis.fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    await request('/slow-endpoint', {}, false, 15);
  },
  (err) => err && err.name === 'AbortError'
);
console.log('RUNTIME_TIMEOUT_PROPAGATION_OK');
"""
            )

        proc = subprocess.run(
            [node_bin, "--experimental-strip-types", runner_path],
            cwd=tmpdir,
            capture_output=True,
            text=True,
            check=False,
        )
        assert proc.returncode == 0, f"Node runtime verification failed:\nSTDOUT:{proc.stdout}\nSTDERR:{proc.stderr}"
        assert "RUNTIME_TIMEOUT_PROPAGATION_OK" in proc.stdout
