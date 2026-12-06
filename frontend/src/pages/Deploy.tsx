import { useState, useEffect } from 'react'
import {
  CheckCircle2,
  AlertOctagon,
  ShieldCheck,
  Sparkles,
  FileCode,
  Play,
  RotateCcw,
  ShieldAlert,
  CloudLightning
} from 'lucide-react'
import { Card } from '../components/ui/card'
import { Badge } from '../components/ui/badge'
import { complianceService } from '../services/complianceService'
import { aiService } from '../services/aiService'
import { deploymentService } from '../services/deploymentService'
import { projectService } from '../services/projectService'
import { useProject } from '../context/ProjectContext'
import { useAuth } from '../context/AuthContext'

export function DeployPage() {
  const { activeProject } = useProject()
  const { user } = useAuth()
  const [hclCode, setHclCode] = useState('')
  const [evalResult, setEvalResult] = useState<any | null>(null)
  const [rlRecommendations, setRlRecommendations] = useState<any[] | null>(null)
  const [isLoadingHcl, setIsLoadingHcl] = useState(false)
  const [isEvaluating, setIsEvaluating] = useState(false)
  const [isApplyingRL, setIsApplyingRL] = useState(false)
  const [isDeploying, setIsDeploying] = useState(false)
  const [deploySuccess, setDeploySuccess] = useState(false)
  const [activeDeploymentId, setActiveDeploymentId] = useState<string | null>(null)
  const [notification, setNotification] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null)

  // Load current project HCL and run initial evaluation on mount or project switch
  useEffect(() => {
    if (!activeProject) return
    let cancelled = false

    // Reset previous project state so no stale HCL or gate results persist across project switches
    setHclCode('')
    setEvalResult(null)
    setRlRecommendations(null)
    setDeploySuccess(false)
    setActiveDeploymentId(null)
    setNotification(null)
    setIsLoadingHcl(true)

    const initHcl = async () => {
      try {
        const storedHcl = await projectService.getProjectHcl(activeProject.id)
        if (cancelled) return
        if (storedHcl && storedHcl.trim().length > 0) {
          setHclCode(storedHcl)
          await runEvaluation(storedHcl, activeProject.id, () => cancelled)
        } else {
          setHclCode('')
          setNotification({ type: 'info', message: 'No Terraform infrastructure source is available for this project.' })
        }
      } catch (err) {
        if (cancelled) return
        setNotification({ type: 'error', message: 'Failed to load project infrastructure.' })
      } finally {
        if (!cancelled) {
          setIsLoadingHcl(false)
        }
      }
    }
    initHcl()

    return () => {
      cancelled = true
    }
  }, [activeProject?.id])

  const handleReEvaluate = async () => {
    if (!activeProject) return
    setIsLoadingHcl(true)
    try {
      const latestHcl = await projectService.getProjectHcl(activeProject.id)
      if (latestHcl && latestHcl.trim().length > 0) {
        setHclCode(latestHcl)
        await runEvaluation(latestHcl)
      } else {
        setHclCode('')
        setEvalResult(null)
        setRlRecommendations(null)
        setNotification({ type: 'info', message: 'No Terraform infrastructure source is available for this project.' })
      }
    } catch (err) {
      setNotification({ type: 'error', message: 'Failed to load project infrastructure.' })
    } finally {
      setIsLoadingHcl(false)
    }
  }

  const runEvaluation = async (codeToEval: string, targetProjectId = activeProject?.id, isStale?: () => boolean) => {
    if (!targetProjectId) return
    setIsEvaluating(true)
    setDeploySuccess(false)
    try {
      const res = await complianceService.evaluateCompliance(targetProjectId, codeToEval)
      if (isStale?.()) return
      setEvalResult(res)

      if (res && !res.deployment_allowed) {
        // Automatically compute Q-learning RL recommendations for all active violated controls
        const opaControlIds = (res.opa_violations || []).map((v: any) => v.control_id)
        const sonarControlIds = (res.evaluations || [])
          .filter((e: any) => e.status === 'FAIL')
          .flatMap((e: any) => (e.findings || []).map((f: any) => f.control_id))
        const allViolatedControlIds = Array.from(new Set([...opaControlIds, ...sonarControlIds]))
        
        const rlData = await aiService.getRLRemediationRecommendations(allViolatedControlIds)
        if (isStale?.()) return
        if (rlData && rlData.recommendations) {
          setRlRecommendations(rlData.recommendations)
        }
      } else {
        setRlRecommendations(null)
      }
    } catch (e) {
      if (isStale?.()) return
      console.error('Evaluation failed', e)
      setNotification({ type: 'error', message: 'Compliance evaluation request failed.' })
    } finally {
      if (!isStale?.()) {
        setIsEvaluating(false)
      }
    }
  }

  const applyRLRemediation = async () => {
    if (!activeProject) {
      setNotification({ type: 'error', message: 'No active project selected.' })
      return
    }

    setIsApplyingRL(true)
    setNotification({ type: 'info', message: 'Applying RL-optimized remediation actions to HCL & code baselines...' })
    try {
      if (!rlRecommendations || rlRecommendations.length === 0) {
        setNotification({ type: 'error', message: 'No RL recommendations available to apply.' })
        return
      }

      const actionIds = rlRecommendations.map((r: any) => r.action_id).filter(Boolean)

      if (actionIds.length === 0) {
        setNotification({ type: 'error', message: 'No valid action IDs found in recommendations.' })
        return
      }

      const result = await projectService.applyRemediations(activeProject.id, actionIds)

      if (result.success && result.hcl_code) {
        setHclCode(result.hcl_code)
        
        // Build success message
        let msg = result.message || 'Remediation processed.'
        if (result.applied_actions && result.applied_actions.length > 0) {
          msg += ` Applied: ${result.applied_actions.join(', ')}.`
        }
        if (result.skipped_actions && result.skipped_actions.length > 0) {
          msg += ` Skipped: ${result.skipped_actions.join(', ')}.`
        }
        
        // Check if no actions were actually applied
        if (!result.applied_actions || result.applied_actions.length === 0) {
          setNotification({ type: 'error', message: `No remediations were applied. ${msg}` })
        } else {
          setNotification({ type: 'success', message: msg })
        }

        // Re-evaluate immediately with new HCL
        await runEvaluation(result.hcl_code)
      } else {
        setNotification({ type: 'error', message: result.message || 'Remediation failed.' })
      }
    } catch (e: any) {
      console.error('RL remediation error', e)
      setNotification({ type: 'error', message: e.message || 'Failed to apply remediation via API.' })
    } finally {
      setIsApplyingRL(false)
    }
  }

  const handleApplyDeployment = async () => {
    if (!evalResult || !evalResult.deployment_allowed || isDeploying) return

    // Explicit check for non-admin USER before proceeding
    if (user && user.role !== 'ADMIN') {
      setNotification({
        type: 'error',
        message: 'Administrator approval is required to apply this deployment.',
      })
      return
    }

    setIsDeploying(true)

    try {
      // Use the existing authenticated user's token — no credential injection
      const planRes = await deploymentService.createDeploymentPlan({
        projectId: activeProject!.id,
        projectName: activeProject!.name,
        cloudProvider: activeProject!.cloudProvider,
        region: activeProject!.region,
      })
      if (planRes && planRes.id) {
        setActiveDeploymentId(planRes.id)
        const applyRes = await deploymentService.applyDeployment(planRes.id)
        if (applyRes) {
          setDeploySuccess(true)
          setNotification({
            type: 'success',
            message: 'Deployment gate approved — simulated provisioning completed.',
          })
        } else {
          setNotification({ type: 'error', message: 'Deployment authorization rejected by server.' })
        }
      } else {
        setNotification({ type: 'error', message: 'Failed to create deployment plan.' })
      }
    } catch (e: any) {
      // Surface RBAC/auth errors clearly — never elevate credentials
      const status = e?.status ?? e?.response?.status
      if (status === 403) {
        setNotification({
          type: 'error',
          message: 'Administrator approval is required to apply this deployment.',
        })
      } else if (status === 401) {
        setNotification({
          type: 'error',
          message: 'Session expired. Please sign in again.',
        })
      } else {
        setNotification({ type: 'error', message: 'Cloud rollout deployment failed. Please try again.' })
      }
    } finally {
      setIsDeploying(false)
    }
  }

  const hasHcl = hclCode.trim().length > 0
  const hasEval = evalResult !== null
  const isBlocked = Boolean(evalResult && !evalResult.deployment_allowed)
  const isPassed = Boolean(evalResult && evalResult.deployment_allowed)
  const opaCount = evalResult?.opa_violations?.length ?? 0
  const sonarFindings = evalResult?.sonar_findings ?? []
  const appVerificationSource =
    evalResult?.application_verification_source ??
    (sonarFindings[0]?.verification_source === 'SONARQUBE' || sonarFindings[0]?.verification_source === 'SONARQUBE_LIVE_SERVER'
      ? 'SONARQUBE'
      : 'UNAVAILABLE')
  const techFindingsCount = opaCount + sonarFindings.length
  const failedEvaluations = (evalResult?.evaluations ?? []).filter(
    (e: any) => e.status === 'FAIL' || e.status === 'UNKNOWN'
  )
  const applicableEvaluations = (evalResult?.evaluations ?? []).filter(
    (e: any) => e.status !== 'NOT_APPLICABLE'
  )
  const appSecuritySummaryText =
    appVerificationSource === 'SONARQUBE'
      ? sonarFindings.length === 0
        ? 'External SonarQube verification reported 0 open security findings (PASS).'
        : `External SonarQube verification reported ${sonarFindings.length} open security findings (${sonarFindings.map((f: any) => f.cwe || f.severity).join(', ')}).`
      : appVerificationSource === 'LOCAL_STATIC_FALLBACK'
        ? sonarFindings.length === 0
          ? 'Application Security: Local static analysis found 0 critical SQLi/XSS findings (PASS).'
          : `Local static pattern scanner detected ${sonarFindings.length} application security findings (${sonarFindings.map((f: any) => `${f.cwe || f.severity}${f.file ? ` in ${f.file}` : ''}`).join(', ')}).`
        : 'Application security evidence unavailable.'

  if (!activeProject) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
        <AlertOctagon size={48} className="text-slate-500" />
        <h2 className="text-xl font-bold text-white">No Project Selected</h2>
        <p className="text-slate-400">Please select a project from the Registry to manage its deployment.</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs uppercase tracking-widest font-bold text-primary">Deployment Gating & Cloud Rollout</span>
            <span className="rounded-md bg-blue-500/15 border border-blue-500/30 px-2 py-0.5 text-[10px] font-bold text-blue-400">
              OPA & APPLICATION SECURITY GATE
            </span>
          </div>
          <h1 className="text-3xl font-semibold tracking-[-0.04em] text-white">Controlled Terraform Deployment</h1>
          <p className="text-sm text-slate-400 mt-1">Project: <strong className="text-white">{activeProject.name}</strong></p>
        </div>
      </div>

      {/* Dynamic Notification Banner */}
      {notification && (
        <div className={`rounded-xl border p-3.5 text-xs font-semibold flex items-center justify-between transition ${
          notification.type === 'success' 
            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' 
            : notification.type === 'error'
              ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
              : 'border-blue-500/40 bg-blue-500/10 text-blue-300 animate-pulse'
        }`}>
          <span>{notification.message}</span>
          <button onClick={() => setNotification(null)} className="text-slate-400 hover:text-white text-xs">Dismiss</button>
        </div>
      )}

      {/* Visual 5-Stage Gating Pipeline */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {[
          {
            name: '1. Terraform Plan',
            status: hasHcl ? 'complete' : isLoadingHcl ? 'running' : 'disabled',
            label: hasHcl ? 'HCL Synthesized' : isLoadingHcl ? 'Loading HCL...' : 'No Infrastructure Source',
          },
          {
            name: '2. OPA & App Security Gate',
            status: !hasEval
              ? 'disabled'
              : techFindingsCount > 0 || appVerificationSource === 'UNAVAILABLE'
                ? 'failed'
                : 'complete',
            label: !hasEval
              ? isEvaluating
                ? 'Evaluating...'
                : 'Not Evaluated'
              : techFindingsCount > 0
                ? `${techFindingsCount} Technical Findings`
                : appVerificationSource === 'UNAVAILABLE'
                  ? 'Application Evidence Unavailable'
                  : '0 Violations',
          },
          {
            name: '3. Compliance Gate',
            status: !hasEval ? 'disabled' : isBlocked ? 'failed' : 'complete',
            label: !hasEval
              ? isEvaluating
                ? 'Evaluating...'
                : 'Awaiting Infrastructure Source'
              : isBlocked
                ? 'BLOCKED: Compliance requirements not satisfied'
                : 'PASS (100% Compliant)',
          },
          {
            name: '4. Administrator Sign',
            status: !hasEval ? 'disabled' : deploySuccess ? 'complete' : isBlocked ? 'disabled' : 'running',
            label: !hasEval
              ? 'Awaiting Gate Pass'
              : isBlocked
                ? 'Action Prohibited'
                : deploySuccess
                  ? 'SUCCESS: Authorized simulated deployment completed'
                  : 'AWAITING_APPROVAL: Administrator authorization required',
          },
          {
            name: '5. AWS Cloud Rollout',
            status: !hasEval ? 'disabled' : deploySuccess ? 'complete' : isBlocked ? 'disabled' : 'pending',
            label: !hasEval
              ? 'Gated'
              : deploySuccess
                ? 'Simulated Active (ap-south-1)'
                : isBlocked
                  ? 'Gated'
                  : 'Awaiting Simulated Apply',
          },
        ].map((stg, i) => (
          <div
            key={i}
            className={`rounded-2xl border p-4 transition ${
              stg.status === 'failed'
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                : stg.status === 'complete'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : stg.status === 'running'
                    ? 'border-blue-500/40 bg-blue-500/10 text-blue-300 animate-pulse'
                    : 'border-[#1C2633] bg-[#111720] text-slate-500'
            }`}
          >
            <div className="text-[10px] font-bold uppercase tracking-wider">{stg.name}</div>
            <div className="mt-1 text-xs font-semibold">{stg.label}</div>
          </div>
        ))}
      </div>

      {/* CRITICAL STATUS BANNER: BLOCKED vs PASS */}
      {isBlocked ? (
        <div className="rounded-2xl border-2 border-rose-500 bg-rose-500/15 p-5 backdrop-blur-md">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-rose-500 text-white shrink-0 shadow-lg">
              <AlertOctagon size={28} />
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-black uppercase tracking-widest text-rose-400">Deterministic Enforcement Gate</span>
                <span className="rounded bg-rose-600 px-2 py-0.5 text-[10px] font-black text-white">DEPLOYMENT BLOCKED</span>
              </div>
              <h2 className="text-xl font-bold text-white tracking-tight">Mandatory Statutory Compliance Violation Detected</h2>
              <p className="text-xs text-rose-200 leading-relaxed">
                {opaCount > 0 && sonarFindings.length > 0 ? (
                  <>
                    Terraform plan detected <strong className="text-white">{opaCount} OPA policy violations</strong> and static code analysis detected <strong className="text-white">{sonarFindings.length} application code findings</strong> ({sonarFindings.map((f: any) => `${f.cwe || f.severity}${f.file ? ` in ${f.file}` : ''}`).join(', ')}). All cloud rollout operations to AWS remain blocked until approved remediations are applied.
                  </>
                ) : opaCount > 0 ? (
                  <>
                    Terraform plan detected <strong className="text-white">{opaCount} OPA policy violations</strong> violating mandatory statutory controls. In accordance with the fail-closed architecture, all cloud rollout operations to AWS are strictly prohibited until approved remediations are applied.
                  </>
                ) : sonarFindings.length > 0 ? (
                  <>
                    Terraform infrastructure checks passed, but cloud deployment remains <strong className="text-white">strictly BLOCKED</strong> by the deterministic compliance gate due to <strong className="text-white">{sonarFindings.length} application code findings</strong> ({sonarFindings.map((f: any) => `${f.cwe || f.severity}${f.file ? ` in ${f.file}` : ''}`).join(', ')}).
                  </>
                ) : failedEvaluations.length > 0 ? (
                  <>
                    Cloud deployment remains <strong className="text-white">strictly BLOCKED</strong> by <strong className="text-white">{failedEvaluations.length} unsatisfied statutory requirements</strong>:{' '}
                    {failedEvaluations.map((e: any) => `${e.requirement_id}${e.reason ? ` (${e.reason})` : ''}`).join('; ')}.
                  </>
                ) : (
                  <>Cloud deployment is blocked by the deterministic compliance gate pending complete verification evidence.</>
                )}
              </p>
            </div>
          </div>
        </div>
      ) : deploySuccess ? (
        <div className="rounded-2xl border-2 border-emerald-500 bg-emerald-500/15 p-5 backdrop-blur-md">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500 text-white shrink-0 shadow-lg">
              <CheckCircle2 size={28} />
            </div>
            <div className="space-y-1">
              <span className="text-xs font-black uppercase tracking-widest text-emerald-400">AWS Simulated Rollout Successful</span>
              <h2 className="text-xl font-bold text-white tracking-tight">Deployment gate approved — simulated provisioning completed.</h2>
              <p className="text-xs text-emerald-200 leading-relaxed">
                Deterministic compliance verified at 100%. SHA-256 evidence hash logged into cryptographic audit ledger. Note: AWS provisioning is <strong className="text-white">100% SIMULATED</strong> (zero mutating AWS cloud API calls).
                {activeDeploymentId && <span className="block mt-1 font-mono text-[11px] text-emerald-300">Deployment Plan ID: {activeDeploymentId}</span>}
              </p>
            </div>
          </div>
        </div>
      ) : isPassed ? (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5 backdrop-blur-md">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <ShieldCheck size={26} className="text-emerald-600" />
              <div>
                <h3 className="text-sm font-bold text-white">Deterministic Compliance Gate: PASSED</h3>
                <p className="text-xs text-slate-300">AWAITING_APPROVAL: Compliance gate passed; administrator authorization required for simulated rollout.</p>
              </div>
            </div>
            <button
              onClick={handleApplyDeployment}
              disabled={isDeploying}
              className="rounded-xl bg-emerald-500 hover:bg-emerald-600 px-6 py-3 text-xs font-bold text-white transition shadow-lg flex items-center gap-2"
            >
              <CloudLightning size={16} /> {isDeploying ? 'Applying Simulated Rollout...' : 'Authorize & Apply (Simulated Rollout)'}
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-[#1C2633] bg-[#0B0F14] p-5 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <FileCode size={24} className="text-slate-400" />
            <div>
              <h3 className="text-sm font-bold text-white">
                {isLoadingHcl || isEvaluating ? 'Evaluating Deployment Gate...' : 'No Terraform Infrastructure Source Available'}
              </h3>
              <p className="text-xs text-slate-400">
                {isLoadingHcl || isEvaluating
                  ? 'Fetching project Terraform blueprint and verifying OPA & application security guardrails.'
                  : 'No Terraform infrastructure source is available for this project.'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Main Grid: HCL Editor & RL Remediation Panel */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Column: Terraform HCL Editor */}
        <div className="lg:col-span-6 space-y-4">
          <Card className="p-5 border border-[#1C2633] bg-[#0B0F14] space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileCode size={18} className="text-primary" />
                <h3 className="text-sm font-semibold text-white">Terraform Infrastructure Blueprint (.tf)</h3>
              </div>
              <button
                onClick={handleReEvaluate}
                disabled={isEvaluating || isLoadingHcl || !hasHcl}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary/10 border border-primary/30 px-3 py-1.5 text-xs font-bold text-primary hover:bg-primary/20 transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Play size={13} /> {isEvaluating ? 'Evaluating Gate...' : 'Re-Evaluate Gate'}
              </button>
            </div>

            {isLoadingHcl ? (
              <div className="flex h-[360px] items-center justify-center rounded-xl border border-[#1C2633] bg-[#06090D] p-4 font-mono text-xs text-slate-400">
                Loading Terraform infrastructure blueprint...
              </div>
            ) : hasHcl ? (
              <textarea
                value={hclCode}
                readOnly
                aria-label="Terraform Infrastructure Blueprint (.tf)"
                rows={17}
                className="w-full rounded-xl border border-[#1C2633] bg-[#06090D] p-4 font-mono text-xs text-slate-200 focus:border-primary focus:outline-none leading-relaxed"
              />
            ) : (
              <div className="flex h-[360px] items-center justify-center rounded-xl border border-[#1C2633] bg-[#06090D] p-6 text-center">
                <p className="font-mono text-xs text-slate-400">
                  No Terraform infrastructure source is available for this project.
                </p>
              </div>
            )}
          </Card>
        </div>

        {/* Right Column: Q-Learning RL Remediation & Findings Panel */}
        <div className="lg:col-span-6 space-y-4">
          {/* Active Application Security Findings if present */}
          {sonarFindings.length > 0 && (
            <Card className="p-5 border border-rose-500/30 bg-[#0B0F14] space-y-3">
              <div className="flex items-center justify-between border-b border-[#1C2633] pb-3">
                <div className="flex items-center gap-2">
                  <ShieldAlert size={18} className="text-rose-400" />
                  <div>
                    <h3 className="text-sm font-bold text-white">Application Security Findings</h3>
                    <p className="text-[10px] text-slate-400">
                      {appVerificationSource === 'SONARQUBE'
                        ? 'External SonarQube Verification • DPDP Rules 2025 (DPDPR-2025-R8.3)'
                        : 'Local Static Pattern Scanner • DPDP Rules 2025 (DPDPR-2025-R8.3)'}
                    </p>
                  </div>
                </div>
                <Badge variant="error">{sonarFindings.length} Code Findings</Badge>
              </div>

              <div className="space-y-2.5">
                {sonarFindings.map((f: any, idx: number) => (
                  <div key={idx} className="rounded-xl border border-rose-500/20 bg-[#111720] p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white">{f.title}</span>
                      <span className="rounded bg-rose-500/20 border border-rose-500/30 px-2 py-0.5 text-[10px] font-bold text-rose-400">
                        {f.severity} • {f.cwe || f.rule || 'FINDING'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300">{f.description}</p>
                    <div className="flex items-center gap-3 text-[10px] text-slate-400 font-mono pt-1">
                      <span>File: <strong className="text-primary">{f.file}</strong></span>
                      <span>Line: <strong className="text-primary">{f.line}</strong></span>
                      <span>Rule: <strong className="text-slate-300">{f.rule}</strong></span>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {isBlocked && rlRecommendations && rlRecommendations.length > 0 ? (
            <Card className="p-5 border border-purple-500/30 bg-[#0B0F14] space-y-4">
              <div className="flex items-center justify-between border-b border-[#1C2633] pb-3">
                <div className="flex items-center gap-2">
                  <Sparkles size={18} className="text-purple-400" />
                  <div>
                    <h3 className="text-sm font-bold text-white">Q-Learning RL Remediation Optimizer</h3>
                    <p className="text-[10px] text-slate-400">Learns optimal action sequence with cost/complexity trade-offs</p>
                  </div>
                </div>
                <button
                  onClick={applyRLRemediation}
                  disabled={isApplyingRL}
                  className="rounded-xl bg-purple-600 hover:bg-purple-700 px-4 py-2 text-xs font-bold text-white transition shadow-lg flex items-center gap-1.5"
                >
                  <RotateCcw size={14} /> {isApplyingRL ? 'Applying RL Fixes...' : 'Apply RL Remediation (FAIL → PASS)'}
                </button>
              </div>

              <div className="space-y-3">
                {rlRecommendations.map((rec) => (
                  <div key={rec.step} className="rounded-xl border border-purple-500/20 bg-[#111720] p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-purple-500 text-[10px] font-bold text-white">
                          {rec.step}
                        </span>
                        <span className="text-xs font-bold text-white">{rec.name}</span>
                      </div>
                      <span className="font-mono text-[10px] text-purple-300">Q-Score: {rec.q_value_score}</span>
                    </div>

                    <div className="flex items-center gap-4 text-[11px] text-slate-400">
                      <span>Target Control: <code className="text-primary">{rec.target_control}</code></span>
                      <span>Cost: {rec.cost_impact}</span>
                      <span>Complexity: {rec.complexity}</span>
                    </div>

                    <pre className="rounded-lg bg-[#06090D] p-2.5 font-mono text-[11px] text-slate-300 overflow-x-auto border border-[#1C2633]">
                      {rec.hcl_diff}
                    </pre>
                  </div>
                ))}
              </div>
            </Card>
          ) : hasEval ? (
            <Card className="p-5 border border-[#1C2633] bg-[#0B0F14] space-y-4">
              <div className="flex items-center justify-between border-b border-[#1C2633] pb-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck size={18} className="text-emerald-600" />
                  <h3 className="text-sm font-bold text-white">Compliance Evidence & Cryptographic Verification</h3>
                </div>
                <Badge variant={isBlocked ? "error" : "success"}>
                  {isBlocked ? "Mandatory Gate Blocked" : "All Controls Verified"}
                </Badge>
              </div>

              <div className="space-y-3 text-xs">
                <div className="rounded-xl border border-[#1C2633] bg-[#111720] p-3.5 space-y-1 font-mono">
                  <div className="text-slate-400">Evidence SHA-256 Hash:</div>
                  <div className="text-primary font-bold break-all">{evalResult?.evidence_hash}</div>
                </div>

                <div className="rounded-xl border border-[#1C2633] bg-[#111720] p-3.5 space-y-1">
                  <div className="font-semibold text-white">Application Security Verification ({appVerificationSource}):</div>
                  <div className={sonarFindings.length === 0 && appVerificationSource !== 'UNAVAILABLE' ? 'text-emerald-400' : 'text-rose-400'}>
                    {appSecuritySummaryText}
                  </div>
                </div>

                <div className="rounded-xl border border-[#1C2633] bg-[#111720] p-3.5 space-y-2">
                  <div className="font-semibold text-white">Statutory Evaluation Summary:</div>
                  {applicableEvaluations.length > 0 ? (
                    <ul className="space-y-1 text-slate-300 list-disc list-inside">
                      {applicableEvaluations.map((ev: any) => {
                        const statusColor =
                          ev.status === 'PASS'
                            ? 'text-emerald-400'
                            : ev.status === 'FAIL'
                              ? 'text-rose-400'
                              : 'text-amber-400'
                        return (
                          <li key={ev.requirement_id}>
                            <strong className={statusColor}>{ev.requirement_id}</strong> ({ev.regulation_id}): {ev.reason || ev.title} ({ev.status}).
                          </li>
                        )
                      })}
                    </ul>
                  ) : (
                    <p className="text-slate-400">No applicable statutory requirements reported for this evaluation run.</p>
                  )}
                </div>
              </div>
            </Card>
          ) : (
            <Card className="p-5 border border-[#1C2633] bg-[#0B0F14] space-y-4">
              <div className="flex items-center justify-between border-b border-[#1C2633] pb-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck size={18} className="text-slate-400" />
                  <h3 className="text-sm font-bold text-white">Compliance Evidence & Cryptographic Verification</h3>
                </div>
                <Badge variant="default">Not Evaluated</Badge>
              </div>
              <p className="text-xs text-slate-400">
                {isLoadingHcl || isEvaluating
                  ? 'Running deterministic compliance evaluation...'
                  : 'No Terraform infrastructure source is available for this project.'}
              </p>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
