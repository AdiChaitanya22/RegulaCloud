import { request } from './api'
import type { AuditLog } from '../types'

export interface AuditVerifyResult {
  valid: boolean
  entries_checked: number
  first_broken_entry_id: number | null
  error: string | null
}

export const auditService = {
  async getAuditLogs(): Promise<AuditLog[]> {
    const response = await request<AuditLog[]>('/audit/logs')
    return response.data || []
  },

  async verifyAuditChain(): Promise<AuditVerifyResult | null> {
    const response = await request<AuditVerifyResult>('/audit/verify')
    return response.data || null
  },
}
