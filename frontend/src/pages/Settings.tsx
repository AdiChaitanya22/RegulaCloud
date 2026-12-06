import {
  Server,
  CheckCircle,
  Lock,
  Bot,
  BookOpen,
} from 'lucide-react'
import { Card } from '../components/ui/card'

export function SettingsPage() {
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex justify-between items-center">
        <div>
          <p className="text-sm text-slate-400">Control Panel</p>
          <h1 className="text-3xl font-semibold tracking-[-0.04em] text-white">System Settings & Architecture</h1>
          <p className="text-xs text-slate-500 mt-1">
            Read-only runtime engine configuration, statutory compliance baselines, and security posture.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-3.5 py-1.5 text-xs font-semibold text-emerald-400">
          <CheckCircle size={14} /> System Operational (Fail-Closed)
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* System Information & IaC Pipeline */}
        <Card className="p-6 border border-[#1C2633] bg-[#0B0F14] rounded-3xl space-y-4">
          <div className="flex items-center gap-3 text-primary border-b border-[#1C2633]/60 pb-3">
            <Server size={18} />
            <h2 className="text-base font-semibold text-white">System Architecture & IaC Pipeline</h2>
          </div>
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between p-3 border border-[#1C2633] bg-[#111720]/50 rounded-2xl">
              <div>
                <div className="font-semibold text-white">Deployment Mode</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Simulation & non-provisioning verification</div>
              </div>
              <span className="font-mono text-emerald-400 font-semibold px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20">
                Simulated / Non-provisioning
              </span>
            </div>

            <div className="flex items-center justify-between p-3 border border-[#1C2633] bg-[#111720]/50 rounded-2xl">
              <div>
                <div className="font-semibold text-white">Target Cloud Region</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Indian jurisdiction deployment target</div>
              </div>
              <span className="font-mono text-slate-200 font-semibold">AWS ap-south-1 (Mumbai)</span>
            </div>

            <div className="flex items-center justify-between p-3 border border-[#1C2633] bg-[#111720]/50 rounded-2xl">
              <div>
                <div className="font-semibold text-white">IaC Engine</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Offline provider cache with strict subprocess timeout</div>
              </div>
              <span className="font-mono text-slate-200 font-semibold">Terraform v1.16+ Native Planning</span>
            </div>

            <div className="flex items-center justify-between p-3 border border-[#1C2633] bg-[#111720]/50 rounded-2xl">
              <div>
                <div className="font-semibold text-white">Policy Evaluation Engine</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Deterministic Rego policy ruleset execution</div>
              </div>
              <span className="font-mono text-primary font-semibold">Open Policy Agent (OPA)</span>
            </div>

            <div className="flex items-center justify-between p-3 border border-[#1C2633] bg-[#111720]/50 rounded-2xl">
              <div>
                <div className="font-semibold text-white">Code Security Scanner</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Deterministic local static pattern scanner & optional external SonarQube REST</div>
              </div>
              <span className="font-mono text-slate-200 font-semibold">Local Static Pattern / Optional SonarQube</span>
            </div>
          </div>
        </Card>

        {/* Statutory Knowledge Base */}
        <Card className="p-6 border border-[#1C2633] bg-[#0B0F14] rounded-3xl space-y-4">
          <div className="flex items-center gap-3 text-primary border-b border-[#1C2633]/60 pb-3">
            <BookOpen size={18} />
            <h2 className="text-base font-semibold text-white">Statutory Knowledge Base</h2>
          </div>
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between p-3 border border-[#1C2633] bg-[#111720]/50 rounded-2xl">
              <div>
                <div className="font-semibold text-white">India DPDP Act 2023</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Digital Personal Data Protection statutory rules</div>
              </div>
              <span className="flex items-center gap-1 font-semibold text-emerald-400">
                <CheckCircle size={13} /> Active & Enforced
              </span>
            </div>

            <div className="flex items-center justify-between p-3 border border-[#1C2633] bg-[#111720]/50 rounded-2xl">
              <div>
                <div className="font-semibold text-white">DPDP Rules 2025</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Statutory data fiduciary implementation standards</div>
              </div>
              <span className="flex items-center gap-1 font-semibold text-emerald-400">
                <CheckCircle size={13} /> Active & Enforced
              </span>
            </div>

            <div className="flex items-center justify-between p-3 border border-[#1C2633] bg-[#111720]/50 rounded-2xl">
              <div>
                <div className="font-semibold text-white">CERT-In Directions 2022</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Mandatory 6-hour incident logging & NTP sync directives</div>
              </div>
              <span className="flex items-center gap-1 font-semibold text-emerald-400">
                <CheckCircle size={13} /> Active & Enforced
              </span>
            </div>

            <div className="p-3 border border-[#1C2633]/60 bg-[#111720]/20 rounded-2xl text-slate-400 leading-relaxed text-[11px]">
              Statutory controls are mapped to Open Policy Agent Rego policies and evaluated deterministically against parsed Terraform Plan JSON representations prior to deployment approval.
            </div>
          </div>
        </Card>

        {/* Security & Access Controls */}
        <Card className="p-6 border border-[#1C2633] bg-[#0B0F14] rounded-3xl space-y-4">
          <div className="flex items-center gap-3 text-primary border-b border-[#1C2633]/60 pb-3">
            <Lock size={18} />
            <h2 className="text-base font-semibold text-white">Security & Access Governance</h2>
          </div>
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between p-3 border border-[#1C2633] bg-[#111720]/50 rounded-2xl">
              <div>
                <div className="font-semibold text-white">Audit Log Integrity</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Cryptographic entry chaining</div>
              </div>
              <span className="font-mono text-xs font-semibold text-slate-200">
                SHA-256 Tamper-Evident Hash Chain
              </span>
            </div>

            <div className="flex items-center justify-between p-3 border border-[#1C2633] bg-[#111720]/50 rounded-2xl">
              <div>
                <div className="font-semibold text-white">Cloud Rollout Gate</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Compliance blocking threshold</div>
              </div>
              <span className="font-mono text-xs font-semibold text-rose-400">
                Strict Fail-Closed (100% Pass Required)
              </span>
            </div>

            <div className="flex items-center justify-between p-3 border border-[#1C2633] bg-[#111720]/50 rounded-2xl">
              <div>
                <div className="font-semibold text-white">Rollout Authorization</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Deployment mutation permission</div>
              </div>
              <span className="font-mono text-xs font-semibold text-amber-400">
                ADMIN Role Required
              </span>
            </div>

            <div className="flex items-center justify-between p-3 border border-[#1C2633] bg-[#111720]/50 rounded-2xl">
              <div>
                <div className="font-semibold text-white">Evidence Binding</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Plan and evaluation certificate digest</div>
              </div>
              <span className="font-mono text-xs font-semibold text-slate-300">
                SHA-256 Native Plan Hash
              </span>
            </div>
          </div>
        </Card>

        {/* AI Compliance Copilot */}
        <Card className="p-6 border border-[#1C2633] bg-[#0B0F14] rounded-3xl space-y-4">
          <div className="flex items-center gap-3 text-primary border-b border-[#1C2633]/60 pb-3">
            <Bot size={18} />
            <h2 className="text-base font-semibold text-white">AI Compliance Copilot Telemetry</h2>
          </div>
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between p-3 border border-[#1C2633] bg-[#111720]/50 rounded-2xl">
              <div>
                <div className="font-semibold text-white">Execution Mode</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Statutory retrieval augmented generation</div>
              </div>
              <span className="font-mono text-xs font-semibold text-primary">
                Grounded RAG Mode
              </span>
            </div>

            <div className="flex items-center justify-between p-3 border border-[#1C2633] bg-[#111720]/50 rounded-2xl">
              <div>
                <div className="font-semibold text-white">Mutating Authority</div>
                <div className="text-[11px] text-slate-400 mt-0.5">State modification privileges</div>
              </div>
              <span className="font-mono text-xs font-semibold text-emerald-400">
                Zero Mutating Authority (Read-Only)
              </span>
            </div>

            <div className="flex items-center justify-between p-3 border border-[#1C2633] bg-[#111720]/50 rounded-2xl">
              <div>
                <div className="font-semibold text-white">Model Provider</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Multi-tier LLM inference</div>
              </div>
              <span className="font-mono text-xs font-semibold text-slate-200">
                Gemini 2.5 Flash / Local Deterministic
              </span>
            </div>

            <div className="p-3 border border-[#1C2633]/60 bg-[#111720]/20 rounded-2xl text-slate-400 leading-relaxed text-[11px]">
              The AI Copilot operates strictly in advisory capacity. It assists in explaining statutory violations, suggesting IaC remediations, and generating audit summaries, with no capability to directly approve deployments or mutate infrastructure.
            </div>
          </div>
        </Card>
      </div>
    </div>
  )
}
