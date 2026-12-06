import { request } from './api'
import type { ComplianceResult } from '../types'

export const complianceService = {

  async evaluateCompliance(projectId: string, hclCode?: string) {
    const response = await request<any>(
      '/compliance/evaluate',
      {
        method: 'POST',
        body: JSON.stringify({
          project_id: projectId,
          hcl_code: hclCode,
        }),
      },
      false,
      120000
    )
    if (response.data) {
      return response.data
    }
    return null
  },

  async getTraceabilityMatrix() {
    const response = await request<any[]>('/applicability/traceability-matrix')
    if (response.data) {
      return response.data
    }
    return []
  },

  async getComplianceScore(projectId: string): Promise<ComplianceResult | null> {
    const res = await this.evaluateCompliance(projectId)
    if (res) {
      const evals: any[] = res.evaluations || []

      const frameworkDefinitions = [
        { id: 'DPDP-ACT-2023', name: 'DPDP Act 2023' },
        { id: 'DPDP-RULES-2025', name: 'DPDP Rules 2025' },
        { id: 'CERTIN-DIR-2022', name: 'CERT-In Directions 2022' },
      ]

      const frameworks = frameworkDefinitions.map((fw) => {
        const fwEvals = evals.filter((e) => e.regulation_id === fw.id)
        const applicable = fwEvals.filter((e) => e.status !== 'NOT_APPLICABLE')
        const passed = applicable.filter((e) => e.status === 'PASS').length

        let score = 100
        let status: 'Compliant' | 'Review Required' | 'Non-Compliant' | 'Not Applicable' = 'Compliant'

        if (applicable.length > 0) {
          score = Math.round((passed / applicable.length) * 100)
          if (passed === applicable.length) {
            status = 'Compliant'
          } else if (passed === 0) {
            status = 'Non-Compliant'
          } else {
            status = 'Review Required'
          }
        } else if (evals.length === 0) {
          // If detailed evaluations are not returned, use overall score truthfully
          score = Math.round(res.compliance_score ?? 0)
          status = res.overall_status === 'PASS' ? 'Compliant' : 'Review Required'
        } else {
          status = 'Not Applicable'
        }

        return {
          name: fw.name,
          score,
          status,
        }
      })

      return {
        overallScore: Math.round(res.compliance_score ?? 0),
        passed: res.passed_count ?? 0,
        failed: res.failed_count ?? 0,
        warnings: 0,
        notEvaluated: res.not_applicable_count ?? 0,
        frameworks,
      }
    }
    return null
  },
}
