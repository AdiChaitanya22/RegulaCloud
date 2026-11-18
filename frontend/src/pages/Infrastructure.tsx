import { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  Cloud,
  Database,
  Users,
  Server,
  Lock,
  AlertTriangle,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  LayoutGrid,
  Network,
  Shield,
  Radio,
  FileCode,
} from 'lucide-react'
import { Card } from '../components/ui/card'
import { Badge } from '../components/ui/badge'
import { request } from '../services/api'
import { useProject } from '../context/ProjectContext'

interface TopologyNode {
  id: string
  address: string
  type: string
  name: string
  provider: string
  module: string | null
  category: string
  region: string
  compliance_status: 'PASS' | 'FAIL' | 'UNKNOWN' | 'NOT_APPLICABLE' | 'UNSUPPORTED'
  supported: boolean
  control_count: number
  failed_control_count: number
  attributes: Record<string, any>
  controls: { control_id: string; status: string }[]
}

interface TopologyData {
  project_id: string
  project_name?: string
  evaluation_run_id?: string
  evaluation_source?: string
  plan_hash?: string
  stale: boolean
  status?: string
  message?: string
  resources: TopologyNode[]
  edges: { source: string; target: string; type?: string }[]
  coverage: {
    total_resources: number
    supported_resources: number
    unsupported_resources: number
    resource_coverage_percent: number
    controls_evaluated?: number
    resources_passed: number
    resources_failed: number
    resources_unknown?: number
  }
}

interface CategoryTier {
  id: string
  label: string
  iconName: string
  categories: string[]
}

const CATEGORY_TIERS: CategoryTier[] = [
  { id: 'security', label: 'Identity & Security', iconName: 'lock', categories: ['IDENTITY', 'SECURITY'] },
  { id: 'network', label: 'Network Architecture', iconName: 'network', categories: ['NETWORK'] },
  { id: 'compute', label: 'Compute & Workloads', iconName: 'server', categories: ['COMPUTE', 'SERVERLESS'] },
  { id: 'data', label: 'Data & Storage', iconName: 'database', categories: ['DATABASE', 'STORAGE'] },
  { id: 'observability', label: 'Observability & Messaging', iconName: 'radio', categories: ['LOGGING', 'MESSAGING', 'OTHER'] },
]

