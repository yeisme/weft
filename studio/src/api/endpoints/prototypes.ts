import { encodePathSegment, request } from '../client'

const BASE = '/api/v1'

export interface DesignTokensDTO {
  color_mode: string
  color_variant?: string
  colors: Record<string, string>
  typography: Record<string, string>
  shape: Record<string, string>
  spacing: Record<string, string>
}

export interface DesignSystemDTO {
  id: string
  slug: string
  name: string
  category: string
  summary: string
  source_kind: string
  source_ref?: Record<string, unknown>
  design_md: string
  tokens_css: string
  tokens: DesignTokensDTO
  is_default: boolean
  revision: number
  created_at: string
  updated_at: string
}

export interface PrototypeFlowEdgeDTO {
  id: string
  from_screen_id: string
  to_screen_id: string
  trigger?: string
  label?: string
}

export interface TweakFieldDTO {
  key: string
  label: string
  kind: 'range' | 'color' | 'select' | 'toggle' | 'text' | string
  css_var?: string
  default: unknown
  min?: number
  max?: number
  step?: number
  unit?: string
  options?: string[]
}

export interface CritiqueIssueDTO {
  axis: string
  severity: string
  selector?: string
  message: string
  suggestion?: string
}

export interface CritiqueReportDTO {
  mode: string
  composite: number
  scores: Record<string, number>
  issues: CritiqueIssueDTO[]
  summary?: string
  evaluated_at: string
}

export interface PrototypeScreenDTO {
  id: string
  prototype_id: string
  parent_screen_id?: string
  variant_kind?: string
  title: string
  slug: string
  device_type: string
  position: number
  x: number
  y: number
  w: number
  h: number
  html_blob_sha256?: string
  html?: string
  tweaks_schema: TweakFieldDTO[]
  states: string[]
  critique?: CritiqueReportDTO
  revision: number
  created_at: string
  updated_at: string
}

export interface PrototypeDTO {
  id: string
  slug: string
  title: string
  summary: string
  artifact_kind: string
  device_type: string
  design_system_id?: string
  project_id?: string
  topic_id?: string
  canvas_board_id?: string
  entry_screen_id?: string
  linked_asset_ids: string[]
  linked_pattern_ids: string[]
  flow: PrototypeFlowEdgeDTO[]
  tweaks_state: Record<string, unknown>
  agent_id: string
  tags: string[]
  active_revision: number
  screens?: PrototypeScreenDTO[]
  created_at: string
  updated_at: string
}

export interface PrototypeRevisionDTO {
  id: string
  prototype_id: string
  screen_id: string
  revision_no: number
  html_blob_sha256: string
  html?: string
  prompt?: string
  agent_slug?: string
  diff_summary?: string
  created_at: string
}

export interface PrototypeAnnotationDTO {
  id: string
  prototype_id: string
  screen_id: string
  selector: string
  element_label: string
  x_pct: number
  y_pct: number
  author: string
  body: string
  status: 'open' | 'queued' | 'resolved' | string
  resolved_revision_id?: string
  created_at: string
  updated_at: string
}

export interface PrototypePreviewCapResponse {
  url: string
  bridge_nonce: string
  expires_at: string
  stripped_external_scripts: number
  compat_css_active: boolean
}

export interface PrototypeHandoffResponse {
  prototype_id: string
  title: string
  output_dir?: string
  files: Record<string, string>
}

export interface ScreenRuntimeErrorDTO {
  kind: string
  message: string
  line?: number
  col?: number
}

export interface ScreenElementRefDTO {
  selector: string
  label?: string
  detail?: string
}

export interface ScreenContrastSampleDTO {
  selector: string
  text?: string
  foreground: string
  background: string
  ratio: number
  passes_aa: boolean
}

export interface ScreenObservationDTO {
  device?: string
  preview_state?: string
  viewport_width: number
  viewport_height: number
  scroll_width: number
  scroll_height: number
  horizontal_overflow: boolean
  overflow_selectors?: string[]
  runtime_errors?: ScreenRuntimeErrorDTO[]
  broken_images?: ScreenElementRefDTO[]
  unlabeled_controls?: ScreenElementRefDTO[]
  contrast_samples?: ScreenContrastSampleDTO[]
  nav_targets?: string[]
  headings?: string[]
  interactive_count: number
  visible_text_sample?: string
  observed_at?: string
}

