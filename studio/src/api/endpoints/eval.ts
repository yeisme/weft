import { request } from '../client'
export interface Review {
  id: string
  unit_id: string
  title: string
  action: string
  created_at: string
  status: string
  tier: 'L0' | 'L1' | 'L2'
  snapshot_id?: string
  can_rollback?: boolean
  preview: { before_text?: string; after_text?: string }
  blast_radius: { scope: string }
  judge: { fast_passed: boolean; fast_attempts: number; reason?: string; slow_status: string; slow_score?: number; notes?: string[] }
}
const base = '/api/v1/eval/'
export const summary = () => request<{ latest: string; pending: number; total: number; applied: number }>(base + 'summary')
export const reviews = () => request<{ items: Review[] }>(base + 'runs')
export const inspect = (target_id: string) => request<Review>(base + 'runs', { method: 'POST', body: { action: 'inspect', target_id } })
export const decide = (c: Review, action: string, preference = '', kind = 'avoid', scope = 'global') =>
  request<Review>(base + (action === 'rollback' ? 'snapshots/' + c.snapshot_id + '/rollback' : 'approvals/' + c.id + '/decide'), {
    method: 'POST',
    body: { action, preference, kind, scope },
  })
export const openReviews = (id = '') => window.dispatchEvent(new CustomEvent('weft:reviews', { detail: id }))
