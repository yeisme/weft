import { useI18nStore } from '../../i18n'
import { encodePathSegment, request } from '../client'
import type { CreatorProjectDTO } from '../types.gen'

const BASE = '/api/v1'

export type CanvasNodeKind = 'task' | 'asset' | 'note' | 'topic' | 'digest' | 'frame' | 'prototype'
export type CanvasEdgeStyle = 'solid' | 'dashed' | 'flow'

export interface CanvasNodeDTO {
  id: string
  board_id: string
  kind: CanvasNodeKind
  ref_id?: string
  title: string
  body_md?: string
  x: number
  y: number
  w: number
  h: number
  color?: string
  collapsed?: boolean
  z_index: number
  meta?: Record<string, unknown>
  created_at: string
  updated_at: string
}

export interface CanvasEdgeDTO {
  id: string
  board_id: string
  source_node_id: string
  target_node_id: string
  label?: string
  style: CanvasEdgeStyle
  color?: string
  created_at: string
}

export interface CanvasBoardSummaryDTO {
  board_id: string
  node_count: number
  edge_count: number
  updated_at: string
}

export interface CanvasBoardResponse {
  board_id: string
  nodes: CanvasNodeDTO[]
  edges: CanvasEdgeDTO[]
}

export interface CreateCanvasNodeRequest {
  board_id?: string
  kind: CanvasNodeKind
  ref_id?: string
  title?: string
  body_md?: string
  x: number
  y: number
  w?: number
  h?: number
  color?: string
  collapsed?: boolean
  z_index?: number
  meta?: Record<string, unknown>
}

export interface UpdateCanvasNodeRequest {
  title?: string
  body_md?: string
  x?: number
  y?: number
  w?: number
  h?: number
  color?: string
  collapsed?: boolean
  z_index?: number
  meta?: Record<string, unknown>
}

export interface BatchLayoutItem {
  id: string
  x?: number
  y?: number
  w?: number
  h?: number
  z_index?: number
  collapsed?: boolean
}

export interface BatchLayoutRequest {
  board_id?: string
  items: BatchLayoutItem[]
}

export interface BatchLayoutResponse {
  updated: number
  nodes: CanvasNodeDTO[]
}

export interface CreateCanvasEdgeRequest {
  board_id?: string
  source_node_id: string
  target_node_id: string
  label?: string
  style?: CanvasEdgeStyle
  color?: string
}

export interface AutoLayoutCanvasResponse {
  board_id: string
  nodes: CanvasNodeDTO[]
  edges: CanvasEdgeDTO[]
  updated: number
}

export interface ExportCanvasMarkdownResponse {
  board_id: string
  title: string
  markdown: string
  node_count: number
}

export interface ExportCanvasToProjectRequest {
  title?: string
}

export interface ExportCanvasToProjectResponse {
  project: CreatorProjectDTO
  linked_asset_count: number
  markdown: string
}

export interface HydrateTopicCanvasRequest {
  topic_id: string
  locale?: string
}

export interface HydrateTopicCanvasResponse {
  board_id: string
  nodes: CanvasNodeDTO[]
  edges: CanvasEdgeDTO[]
  created_count: number
}

export const canvasQueryKeys = {
  boards: ['canvasBoards'] as const,
  board: (boardId = 'default') => ['canvasBoard', boardId] as const,
}

export async function listCanvasBoards(
  signal?: AbortSignal,
): Promise<{ boards: CanvasBoardSummaryDTO[] }> {
  const res = await request<{ boards?: CanvasBoardSummaryDTO[]; items?: CanvasBoardSummaryDTO[] }>(
    `${BASE}/canvas/boards`,
    { signal },
  )
  return { boards: res.boards ?? res.items ?? [] }
}

export async function getCanvasBoard(
  boardId = 'default',
  signal?: AbortSignal,
): Promise<CanvasBoardResponse> {
  const res = await request<Partial<CanvasBoardResponse>>(
    `${BASE}/canvas/boards/${encodePathSegment(boardId)}`,
    { signal },
  )
  return {
    board_id: res.board_id || boardId,
    nodes: Array.isArray(res.nodes) ? res.nodes : [],
    edges: Array.isArray(res.edges) ? res.edges : [],
  }
}