export function InfrastructurePage() {
  const { activeProject } = useProject()
  const [data, setData] = useState<TopologyData | null>(null)
  const [selectedNode, setSelectedNode] = useState<TopologyNode | null>(null)
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [viewMode, setViewMode] = useState<'graph' | 'list'>('graph')
  const [zoom, setZoom] = useState<number>(1.0)

  useEffect(() => {
    if (!activeProject) {
      setData(null)
      setSelectedNode(null)
      return
    }

    const loadTopology = async () => {
      setLoading(true)
      try {
        const res = await request<TopologyData>(`/projects/${activeProject.id}/infrastructure/topology`)
        if (res.data) {
          setData(res.data)
          if (res.data.resources && res.data.resources.length > 0) {
            setSelectedNode(res.data.resources[0])
          } else {
            setSelectedNode(null)
          }
        }
      } catch (err) {
        console.error('Failed to load topology', err)
      } finally {
        setLoading(false)
      }
    }

    loadTopology()
  }, [activeProject])

  // Deterministic SVG Graph Layout Calculation
  const layout = useMemo(() => {
    if (!data?.resources || data.resources.length === 0) {
      return null
    }

    const NODE_WIDTH = 220
    const NODE_HEIGHT = 74
    const COL_GAP = 70
    const ROW_GAP = 20
    const PADDING_X = 40
    const PADDING_Y = 50

    // Group resources into tiers
    const tieredGroups = CATEGORY_TIERS.map((tier) => ({
      tier,
      nodes: data.resources.filter((r) =>
        tier.categories.includes((r.category || 'OTHER').toUpperCase())
      ),
    })).filter((group) => group.nodes.length > 0)

    // Fallback: If no nodes matched known categories, put all in a single column
    if (tieredGroups.length === 0) {
      tieredGroups.push({
        tier: { id: 'resources', label: 'Cloud Resources', iconName: 'cloud', categories: [] },
        nodes: data.resources,
      })
    }

    const nodePositions = new Map<string, { x: number; y: number; node: TopologyNode; colIndex: number; rowIndex: number }>()

    let maxRows = 0
    tieredGroups.forEach((group, colIdx) => {
      const x = PADDING_X + colIdx * (NODE_WIDTH + COL_GAP)
      maxRows = Math.max(maxRows, group.nodes.length)
      group.nodes.forEach((node, rowIdx) => {
        const y = PADDING_Y + rowIdx * (NODE_HEIGHT + ROW_GAP)
        nodePositions.set(node.id, { x, y, node, colIndex: colIdx, rowIndex: rowIdx })
      })
    })

    const svgWidth = Math.max(900, PADDING_X * 2 + tieredGroups.length * (NODE_WIDTH + COL_GAP))
    const svgHeight = Math.max(480, PADDING_Y * 2 + maxRows * (NODE_HEIGHT + ROW_GAP) + 30)

    // Compute edge paths
    const computedEdges = (data.edges || []).map((edge, idx) => {
      const sourcePos = nodePositions.get(edge.source)
      const targetPos = nodePositions.get(edge.target)

      if (!sourcePos || !targetPos) return null

      const x1 = sourcePos.x + NODE_WIDTH
      const y1 = sourcePos.y + NODE_HEIGHT / 2
      const x2 = targetPos.x
      const y2 = targetPos.y + NODE_HEIGHT / 2

      let pathD = ''
      if (x2 > x1) {
        const dx = Math.max(25, (x2 - x1) / 2)
        pathD = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
      } else {
        // Source is to right of target or same column -> loop curve
        const curveOffset = 35 + (idx % 3) * 8
        pathD = `M ${x1} ${y1} C ${x1 + curveOffset} ${y1 - curveOffset}, ${x2 - curveOffset} ${y2 - curveOffset}, ${x2} ${y2}`
      }

      return {
        id: `${edge.source}->${edge.target}-${idx}`,
        source: edge.source,
        target: edge.target,
        pathD,
      }
    }).filter(Boolean) as { id: string; source: string; target: string; pathD: string }[]

    return {
      svgWidth,
      svgHeight,
      tieredGroups,
      nodePositions,
      computedEdges,
      nodeWidth: NODE_WIDTH,
      nodeHeight: NODE_HEIGHT,
      paddingX: PADDING_X,
      colGap: COL_GAP,
    }
  }, [data])

  if (!activeProject) {
    return (
      <div className="flex min-h-[480px] items-center justify-center rounded-3xl border border-[#1C2633] bg-[#0B0F14] p-8">
        <div className="text-center max-w-md space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#111720] border border-[#1C2633] text-slate-500">
            <Cloud size={28} />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white">Select a Project</h2>
            <p className="mt-2 text-xs text-slate-400 leading-relaxed">
              Please select an active project from the Registry to view its native infrastructure dependency graph and policy coverage.
            </p>
          </div>
          <Link
            to="/projects"
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-xs font-bold text-white hover:bg-blue-600 transition shadow-lg"
          >
            Go to Projects
          </Link>
        </div>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center rounded-3xl border border-[#1C2633] bg-[#0B0F14]">
        <div className="text-center space-y-3">
          <Activity size={32} className="animate-spin mx-auto text-primary" />
          <p className="text-sm font-semibold text-slate-300">Compiling native infrastructure topology graph...</p>
          <p className="text-xs text-slate-500">Parsing native Terraform plan and mapping technical controls</p>
        </div>
      </div>
    )
  }

  // Handle empty or un-evaluated state
  if (
    !data ||
    data.status === 'NO_EVALUATION' ||
    data.status === 'UNSUPPORTED_SOURCE' ||
    !data.resources ||
    data.resources.length === 0
  ) {
    return (
      <div className="space-y-6">
        <div>
          <p className="text-sm text-slate-400">Native Plan Intelligence</p>
          <h1 className="text-3xl font-semibold tracking-[-0.04em] text-white">Infrastructure Map</h1>
        </div>

        <div className="flex min-h-[480px] items-center justify-center rounded-3xl border border-[#1C2633] bg-[#0B0F14] p-8">
          <div className="text-center max-w-md space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#111720] border border-[#1C2633] text-amber-400">
              <AlertTriangle size={28} />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">No evaluated infrastructure topology is available yet</h2>
              <p className="mt-2 text-xs text-slate-400 leading-relaxed">
                Run a compliance evaluation on this project to compile native Terraform Plan evidence and generate the deterministic dependency topology.
              </p>
            </div>
            <Link
              to="/compliance"
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-xs font-bold text-white hover:bg-blue-600 transition shadow-lg"
            >
              Evaluate Project
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'FAIL':
        return {
          border: '#f43f5e',
          bg: '#1c1015',
          text: '#f43f5e',
          badgeVariant: 'error' as const,
          label: 'FAIL',
        }
      case 'UNKNOWN':
        return {
          border: '#f59e0b',
          bg: '#1c1810',
          text: '#f59e0b',
          badgeVariant: 'warning' as const,
          label: 'UNKNOWN',
        }
      case 'PASS':
        return {
          border: '#10b981',
          bg: '#0d1a16',
          text: '#10b981',
          badgeVariant: 'success' as const,
          label: 'PASS',
        }
      case 'UNSUPPORTED':
      default:
        return {
          border: '#475569',
          bg: '#111720',
          text: '#94a3b8',
          badgeVariant: 'default' as const,
          label: 'UNSUPPORTED',
        }
    }
  }

  const getCategoryIcon = (category: string) => {
    switch ((category || '').toUpperCase()) {
      case 'DATABASE':
        return <Database size={14} />
      case 'STORAGE':
        return <Database size={14} />
      case 'COMPUTE':
        return <Server size={14} />
      case 'SECURITY':
        return <Lock size={14} />
      case 'IDENTITY':
        return <Users size={14} />
      case 'NETWORK':
        return <Network size={14} />
      case 'LOGGING':
        return <Radio size={14} />
      default:
        return <Cloud size={14} />
    }
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs uppercase tracking-widest font-bold text-primary">Native Plan Intelligence</span>
            {data.stale ? (
              <span className="rounded-md bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[10px] font-bold text-amber-400">
                LATEST EVALUATED TOPOLOGY
              </span>
            ) : (
              <span className="rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                CURRENT EVALUATED TOPOLOGY
              </span>
            )}
          </div>
          <h1 className="text-3xl font-semibold tracking-[-0.04em] text-white">Infrastructure Map & Visual Topology</h1>
        </div>

        {/* Header Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {/* View Mode Toggle */}
          <div className="flex items-center rounded-xl bg-[#111720] border border-[#1C2633] p-1">
            <button
              onClick={() => setViewMode('graph')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition ${
                viewMode === 'graph' ? 'bg-primary text-white shadow-lg' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Network size={13} /> Visual Graph
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition ${
                viewMode === 'list' ? 'bg-primary text-white shadow-lg' : 'text-slate-400 hover:text-white'
              }`}
            >
              <LayoutGrid size={13} /> Table List
            </button>
          </div>

          <div className="inline-flex items-center gap-2 rounded-xl border border-[#1C2633] bg-[#111720] px-3.5 py-2 text-xs font-mono text-slate-300">
            <Cloud size={14} className="text-primary" />
            <span>AWS ap-south-1</span>
          </div>
        </div>
      </div>

      {/* Stale Evaluation Warning Banner */}
      {data.stale && (
        <div className="rounded-2xl border-2 border-rose-500/40 bg-rose-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/20 text-rose-400 shrink-0">
              <AlertTriangle size={20} />
            </div>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-rose-400">
                Evaluation Stale — Infrastructure Changed
              </div>
              <p className="text-xs text-rose-200 mt-0.5">
                Evaluation stale — project infrastructure changed after the latest compliance evaluation. Re-evaluation required.
              </p>
            </div>
          </div>
          <Link
            to="/compliance"
            className="rounded-xl bg-rose-500 hover:bg-rose-600 px-4 py-2 text-xs font-bold text-white transition shadow-lg shrink-0"
          >
            Re-evaluate Project
          </Link>
        </div>
      )}

      {/* Metric Cards Grid */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4 border border-[#1C2633] bg-[#0B0F14] rounded-2xl">
          <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">Total Infrastructure Nodes</div>
          <div className="mt-2 text-2xl font-bold font-mono text-white">{data.coverage.total_resources}</div>
          <div className="text-[11px] text-slate-400 mt-1">Parsed Terraform plan resources</div>
        </Card>

        <Card className="p-4 border border-[#1C2633] bg-[#0B0F14] rounded-2xl">
          <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">Policy Evaluation Coverage</div>
          <div className="mt-2 text-2xl font-bold font-mono text-white">{data.coverage.resource_coverage_percent}%</div>
          <div className="text-[11px] text-slate-400 mt-1">
            {data.coverage.supported_resources} of {data.coverage.total_resources} resources mapped
          </div>
        </Card>

        <Card className="p-4 border border-[#1C2633] bg-[#0B0F14] rounded-2xl">
          <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-400">Compliant Nodes</div>
          <div className="mt-2 text-2xl font-bold font-mono text-emerald-400">{data.coverage.resources_passed}</div>
          <div className="text-[11px] text-slate-400 mt-1">100% statutory guardrail verified</div>
        </Card>

        <Card className="p-4 border border-[#1C2633] bg-[#0B0F14] rounded-2xl">
          <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-rose-400">Non-Compliant Nodes</div>
          <div className="mt-2 text-2xl font-bold font-mono text-rose-400">{data.coverage.resources_failed}</div>
          <div className="text-[11px] text-slate-400 mt-1">Mandatory policy violations present</div>
        </Card>
      </div>

      {/* Policy Coverage Distinction Explanation Banner */}
      <div className="rounded-2xl border border-[#1C2633] bg-[#0B0F14] p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-xs uppercase tracking-wider text-slate-400 font-bold">Policy Coverage Distinction</span>
            <span className="font-mono text-xs font-bold text-primary">
              {data.coverage.supported_resources} / {data.coverage.total_resources} resources ({data.coverage.resource_coverage_percent}%)
            </span>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Coverage measures whether RegulaCloud has mapped controls for the resource. It is separate from compliance status.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs font-mono text-slate-400 shrink-0">
          <span className="text-emerald-400 font-semibold">{data.coverage.resources_passed} Passed</span> •{' '}
          <span className="text-rose-400 font-semibold">{data.coverage.resources_failed} Failed</span> •{' '}
          <span className="text-slate-500 font-semibold">{data.coverage.unsupported_resources} Unmapped</span>
        </div>
      </div>

      {/* Main Content Layout: Graph / List + Node Details Panel */}
      <div className="grid gap-6 xl:grid-cols-[1.55fr_1fr]">
        {/* Left Column: Visual Graph or List */}
        <Card className="p-5 border border-[#1C2633] bg-[#0B0F14] rounded-3xl min-h-[580px] flex flex-col">
          {/* Graph Toolbar & Legend */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1C2633]/60 pb-4 mb-4">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                {viewMode === 'graph' ? 'Interactive Dependency Graph' : 'Resource Inventory'}
              </span>
              <span className="text-[11px] text-slate-500 font-mono">
                ({data.resources.length} nodes, {data.edges.length} edges)
              </span>
            </div>

            {viewMode === 'graph' && (
              <div className="flex items-center gap-2">
                {/* Zoom Controls */}
                <div className="flex items-center rounded-xl bg-[#111720] border border-[#1C2633] p-1">
                  <button
                    onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.15) * 100) / 100))}
                    className="p-1 text-slate-400 hover:text-white transition rounded"
                    title="Zoom out"
                  >
                    <ZoomOut size={13} />
                  </button>
                  <span className="px-2 text-[11px] font-mono font-semibold text-slate-300">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    onClick={() => setZoom((z) => Math.min(1.5, Math.round((z + 0.15) * 100) / 100))}
                    className="p-1 text-slate-400 hover:text-white transition rounded"
                    title="Zoom in"
                  >
                    <ZoomIn size={13} />
                  </button>
                  <button
                    onClick={() => setZoom(1.0)}
                    className="p-1 text-slate-400 hover:text-white transition rounded border-l border-[#1C2633] ml-1 pl-1.5"
                    title="Reset view (100%)"
                  >
                    <RotateCcw size={12} />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Status Legend */}
          <div className="flex flex-wrap items-center gap-4 text-[11px] mb-4 pb-3 border-b border-[#1C2633]/40">
            <span className="text-slate-500 font-bold uppercase tracking-wider text-[10px]">Status:</span>
            <span className="flex items-center gap-1.5 text-rose-400 font-medium">
              <span className="h-2 w-2 rounded-full bg-rose-500"></span>
              FAIL (Non-Compliant)
            </span>
            <span className="flex items-center gap-1.5 text-amber-400 font-medium">
              <span className="h-2 w-2 rounded-full bg-amber-500"></span>
              UNKNOWN (Unresolved)
            </span>
            <span className="flex items-center gap-1.5 text-emerald-400 font-medium">
              <span className="h-2 w-2 rounded-full bg-emerald-500"></span>
              PASS (Compliant)
            </span>
            <span className="flex items-center gap-1.5 text-slate-400 font-medium">
              <span className="h-2 w-2 rounded-full bg-slate-500"></span>
              UNSUPPORTED (Unmapped)
            </span>
          </div>

          {/* VIEW MODE 1: VISUAL SVG TOPOLOGY GRAPH */}
          {viewMode === 'graph' && layout && (
            <div className="flex-1 w-full overflow-x-auto overflow-y-auto rounded-2xl bg-[#070A0E] border border-[#1C2633]/80 p-2 relative">
              <div
                style={{
                  width: `${layout.svgWidth * zoom}px`,
                  height: `${layout.svgHeight * zoom}px`,
                  transition: 'width 0.2s, height 0.2s',
                }}
              >
                <svg
                  width="100%"
                  height="100%"
                  viewBox={`0 0 ${layout.svgWidth} ${layout.svgHeight}`}
                  className="select-none"
                >
                  <defs>
                    <marker
                      id="arrow"
                      viewBox="0 0 10 10"
                      refX="9"
                      refY="5"
                      markerWidth="6"
                      markerHeight="6"
                      orient="auto-start-reverse"
                    >
                      <path d="M 0 1 L 9 5 L 0 9 z" fill="#3b82f6" opacity="0.85" />
                    </marker>
                    <marker
                      id="arrow-default"
                      viewBox="0 0 10 10"
                      refX="9"
                      refY="5"
                      markerWidth="6"
                      markerHeight="6"
                      orient="auto-start-reverse"
                    >
                      <path d="M 0 1 L 9 5 L 0 9 z" fill="#475569" opacity="0.6" />
                    </marker>
                    <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
                      <feDropShadow dx="0" dy="0" stdDeviation="4" floodColor="#3b82f6" floodOpacity="0.5" />
                    </filter>
                  </defs>

                  {/* Column Headers for Architectural Tiers */}
                  {layout.tieredGroups.map((group, colIdx) => {
                    const colX = layout.paddingX + colIdx * (layout.nodeWidth + layout.colGap)
                    return (
                      <g key={group.tier.id}>
                        <text
                          x={colX}
                          y={26}
                          fill="#64748b"
                          fontSize="10"
                          fontWeight="700"
                          letterSpacing="0.08em"
                          className="uppercase font-mono"
                        >
                          {group.tier.label}
                        </text>
                        {/* Subtle Column Guideline */}
                        <line
                          x1={colX}
                          y1={36}
                          x2={colX + layout.nodeWidth}
                          y2={36}
                          stroke="#1C2633"
                          strokeWidth="1"
                        />
                      </g>
                    )
                  })}

                  {/* Dependency Edges */}
                  <g className="edges">
                    {layout.computedEdges.map((edge) => {
                      const isConnected =
                        selectedNode?.id === edge.source ||
                        selectedNode?.id === edge.target ||
                        hoveredNodeId === edge.source ||
                        hoveredNodeId === edge.target

                      return (
                        <g key={edge.id}>
                          <path
                            d={edge.pathD}
                            fill="none"
                            stroke={isConnected ? '#3b82f6' : '#2a3b50'}
                            strokeWidth={isConnected ? 2.5 : 1.5}
                            strokeDasharray={isConnected ? undefined : '4 2'}
                            opacity={isConnected ? 1 : 0.65}
                            markerEnd={isConnected ? 'url(#arrow)' : 'url(#arrow-default)'}
                            className="transition-all duration-200"
                          />
                        </g>
                      )
                    })}
                  </g>

                  {/* Resource Nodes */}
                  <g className="nodes">
                    {Array.from(layout.nodePositions.values()).map(({ x, y, node }) => {
                      const isSelected = selectedNode?.id === node.id
                      const isHovered = hoveredNodeId === node.id
                      const statusTheme = getStatusColor(node.compliance_status)

                      const displayName = node.name || node.type
                      const truncatedName =
                        displayName.length > 18 ? displayName.substring(0, 16) + '…' : displayName

                      return (
                        <g
                          key={node.id}
                          transform={`translate(${x}, ${y})`}
                          onClick={() => setSelectedNode(node)}
                          onMouseEnter={() => setHoveredNodeId(node.id)}
                          onMouseLeave={() => setHoveredNodeId(null)}
                          className="cursor-pointer"
                        >
                          <title>{`${node.address} (${node.category}) - Status: ${node.compliance_status}`}</title>

                          {/* Node Card Container */}
                          <rect
                            width={layout.nodeWidth}
                            height={layout.nodeHeight}
                            rx={12}
                            ry={12}
                            fill="#0E141D"
                            stroke={isSelected ? '#3b82f6' : isHovered ? '#60a5fa' : statusTheme.border}
                            strokeWidth={isSelected ? 2.5 : isHovered ? 2 : 1.25}
                            filter={isSelected ? 'url(#glow)' : undefined}
                            className="transition-all duration-150"
                          />

                          {/* Category Accent Indicator */}
                          <rect
                            x={1}
                            y={1}
                            width={5}
                            height={layout.nodeHeight - 2}
                            rx={2}
                            fill={statusTheme.border}
                          />

                          {/* Resource Name */}
                          <text
                            x={16}
                            y={24}
                            fill="#FFFFFF"
                            fontSize="12"
                            fontWeight="600"
                            fontFamily="sans-serif"
                          >
                            {truncatedName}
                          </text>

                          {/* Resource Type */}
                          <text
                            x={16}
                            y={42}
                            fill="#94A3B8"
                            fontSize="10"
                            fontFamily="monospace"
                          >
                            {node.type.length > 24 ? node.type.substring(0, 22) + '…' : node.type}
                          </text>

                          {/* Category Label */}
                          <text
                            x={16}
                            y={60}
                            fill="#64748B"
                            fontSize="9"
                            fontWeight="700"
                            letterSpacing="0.06em"
                            className="uppercase font-mono"
                          >
                            {node.category || 'OTHER'}
                          </text>

                          {/* Status Badge inside SVG */}
                          <g transform={`translate(${layout.nodeWidth - 68}, 12)`}>
                            <rect
                              width={58}
                              height={18}
                              rx={9}
                              fill={statusTheme.bg}
                              stroke={statusTheme.border}
                              strokeWidth={1}
                              opacity={0.9}
                            />
                            <text
                              x={29}
                              y={12.5}
                              fill={statusTheme.text}
                              fontSize="9"
                              fontWeight="800"
                              textAnchor="middle"
                              letterSpacing="0.04em"
                            >
                              {statusTheme.label}
                            </text>
                          </g>
                        </g>
                      )
                    })}
                  </g>
                </svg>
              </div>
            </div>
          )}

          {/* VIEW MODE 2: TABLE LIST VIEW */}
          {viewMode === 'list' && (
            <div className="flex-1 overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-300">
                <thead className="border-b border-[#1C2633] text-[10px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="pb-3 pr-4 font-semibold">Resource Address</th>
                    <th className="pb-3 pr-4 font-semibold">Type</th>
                    <th className="pb-3 pr-4 font-semibold">Category</th>
                    <th className="pb-3 pr-4 font-semibold">Controls</th>
                    <th className="pb-3 font-semibold text-right">Compliance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1C2633]/60">
                  {data.resources.map((node) => {
                    const statusColor = getStatusColor(node.compliance_status)
                    const isSelected = selectedNode?.id === node.id

                    return (
                      <tr
                        key={node.id}
                        onClick={() => setSelectedNode(node)}
                        className={`cursor-pointer transition hover:bg-[#111720]/40 ${
                          isSelected ? 'bg-[#111720]' : ''
                        }`}
                      >
                        <td className="py-3 pr-4 font-mono font-semibold text-white">
                          <div className="flex items-center gap-2">
                            {getCategoryIcon(node.category)}
                            <span>{node.address}</span>
                          </div>
                        </td>
                        <td className="py-3 pr-4 font-mono text-slate-400">{node.type}</td>
                        <td className="py-3 pr-4 font-mono uppercase text-slate-500">{node.category}</td>
                        <td className="py-3 pr-4 font-mono text-slate-400">
                          {node.control_count} evaluated ({node.failed_control_count} failed)
                        </td>
                        <td className="py-3 text-right">
                          <Badge variant={statusColor.badgeVariant}>{node.compliance_status}</Badge>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* Right Column: Node Details & Inspection Panel */}
        <Card className="p-5 border border-[#1C2633] bg-[#0B0F14] rounded-3xl flex flex-col justify-between overflow-y-auto min-h-[580px]">
          {selectedNode ? (
            <div className="space-y-6">
              {/* Header Info */}
              <div className="border-b border-[#1C2633]/60 pb-4">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 font-mono">
                    {getCategoryIcon(selectedNode.category)}
                    {selectedNode.category}
                  </span>
                  <Badge variant={getStatusColor(selectedNode.compliance_status).badgeVariant}>
                    {selectedNode.compliance_status}
                  </Badge>
                </div>
                <h3 className="text-lg font-bold text-white mt-2 font-mono break-all">
                  {selectedNode.address}
                </h3>
                <span className="text-xs font-mono text-primary block mt-0.5">
                  Type: {selectedNode.type}
                </span>
              </div>

              {/* Node Metadata Grid */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 rounded-xl border border-[#1C2633] bg-[#111720]/50">
                  <span className="text-[10px] uppercase text-slate-500 font-semibold block">Provider</span>
                  <span className="font-mono text-white font-medium">{selectedNode.provider || 'aws'}</span>
                </div>
                <div className="p-2.5 rounded-xl border border-[#1C2633] bg-[#111720]/50">
                  <span className="text-[10px] uppercase text-slate-500 font-semibold block">Region</span>
                  <span className="font-mono text-white font-medium">{selectedNode.region || 'ap-south-1'}</span>
                </div>
                <div className="p-2.5 rounded-xl border border-[#1C2633] bg-[#111720]/50">
                  <span className="text-[10px] uppercase text-slate-500 font-semibold block">Policy Support</span>
                  <span className={`font-semibold ${selectedNode.supported ? 'text-emerald-400' : 'text-slate-400'}`}>
                    {selectedNode.supported ? 'YES (Mapped Controls)' : 'NO (Unmapped Type)'}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl border border-[#1C2633] bg-[#111720]/50">
                  <span className="text-[10px] uppercase text-slate-500 font-semibold block">Child Module</span>
                  <span className="font-mono text-slate-300 font-medium">{selectedNode.module || 'root_module'}</span>
                </div>
              </div>

              {/* Evaluated Technical Controls */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Shield size={13} className="text-primary" />
                    Mapped OPA Controls ({selectedNode.control_count})
                  </h4>
                  {selectedNode.failed_control_count > 0 && (
                    <span className="text-[10px] font-bold text-rose-400 font-mono">
                      {selectedNode.failed_control_count} Failed
                    </span>
                  )}
                </div>

                {selectedNode.controls && selectedNode.controls.length > 0 ? (
                  <div className="space-y-2">
                    {selectedNode.controls.map((ctrl, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between p-2.5 rounded-xl border border-[#1C2633] bg-[#111720]"
                      >
                        <span className="text-xs font-mono font-semibold text-slate-200">
                          {ctrl.control_id}
                        </span>
                        <Badge variant={ctrl.status === 'PASS' ? 'success' : ctrl.status === 'FAIL' ? 'error' : 'warning'}>
                          {ctrl.status}
                        </Badge>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-3 rounded-xl border border-[#1C2633] bg-[#111720]/30 text-xs text-slate-500">
                    {selectedNode.supported
                      ? 'No specific control violations detected for this resource.'
                      : 'This resource type has no active statutory control mappings.'}
                  </div>
                )}
              </div>

              {/* Sanitized Resource Attributes */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <FileCode size={13} className="text-primary" />
                    Sanitized Plan Attributes
                  </h4>
                  <span className="text-[10px] text-slate-500 font-mono">Secrets Redacted</span>
                </div>

                <div className="rounded-xl border border-[#1C2633] bg-[#070A0E] p-3 max-h-56 overflow-y-auto">
                  <pre className="text-[11px] text-slate-300 font-mono leading-relaxed whitespace-pre-wrap break-all">
                    {selectedNode.attributes && Object.keys(selectedNode.attributes).length > 0
                      ? JSON.stringify(selectedNode.attributes, null, 2)
                      : '// No non-default plan values recorded'}
                  </pre>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-slate-500 text-sm py-12">
              <Activity size={36} className="text-slate-600 mb-3" />
              <p className="font-semibold text-slate-300">No Resource Selected</p>
              <p className="text-xs text-slate-500 mt-1">Click any node in the topology graph to inspect its details</p>
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