export interface ScreenStaticSummaryDTO {
  html_bytes: number
  has_viewport_meta: boolean
  uses_design_tokens: boolean
  external_script_count: number
  external_style_count: number
  image_count: number
  missing_alt_count: number
  unlabeled_button_count: number
  headings?: string[]
  nav_targets?: string[]
  tweaks_count: number
}

export interface ScreenObservationReportDTO {
  prototype_id: string
  screen_id: string
  screen_title: string
  screen_slug: string
  revision: number
  live_observation?: ScreenObservationDTO
  live_observation_revision?: number
  live_observation_stale?: boolean
  static_summary: ScreenStaticSummaryDTO
  critique: CritiqueReportDTO
  queued_annotations?: PrototypeAnnotationDTO[]
}

export interface ScreenAutoFixResponse {
  screen: PrototypeScreenDTO
  revision: PrototypeRevisionDTO
  before_score: number
  after_score: number
  before_critique: CritiqueReportDTO
  after_critique: CritiqueReportDTO
  applied_fixes: string[]
  remaining_issues: CritiqueIssueDTO[]
  resolved_annotations?: number
}

export interface ScreenDiffLineDTO {
  kind: 'context' | 'add' | 'del' | string
  old_line?: number
  new_line?: number
  text: string
}

export interface ScreenRevisionDiffResponse {
  prototype_id: string
  screen_id: string
  from_revision_no: number
  to_revision_no: number
  added_lines: number
  removed_lines: number
  truncated?: boolean
  summary: string
  lines: ScreenDiffLineDTO[]
}

export const prototypeQueryKeys = {
  designSystems: ['design-systems'] as const,
  prototypes: (kind = '') => ['prototypes', kind] as const,
  prototype: (id: string) => ['prototype', id] as const,
  revisions: (pid: string, sid: string) => ['prototype-revisions', pid, sid] as const,
  annotations: (pid: string, sid = '') => ['prototype-annotations', pid, sid] as const,
  observation: (pid: string, sid: string) => ['prototype-observation', pid, sid] as const,
}

export async function listDesignSystems(signal?: AbortSignal): Promise<{ items: DesignSystemDTO[]; total: number }> {
  return request(`${BASE}/design-systems`, { signal })
}

export async function extractDesignSystem(body: {
  name?: string
  asset_ids?: string[]
  query?: string
  design_md?: string
  locale?: string
}): Promise<DesignSystemDTO> {
  return request(`${BASE}/design-systems:extract`, { method: 'POST', body })
}

export async function updateDesignSystem(
  id: string,
  body: Partial<Pick<DesignSystemDTO, 'name' | 'summary' | 'design_md' | 'tokens_css' | 'is_default'>>,
): Promise<DesignSystemDTO> {
  return request(`${BASE}/design-systems/${encodePathSegment(id)}`, { method: 'PATCH', body })
}

export async function deleteDesignSystem(id: string): Promise<{ deleted: boolean }> {
  return request(`${BASE}/design-systems/${encodePathSegment(id)}`, { method: 'DELETE' })
}

export async function listPrototypes(
  params?: { artifact_kind?: string; q?: string; tag?: string },
  signal?: AbortSignal,
): Promise<{ items: PrototypeDTO[]; total: number }> {
  const sp = new URLSearchParams()
  if (params?.artifact_kind) sp.set('artifact_kind', params.artifact_kind)
  if (params?.q) sp.set('q', params.q)
  if (params?.tag) sp.set('tag', params.tag)
  const qs = sp.toString()
  return request(`${BASE}/prototypes${qs ? `?${qs}` : ''}`, { signal })
}

export async function getPrototype(id: string, signal?: AbortSignal): Promise<PrototypeDTO> {
  return request(`${BASE}/prototypes/${encodePathSegment(id)}`, { signal })
}