export function createCanvasNode(body: CreateCanvasNodeRequest): Promise<CanvasNodeDTO> {
  return request<CanvasNodeDTO>(`${BASE}/canvas/nodes`, {
    method: 'POST',
    body: { board_id: 'default', ...body },
  })
}

export function updateCanvasNode(id: string, body: UpdateCanvasNodeRequest): Promise<CanvasNodeDTO> {
  return request<CanvasNodeDTO>(`${BASE}/canvas/nodes/${encodePathSegment(id)}`, {
    method: 'PATCH',
    body,
  })
}

export function deleteCanvasNode(id: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`${BASE}/canvas/nodes/${encodePathSegment(id)}`, {
    method: 'DELETE',
  })
}

export function batchLayoutCanvasNodes(body: BatchLayoutRequest): Promise<BatchLayoutResponse> {
  return request<BatchLayoutResponse>(`${BASE}/canvas/nodes:batch-layout`, {
    method: 'POST',
    body: { board_id: 'default', ...body },
  })
}

export function createCanvasEdge(body: CreateCanvasEdgeRequest): Promise<CanvasEdgeDTO> {
  return request<CanvasEdgeDTO>(`${BASE}/canvas/edges`, {
    method: 'POST',
    body: { board_id: 'default', style: 'solid', ...body },
  })
}

export function deleteCanvasEdge(id: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`${BASE}/canvas/edges/${encodePathSegment(id)}`, {
    method: 'DELETE',
  })
}

export async function autoLayoutCanvasBoard(
  boardId = 'default',
): Promise<AutoLayoutCanvasResponse> {
  const res = await request<Partial<AutoLayoutCanvasResponse>>(
    `${BASE}/canvas/boards/${encodePathSegment(boardId)}:auto-layout`,
    {
      method: 'POST',
      body: {},
    },
  )
  return {
    board_id: res.board_id || boardId,
    nodes: Array.isArray(res.nodes) ? res.nodes : [],
    edges: Array.isArray(res.edges) ? res.edges : [],
    updated: typeof res.updated === 'number' ? res.updated : Array.isArray(res.nodes) ? res.nodes.length : 0,
  }
}

export function exportCanvasMarkdown(
  boardId = 'default',
): Promise<ExportCanvasMarkdownResponse> {
  return request<ExportCanvasMarkdownResponse>(
    `${BASE}/canvas/boards/${encodePathSegment(boardId)}:export-markdown`,
    {
      method: 'POST',
      body: {},
    },
  )
}

export function exportCanvasToProject(
  boardId = 'default',
  body: ExportCanvasToProjectRequest = {},
): Promise<ExportCanvasToProjectResponse> {
  return request<ExportCanvasToProjectResponse>(
    `${BASE}/canvas/boards/${encodePathSegment(boardId)}:export-project`,
    {
      method: 'POST',
      body,
    },
  )
}

export async function hydrateTopicCanvasBoard(
  boardId: string,
  body: HydrateTopicCanvasRequest,
): Promise<HydrateTopicCanvasResponse> {
  const locale = body.locale ?? useI18nStore.getState().locale
  const res = await request<Partial<HydrateTopicCanvasResponse>>(
    `${BASE}/canvas/boards/${encodePathSegment(boardId)}:hydrate-topic`,
    {
      method: 'POST',
      body: { ...body, locale },
      headers: { 'Accept-Language': locale },
    },
  )
  return {
    board_id: res.board_id || boardId,
    nodes: Array.isArray(res.nodes) ? res.nodes : [],
    edges: Array.isArray(res.edges) ? res.edges : [],
    created_count:
      typeof res.created_count === 'number'
        ? res.created_count
        : Array.isArray(res.nodes)
          ? res.nodes.length
          : 0,
  }
}
