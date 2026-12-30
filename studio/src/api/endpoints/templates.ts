import { useContext } from 'react'
import { useQuery, QueryClientContext } from '@tanstack/react-query'
import { request } from '../client'
import { queryClient } from '../../state/queryClient'
import type { ResearchSchedule } from './research'

export type TemplateKind = 'board' | 'document' | 'research' | 'inspiration'
export interface WorkspaceTemplate {
  id: string
  title: string
  kind: TemplateKind
  source: string
  summary: string
  payload: {
    markdown_doc?: string
    edges?: { source_node_id: string; target_node_id: string }[]
    nodes?: { id: string; title: string; x: number; y: number; w: number; h: number }[]
    seed_urls?: string[]
    schedule?: ResearchSchedule
    extract_prompt?: string
    folder_tree?: string[]
  }
}
export function useTemplates(kind?: TemplateKind) {
  return useQuery(
    {
      queryKey: ['workspace-templates', kind],
      queryFn: ({ signal }) => request<{ items: WorkspaceTemplate[] }>('/api/v1/templates' + (kind ? '?kind=' + kind : ''), { signal }),
      retry: false,
    },
    useContext(QueryClientContext) ?? queryClient,
  )
}
export type Instance = { project_id?: string; board_id?: string; topic_id?: string; collection_id?: string; change_id?: string }
const base = '/api/v1/templates'
export const instantiate = (id: string, title: string) =>
  request<Instance>(base + '/' + encodeURIComponent(id) + '/instantiate', { method: 'POST', body: { title } })
export const capture = (body: Record<string, string>) => request<WorkspaceTemplate>(base, { method: 'POST', body })
export const removeTemplate = (id: string) => request(base + '/' + encodeURIComponent(id), { method: 'DELETE' })
export const undoInstance = (id: string) => request(base + '/' + encodeURIComponent(id) + '/undo', { method: 'POST' })