export async function createPrototype(body: {
  title: string
  summary?: string
  artifact_kind?: string
  device_type?: string
  design_system_id?: string
  prompt?: string
  tags?: string[]
  locale?: string
}): Promise<PrototypeDTO> {
  return request(`${BASE}/prototypes`, { method: 'POST', body })
}

export async function updatePrototype(
  id: string,
  body: Record<string, unknown>,
): Promise<PrototypeDTO> {
  return request(`${BASE}/prototypes/${encodePathSegment(id)}`, { method: 'PATCH', body })
}

export async function deletePrototype(id: string): Promise<{ deleted: boolean }> {
  return request(`${BASE}/prototypes/${encodePathSegment(id)}`, { method: 'DELETE' })
}

export async function generatePrototypeScreens(
  id: string,
  body: { prompt: string; screen_count?: number; locale?: string },
): Promise<{ prototype: PrototypeDTO; mode: string }> {
  return request(`${BASE}/prototypes/${encodePathSegment(id)}:generate`, { method: 'POST', body })
}

export async function exportPrototypeHandoff(id: string): Promise<PrototypeHandoffResponse> {
  return request(`${BASE}/prototypes/${encodePathSegment(id)}:handoff`, { method: 'POST', body: {} })
}

export async function syncPrototypeToCanvas(id: string): Promise<{ board_id: string; created_nodes: number }> {
  return request(`${BASE}/prototypes/${encodePathSegment(id)}:sync-canvas`, { method: 'POST', body: {} })
}

export async function createPrototypeScreen(
  protoId: string,
  body: { title: string; device_type?: string; html?: string; prompt?: string },
): Promise<PrototypeScreenDTO> {
  return request(`${BASE}/prototypes/${encodePathSegment(protoId)}/screens`, { method: 'POST', body })
}

export async function updatePrototypeScreen(
  protoId: string,
  screenId: string,
  body: { title?: string; device_type?: string; html?: string; prompt?: string },
): Promise<PrototypeScreenDTO> {
  return request(
    `${BASE}/prototypes/${encodePathSegment(protoId)}/screens/${encodePathSegment(screenId)}`,
    { method: 'PATCH', body },
  )
}

export async function deletePrototypeScreen(protoId: string, screenId: string): Promise<{ deleted: boolean }> {
  return request(`${BASE}/prototypes/${encodePathSegment(protoId)}/screens/${encodePathSegment(screenId)}`, { method: 'DELETE' })
}

export async function issueScreenPreviewCap(
  protoId: string,
  screenId: string,
): Promise<PrototypePreviewCapResponse> {
  return request(
    `${BASE}/prototypes/${encodePathSegment(protoId)}/screens/${encodePathSegment(screenId)}:preview-cap`,
    { method: 'POST', body: {} },
  )
}

export async function editPrototypeScreen(
  protoId: string,
  screenId: string,
  body: {
    prompt?: string
    html?: string
    edits?: { old_text: string; new_text: string; replace_all?: boolean }[]
    apply_queued_pins?: boolean
    locale?: string
  },
): Promise<{ screen: PrototypeScreenDTO; resolved_annotations: number; mode: string }> {
  return request(
    `${BASE}/prototypes/${encodePathSegment(protoId)}/screens/${encodePathSegment(screenId)}:edit`,
    { method: 'POST', body },
  )
}

export async function getScreenObservation(
  protoId: string,
  screenId: string,
  signal?: AbortSignal,
): Promise<ScreenObservationReportDTO> {
  return request(
    `${BASE}/prototypes/${encodePathSegment(protoId)}/screens/${encodePathSegment(screenId)}/observation`,
    { signal },
  )
}

export async function reportScreenObservation(
  protoId: string,
  screenId: string,
  observation: ScreenObservationDTO,
): Promise<ScreenObservationReportDTO> {
  return request(
    `${BASE}/prototypes/${encodePathSegment(protoId)}/screens/${encodePathSegment(screenId)}:observe`,
    { method: 'POST', body: observation },
  )
}

export async function autoFixPrototypeScreen(
  protoId: string,
  screenId: string,
  body?: { resolve_queued_pins?: boolean },
): Promise<ScreenAutoFixResponse> {
  return request(
    `${BASE}/prototypes/${encodePathSegment(protoId)}/screens/${encodePathSegment(screenId)}:autofix`,
    { method: 'POST', body: body ?? {} },
  )
}

