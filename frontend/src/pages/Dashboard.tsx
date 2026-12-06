import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  Activity,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  FileCode,
  Sparkles,
  RefreshCw,
  Download,
} from 'lucide-react'
import { Card } from '../components/ui/card'
import { StatCard } from '../components/ui/stat-card'
import { AnimatedCounter } from '../components/ui/animated-counter'
import { ComplianceTrend } from '../components/charts/ComplianceTrend'
import { SecuritySeverity } from '../components/charts/SecuritySeverity'
import { request } from '../services/api'
import { complianceService } from '../services/complianceService'
import { useProject } from '../context/ProjectContext'

export function DashboardPage() {
  const [stats, setStats] = useState<any | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isScanning, setIsScanning] = useState(false)
  const [scanMessage, setScanMessage] = useState<string | null>(null)
  const { activeProject } = useProject()

  const loadStats = async () => {
    setIsLoading(true)
    try {
      const res = await request<any>('/dashboard/stats')
      if (res.data) {
        setStats(res.data)
      }
    } catch (e) {
      console.error('Failed to load dashboard stats', e)
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    loadStats()
  }, [])

  const triggerScan = async () => {
    if (!activeProject) return
    setIsScanning(true)
    setScanMessage('Executing deterministic compliance scan across project portfolio...')
    try {
      await complianceService.evaluateCompliance(activeProject.id)
      await loadStats()
      setScanMessage('Compliance scan completed and metrics updated from live database.')
      setTimeout(() => setScanMessage(null), 4000)
    } catch (e) {
      console.error('Scan error', e)
      setScanMessage('Compliance scan failed.')
    } finally {
      setIsScanning(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-sm text-slate-400">Continuous Regulatory Telemetry</p>
          <h1 className="text-3xl font-semibold tracking-[-0.04em] text-white">Production Environment</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={triggerScan}
            disabled={isScanning}
            className="inline-flex items-center gap-2 rounded-xl border border-[#1C2633] bg-[#111720] px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-[#1C2633] transition disabled:opacity-50"
          >
            <RefreshCw size={16} className={`text-primary ${isScanning ? 'animate-spin' : ''}`} />
            {isScanning ? 'Scanning...' : 'Trigger Scan'}
          </button>
          <Link
            to="/compliance"
            className="inline-flex items-center gap-2 rounded-xl border border-[#1C2633] bg-[#111720] px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-[#1C2633] transition"
          >
            <TrendingUp size={16} className="text-primary" />
            Compliance Matrix
          </Link>
        </div>
      </div>

      {scanMessage && (
        <div className="rounded-xl border border-primary/30 bg-primary/10 p-3 text-xs font-semibold text-primary animate-pulse flex items-center justify-between">
          <span>{scanMessage}</span>
          <button onClick={() => setScanMessage(null)} className="text-slate-400 hover:text-white">Dismiss</button>
        </div>
      )}

      {/* KPI Stats Grid */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <StatCard
          label="Compliance Score"
          value={isLoading || !stats ? "—" : <AnimatedCounter value={Math.round(stats.complianceScore)} suffix="%" />}
          trend={isLoading || !stats ? "Loading..." : `${stats.activeProjects} Active Projects`}
          icon={<ShieldCheck size={16} />}
        />
        <StatCard
          label="Security Findings"
          value={isLoading || !stats ? "—" : <AnimatedCounter value={stats.securityFindings} />}
          trend={isLoading || !stats ? "Loading..." : `${stats.criticalFindings || 0} Critical / High`}
          icon={<ShieldAlert size={16} />}
        />
        <StatCard
          label="Active Controls"
          value={isLoading || !stats ? "—" : <AnimatedCounter value={stats.monitoredControls} />}
          trend="Active Technical Controls"
          icon={<Activity size={16} />}
        />
        <StatCard
          label="Total Deployments"
          value={isLoading || !stats ? "—" : <AnimatedCounter value={stats.deploymentsTotal} />}
          trend={isLoading || !stats ? "Loading..." : `${stats.deploymentsSuccess} Success / ${stats.deploymentsBlocked} Blocked`}
          icon={<CheckCircle2 size={16} />}
        />
        <StatCard
          label="Resource Coverage"
          value={isLoading || !stats ? "—" : <span>{stats.unsupportedResources === 0 ? "100%" : "Partial"}</span>}
          trend={isLoading || !stats ? "Loading..." : `${stats.unsupportedResources || 0} Unsupported`}
          icon={<Activity size={16} />}
        />
      </div>

      {/* Active Project Status Banner (Requirement 14 & 17) */}
      {activeProject ? (
        <Card className="p-4 border border-[#1C2633] bg-[#0B0F14] rounded-2xl flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-primary/10 border border-primary/20 text-primary">
              <ShieldCheck size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs uppercase tracking-wider text-slate-500 font-bold">Active Project Context</span>
                <span className="rounded px-2 py-0.5 text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  {activeProject.status || 'Active'}
                </span>
              </div>
              <div className="text-base font-bold text-white mt-0.5">{activeProject.name}</div>
              <div className="text-xs text-slate-400 font-mono mt-0.5">
                Target: {activeProject.cloudProvider} ({activeProject.region}) • Jurisdiction: India (DPDPA 2023 / CERT-In)
              </div>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right">
              <div className="text-xs text-slate-500 font-semibold">Project Score</div>
              <div className="text-xl font-bold text-white font-mono">{activeProject.complianceScore}%</div>
            </div>
            <Link
              to="/projects"
              className="rounded-xl border border-[#1C2633] bg-[#111720] px-3.5 py-2 text-xs font-semibold text-slate-300 hover:text-white hover:bg-[#1C2633] transition"
            >
              Change Project
            </Link>
          </div>
        </Card>
      ) : (
        <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-amber-200">
            <strong className="text-white">Portfolio View Active:</strong> Showing aggregated metrics across all projects. Select a specific project to inspect its dedicated infrastructure topology and evaluation history.
          </div>
          <Link
            to="/projects"
            className="rounded-xl bg-amber-500 hover:bg-amber-600 px-4 py-2 text-xs font-bold text-black transition"
          >
            Select Active Project
          </Link>
        </div>
      )}

      {/* Quick Actions Bar */}
      <Card className="p-4 border border-[#1C2633] bg-[#0B0F14]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Quick Actions</span>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/deploy"
              className="inline-flex items-center gap-2 rounded-xl bg-primary/10 border border-primary/20 px-4 py-2 text-xs font-bold text-primary hover:bg-primary/25 transition"
            >
              <FileCode size={14} /> New Deployment
            </Link>
            <Link
              to="/ai-assistant"
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500/10 border border-amber-500/20 px-4 py-2 text-xs font-bold text-amber-500 hover:bg-amber-500/25 transition"
            >
              <Sparkles size={14} /> Ask Assistant
            </Link>
            <Link
              to="/reports"
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-4 py-2 text-xs font-bold text-emerald-600 hover:bg-emerald-500/25 transition"
            >
              <Download size={14} /> Compile Reports
            </Link>
          </div>
        </div>
      </Card>

      {/* Primary Charts Section */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5 border border-[#1C2633] bg-[#0B0F14] rounded-3xl">
          <div className="mb-5 flex items-center justify-between">
            <h2 className="text-lg font-medium text-white">Compliance Trend</h2>
            <span className="text-xs uppercase tracking-[0.18em] text-emerald-600 font-bold">Average Score</span>
          </div>
          <ComplianceTrend data={stats?.trend || []} />
        </Card>

        <Card className="p-5 border border-[#1C2633] bg-[#0B0F14] rounded-3xl">
          <div className="mb-5 flex items-center justify-between">
            <h2 className="text-lg font-medium text-white">Control Status Distribution</h2>
            <span className="text-xs uppercase tracking-[0.18em] text-slate-500 font-bold">Latest Runs</span>
          </div>
          <SecuritySeverity data={stats?.controlDistribution || []} />
        </Card>
      </div>

      {/* Recent Activity Table */}
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="grid gap-6">
        <Card className="p-5 border border-[#1C2633] bg-[#0B0F14] rounded-3xl">
          <h2 className="mb-4 text-lg font-medium text-white">Recent Compliance & Scanner Activity</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-300">
              <thead className="border-b border-[#1C2633] text-xs uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="pb-3 pr-4 font-semibold">Event</th>
                  <th className="pb-3 pr-4 font-semibold">Details</th>
                  <th className="pb-3 pr-4 font-semibold">Time</th>
                  <th className="pb-3 font-semibold text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2633]/60">
                {(stats?.recentActivities || []).map((act: any) => (
                  <tr key={act.id} className="hover:bg-[#111720]/20 transition">
                    <td className="py-3.5 pr-4 font-semibold text-white">{act.event}</td>
                    <td className="py-3.5 pr-4 text-slate-400 text-xs">{act.details}</td>
                    <td className="py-3.5 pr-4 text-slate-500 text-xs">{act.time}</td>
                    <td className="py-3.5 text-right">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                          act.type === 'success' || act.type === 'scan'
                            ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-600'
                            : act.type === 'alert'
                              ? 'border-rose-500/20 bg-rose-500/10 text-rose-500'
                              : act.type === 'ai'
                                ? 'border-amber-500/20 bg-amber-500/10 text-amber-600'
                                : 'border-blue-500/20 bg-blue-500/10 text-primary'
                        }`}
                      >
                        {act.type}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </motion.div>
    </div>
  )
}
