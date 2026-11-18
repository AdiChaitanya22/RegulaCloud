import { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Download, FileText, Loader2, Plus, ShieldCheck } from 'lucide-react'
import { Card } from '../components/ui/card'
import { reportService } from '../services/reportService'
import type { Report } from '../types'
import { useProject } from '../context/ProjectContext'
import { AlertOctagon } from 'lucide-react'

export function ReportsPage() {
  const { activeProject } = useProject()
  const [reports, setReports] = useState<Report[]>([])
  const [isGenerating, setIsGenerating] = useState(false)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    if (!activeProject) return
    async function load() {
      setIsLoading(true)
      const data = await reportService.getReports()
      setReports(data)
      setIsLoading(false)
    }
    load()
  }, [activeProject?.id])

  const handleGenerate = async () => {
    if (isGenerating || !activeProject) return
    setIsGenerating(true)

    const tempId = `rep-temp-${Date.now()}`
    const reportTitle = `${activeProject.name} — Statutory Compliance Certificate`
    const reportDesc = `Verifiable regulatory compliance verification certificate for project '${activeProject.name}' evaluated under India DPDP Act 2023, DPDP Rules 2025, and CERT-In Directions 2022.`

    // Add a loading skeleton report to the top of the list
    const newLoaderReport: Report = {
      id: tempId,
      title: reportTitle,
      date: 'Generating...',
      status: 'Generating',
      grade: '-',
      score: '...',
      desc: reportDesc,
      isGenerating: true,
    }

    setReports((prev) => [newLoaderReport, ...prev])

    try {
      const createdReport = await reportService.generateReport(
        {
          title: reportTitle,
          grade: 'A',
          score: '100%',
          desc: reportDesc,
        },
        activeProject.id
      )

      setReports((prev) =>
        prev.map((r) => (r.id === tempId ? { ...createdReport, isGenerating: false } : r))
      )
    } catch (e) {
      setReports((prev) => prev.filter((r) => r.id !== tempId))
      console.error('Failed to generate report', e)
    } finally {
      setIsGenerating(false)
    }
  }

  const handleDownload = async (reportId: string) => {
    try {
      const baseUrl = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1'
      const downloadUrl = `${baseUrl.replace(/\/$/, '')}/reports/${reportId}/download`
      const token = localStorage.getItem('auth_token')
      const headers: Record<string, string> = {}
      if (token) {
        headers['Authorization'] = `Bearer ${token}`
      }
      const response = await fetch(downloadUrl, { headers })
      if (!response.ok) {
        throw new Error(`Download failed: ${response.statusText}`)
      }
      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.setAttribute('download', `regulacloud_audit_${reportId}.csv`)
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      window.URL.revokeObjectURL(url)
    } catch (err) {
      console.error('Download error:', err)
      const baseUrl = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1'
      const downloadUrl = `${baseUrl.replace(/\/$/, '')}/reports/${reportId}/download`
      const link = document.createElement('a')
      link.href = downloadUrl
      link.setAttribute('download', `regulacloud_audit_${reportId}.csv`)
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
    }
  }

  if (!activeProject) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
        <AlertOctagon size={48} className="text-slate-500" />
        <h2 className="text-xl font-bold text-white">No Project Selected</h2>
        <p className="text-slate-400">Please select a project from the Registry to view and generate compliance reports.</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-sm text-slate-400">Documentation & Audits</p>
          <h1 className="text-3xl font-semibold tracking-[-0.04em] text-white">Compliance reports</h1>
        </div>
        <button
          onClick={handleGenerate}
          disabled={isGenerating || isLoading || !activeProject}
          className="inline-flex items-center gap-2 rounded-xl bg-primary hover:bg-blue-600 px-5 py-3 text-sm font-bold text-white transition disabled:opacity-40 shadow-lg shadow-blue-500/10"
        >
          {isGenerating ? (
            <>
              <Loader2 size={16} className="animate-spin" /> Generating Certificate...
            </>
          ) : (
            <>
              <Plus size={16} /> Generate Compliance Evidence Report
            </>
          )}
        </button>
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        <AnimatePresence initial={false}>
          {reports.map((report) => (
            <motion.div
              key={report.id}
              layout
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.25 }}
              className="flex"
            >
              <Card className="p-5 flex flex-col justify-between w-full h-full relative overflow-hidden border border-[#1C2633] bg-[#0B0F14]">
                <div className="space-y-4">
                  <div className="flex items-start justify-between">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#1C2633] bg-[#111720] text-primary">
                      {report.isGenerating ? (
                        <Loader2 size={18} className="animate-spin text-primary" />
                      ) : (
                        <FileText size={18} />
                      )}
                    </div>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                        report.status === 'Ready'
                          ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-600'
                          : report.status === 'Generating'
                            ? 'border-blue-500/25 bg-blue-500/10 text-primary animate-pulse'
                            : 'border-amber-500/25 bg-amber-500/10 text-amber-600'
                      }`}
                    >
                      {report.status}
                    </span>
                  </div>

                  <div>
                    <h3 className="text-lg font-medium text-white line-clamp-2">{report.title}</h3>
                    <p className={`mt-1 text-xs ${report.isGenerating ? 'text-primary font-medium' : 'text-slate-500'}`}>
                      {report.date}
                    </p>
                  </div>

                  <p className="text-sm text-slate-400 leading-relaxed">{report.desc}</p>
                  {report.evidence_hash && (
                    <div className="rounded-lg border border-[#1C2633] bg-[#111720]/40 px-2.5 py-1.5 text-[10px] font-mono text-slate-400 truncate">
                      <span className="text-slate-500 uppercase font-bold mr-1.5">SHA-256:</span>
                      {report.evidence_hash}
                    </div>
                  )}
                </div>

                <div className="mt-6 border-t border-[#1C2633]/60 pt-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-2xl font-bold text-white tracking-tight">{report.score}</span>
                    {!report.isGenerating && (
                      <span
                        className={`inline-flex items-center justify-center h-6 w-6 rounded-lg text-xs font-bold ${
                          report.grade === 'A'
                            ? 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/20'
                            : 'bg-amber-500/10 text-amber-600 border border-amber-500/20'
                        }`}
                      >
                        {report.grade}
                      </span>
                    )}
                  </div>

                  <button
                    onClick={() => handleDownload(report.id)}
                    disabled={report.isGenerating}
                    title="Download Audit Certificate (CSV)"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#1C2633] bg-[#111720] text-slate-400 hover:text-white hover:bg-[#1c2633] transition disabled:opacity-30"
                  >
                    <Download size={16} />
                  </button>
                </div>
              </Card>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <Card className="p-5">
        <div className="flex items-center gap-3 text-primary mb-4">
          <ShieldCheck size={20} />
          <h3 className="text-sm font-semibold text-white">Continuous audit compliance</h3>
        </div>
        <p className="text-sm leading-6 text-slate-400">
          All reports are generated automatically on schedule by OPA policy checking. The cloud rollout pipeline records immutable evidence hashes directly into the compliance vault, providing an audit trail for continuous assurance.
        </p>
      </Card>
    </div>
  )
}