export async function restorePrototypeRevision(
  protoId: string,
  screenId: string,
  body: { revision_id?: string; revision_no?: number },
): Promise<{ screen: PrototypeScreenDTO; revision: PrototypeRevisionDTO }> {
  return request(
    `${BASE}/prototypes/${encodePathSegment(protoId)}/screens/${encodePathSegment(screenId)}:restore`,
    { method: 'POST', body },
  )
}

export async function generateScreenVariants(
  protoId: string,
  screenId: string,
  body: { prompt?: string; count?: number; creative_range?: string; aspects?: string[] },
): Promise<{ items: PrototypeScreenDTO[]; total: number }> {
  return request(
    `${BASE}/prototypes/${encodePathSegment(protoId)}/screens/${encodePathSegment(screenId)}:variants`,
    { method: 'POST', body },
  )
}

export async function promoteScreenVariant(
  protoId: string,
  variantScreenId: string,
): Promise<PrototypeScreenDTO> {
  return request(
    `${BASE}/prototypes/${encodePathSegment(protoId)}/screens/${encodePathSegment(variantScreenId)}:promote`,
    { method: 'POST', body: {} },
  )
}

export async function critiquePrototypeScreen(
  protoId: string,
  screenId: string,
): Promise<CritiqueReportDTO> {
  return request(
    `${BASE}/prototypes/${encodePathSegment(protoId)}/screens/${encodePathSegment(screenId)}:critique`,
    { method: 'POST', body: {} },
  )
}

export async function listScreenRevisions(
  protoId: string,
  screenId: string,
  signal?: AbortSignal,
): Promise<{ items: PrototypeRevisionDTO[]; total: number }> {
  return request(
    `${BASE}/prototypes/${encodePathSegment(protoId)}/screens/${encodePathSegment(screenId)}/revisions`,
    { signal },
  )
}

export async function getScreenRevisionDiff(
  protoId: string,
  screenId: string,
  fromRevNo?: number,
  toRevNo?: number,
  signal?: AbortSignal,
): Promise<ScreenRevisionDiffResponse> {
  const sp = new URLSearchParams()
  if (fromRevNo && fromRevNo > 0) sp.set('from', String(fromRevNo))
  if (toRevNo && toRevNo > 0) sp.set('to', String(toRevNo))
  const qs = sp.toString()
  return request(
    `${BASE}/prototypes/${encodePathSegment(protoId)}/screens/${encodePathSegment(screenId)}/diff${qs ? `?${qs}` : ''}`,
    { signal },
  )
}

export async function synthesizePrototypeFromProject(
  projectId: string,
  body?: {
    title?: string
    device_type?: string
    artifact_kind?: string
    design_system_id?: string
    locale?: string
  },
): Promise<PrototypeDTO> {
  return request(`${BASE}/projects/${encodePathSegment(projectId)}:to-prototype`, {
    method: 'POST',
    body: body ?? {},
  })
}

export async function listPrototypeAnnotations(
  protoId: string,
  screenId?: string,
  signal?: AbortSignal,
): Promise<{ items: PrototypeAnnotationDTO[]; total: number }> {
  const qs = screenId ? `?screen_id=${encodeURIComponent(screenId)}` : ''
  return request(`${BASE}/prototypes/${encodePathSegment(protoId)}/annotations${qs}`, { signal })
}

export async function createPrototypeAnnotation(
  protoId: string,
  body: {
    screen_id: string
    selector: string
    element_label?: string
    x_pct: number
    y_pct: number
    body: string
    status?: string
  },
): Promise<PrototypeAnnotationDTO> {
  return request(`${BASE}/prototypes/${encodePathSegment(protoId)}/annotations`, { method: 'POST', body })
}

export async function deletePrototypeAnnotation(
  protoId: string,
  annotationId: string,
): Promise<{ deleted: boolean }> {
  return request(
    `${BASE}/prototypes/${encodePathSegment(protoId)}/annotations/${encodePathSegment(annotationId)}`,
    { method: 'DELETE' },
  )
}
