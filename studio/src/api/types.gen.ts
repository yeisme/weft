// Weft M8 Creator Workbench Wire Types (1:1 with m8_wire_and_cut_contract.md)

export type ErrorCode =
  | 'INVALID_ARGUMENT'
  | 'NOT_FOUND'
  | 'REVISION_CONFLICT'
  | 'PRECONDITION_REQUIRED'
  | 'HISTORY_CONFIRMATION_REQUIRED'
  | 'FORBIDDEN_ORIGIN'
  | 'UNAUTHORIZED'
  | 'READONLY_MODE'
  | 'PAYLOAD_TOO_LARGE'
  | 'INTERNAL'

export interface ErrorDetail {
  code: ErrorCode | string
  message: string
  details?: Record<string, unknown>
  retryable?: boolean
}

export interface ErrorEnvelope {
  error: ErrorDetail
}

export interface StudioResponseMeta {
  api: number
  request_id?: string
}

export interface StudioResponseEnvelope<T> {
  data: T
  meta: StudioResponseMeta
}

export interface StudioErrorEnvelope {
  error: ErrorDetail
  meta: StudioResponseMeta
}

// §3.1 Auth & System
export interface AuthStatusResponse {
  auth_required: boolean
  authenticated: boolean
  readonly_mode: boolean
}

export interface AuthSessionRequest {
  token: string
}

export interface HealthResponse {
  ok: boolean
  version: string
  api: number
  role?: string
  mode?: string
  indexed_assets?: number
  index_gen?: number
}

export interface VaultGCResponse {
  dry_run?: boolean
  retention?: string
  swept_count?: number
  swept_blobs?: string[]
}

// §3.2 Universal Assets & SOOTY Search
export type AssetStage = 'spark' | 'curated' | 'building' | 'realized' | 'monetized'
export type SourceType = 'local' | 'web' | 'ai_chat' | 'cli' | 'mcp' | 'skill'
export type MediaKind = 'image' | 'video' | 'audio' | 'document' | 'interactive'
export type MediaVariant = 'original' | 'preview1024' | 'thumb256'
export type QAStatus = 'pending' | 'approved' | 'rejected'
export type AssetRights = 'internal' | 'public-eval' | 'licensed' | 'user-private'
export type AssetSensitivity = 'normal' | 'personal' | 'restricted'
export type AssetSortMode = 'newest' | 'updated' | 'rating' | 'title' | 'recent' | 'size' | 'format'

export interface AssetTagDTO {
  ns: string
  value: string
}

export interface SheetFactDTO {
  name: string
  rows: number
  cols: number
}

export interface FontAxisDTO {
  tag: string
  min: number
  default: number
  max: number
}

/** What a file says about itself (domain.BlobFacts). A missing field means the file does not carry it. */
export interface BlobFactsDTO {
  camera?: string
  lens?: string
  shutter?: string
  aperture?: number
  iso?: number
  focal_mm?: number
  taken_at?: string
  layers?: string[]
  frames?: number
  fps?: number
  video_codec?: string
  audio_codec?: string
  title?: string
  author?: string
  pages?: number
  slides?: number
  words?: number
  sheets?: SheetFactDTO[]
  grid?: string[][]
  font_family?: string
  font_style?: string
  faces?: number
  glyphs?: number
  axes?: FontAxisDTO[]
  triangles?: number
  vertices?: number
  materials?: number
  animations?: number
  entries?: number
  /** Other views kept next to the cover, by their content variant: strip, turntable, sheet. */
  views?: string[]
}

export interface BlobDTO {
  sha256: string
  size: number
  mime: string
  media_kind: MediaKind
  width?: number
  height?: number
  duration_ms?: number
  has_alpha?: boolean
  palette?: string[]
  analysis_version?: number
  created_at: string
  /** ID from the format list (`src/formats/registry.ts`). Missing until an older file has been looked at again. */
  format?: string
  family?: string
  /** `pending` is being drawn, `client` waits for an open window, `none` has no picture (see `preview_note`). */
  preview?: 'pending' | 'ready' | 'client' | 'none'
  preview_width?: number
  preview_height?: number
  preview_note?: string
  has_text?: boolean
  facts?: BlobFactsDTO
}

export interface AssetDTO {
  id: string
  blob_sha256: string
  title: string
  note?: string
  summary?: string
  excerpt?: string
  language?: string
  stage: AssetStage
  rating: number
  source_type: SourceType
  source_url?: string
  source_label?: string
  rights: AssetRights
  sensitivity: AssetSensitivity
  qa_status: QAStatus
  tags?: AssetTagDTO[]
  collection_ids?: string[]
  project_ids?: string[]
  blob?: BlobDTO
  /** The file name it arrived with, extension included. */
  original_name?: string
  content_url?: string
  thumb_url?: string
  preview_url?: string
  /** Largest version a browser can show or play. Missing when there is none. */
  display_url?: string
  revision: number
  etag?: string
  created_at: string
  updated_at: string
  last_used_at?: string
}

export interface ParsedQueryToken {
  raw: string
  field: string
  value: string
  negated: boolean
}

export interface ListAssetsResponse {
  items: AssetDTO[]
  total: number
  next_cursor?: string
  query_ms?: number
  parsed_tokens?: ParsedQueryToken[]
}

export interface IngestAssetResponse {
  asset: AssetDTO
  deduplicated?: boolean
  dedupe_hit?: boolean
}

export interface BatchAssetsRequest {
  asset_ids: string[]
  stage?: AssetStage
  rating?: number
  qa_status?: QAStatus
  add_tags?: string[]
  remove_tags?: string[]
  add_collection_id?: string
  remove_collection_id?: string
  delete?: boolean
}

export interface BatchAssetsResponse {
  updated: number
  deleted: number
  change_id?: string
}

export interface UpdateAssetRequest {
  title?: string
  note?: string
  summary?: string
  stage?: AssetStage
  rating?: number
  source_url?: string
  language?: string
  qa_status?: QAStatus
  rights?: AssetRights
  sensitivity?: AssetSensitivity
  tags?: string[]
  touch_used?: boolean
}

export interface AutoTagRequest {
  apply?: boolean
  use_llm?: boolean
  provider_id?: string
}

export interface AutoTagResponse {
  asset_id: string
  suggested_tags: string[]
  suggested_summary?: string
  mode: 'local' | 'live_llm'
  applied: boolean
  asset?: AssetDTO
}

export interface SummarizeRequest {
  apply?: boolean
  provider_id?: string
}

export interface SummarizeResponse {
  asset_id: string
  summary: string
  mode: 'local' | 'live_llm'
  applied: boolean
  asset?: AssetDTO
}

export interface MediaCapResponse {
  url: string
  expires_at?: string
}

export interface VaultFacetsResponse {
  total: number
  untagged_count: number
  unfiled_count?: number
  by_stage: Record<string, number>
  by_media_kind: Record<string, number>
  by_source_type: Record<string, number>
  by_aspect: Record<string, number>
  by_qa: Record<string, number>
  tags: Array<{ value: string; count: number }>
  top_colors: string[]
  smart_folder_counts: Record<string, number>
  /** What lies in the trash on its own. */
  trash_count?: number
}

export interface StarterSeedResponse {
  seeded: boolean
  asset_count: number
  project_count: number
}

// §3.3 Three-Source AI Capture
export interface CaptureSnippetRequest {
  title: string
  content: string
  language?: string
  mime?: 'text/markdown' | 'text/plain' | 'application/json' | 'text/html'
  note?: string
  tags?: string[]
  stage?: AssetStage
  collection_id?: string
  auto_tag?: boolean
}

export interface CaptureSnippetResponse {
  asset: AssetDTO
  deduplicated: boolean
  auto_tags?: string[]
}

export interface CaptureUrlRequest {
  url: string
  title?: string
  note?: string
  html_snapshot?: string
  excerpt?: string
  tags?: string[]
  stage?: AssetStage
  collection_id?: string
  auto_tag?: boolean
}

export interface CaptureUrlResponse {
  asset: AssetDTO
  deduplicated: boolean
  fetched: boolean
  fetch_note?: string
  auto_tags?: string[]
}

export type ThoughtKind = 'prompt' | 'thought' | 'transcript' | 'skill_output'
export type ThoughtSourceType = 'ai_chat' | 'cli' | 'mcp' | 'skill'

export interface CaptureThoughtRequest {
  title?: string
  content: string
  kind?: ThoughtKind
  source_type?: ThoughtSourceType
  model?: string
  tool_name?: string
  tags?: string[]
  stage?: AssetStage
  collection_id?: string
  auto_tag?: boolean
  auto_summarize?: boolean
}

export interface CaptureThoughtResponse {
  asset: AssetDTO
  deduplicated: boolean
  auto_tags?: string[]
  summary?: string
}

// §3.4 Collections & Smart Folders
export type CollectionKind = 'folder' | 'smart' | 'board'

export interface CollectionItemDTO {
  asset_id: string
  position: number
}

export interface CollectionDTO {
  id: string
  kind: CollectionKind
  name: string
  parent_id?: string
  query_expr?: string
  icon?: string
  color?: string
  note?: string
  /** Its place among its siblings. */
  position?: number
  pinned?: boolean
  pin_position?: number
  /** Assets in use that lie directly in it. */
  item_count: number
  /** The same for it and everything below it, each asset once. */
  deep_count?: number
  preview_asset_ids?: string[]
  items?: CollectionItemDTO[]
  revision: number
  etag?: string
  created_at: string
  updated_at: string
}

export interface ListCollectionsResponse {
  items: CollectionDTO[]
}

export interface CreateCollectionRequest {
  name: string
  kind: 'folder' | 'smart'
  parent_id?: string
  query_expr?: string
  icon?: string
  color?: string
}

export interface UpdateCollectionRequest {
  name?: string
  parent_id?: string
  query_expr?: string
  icon?: string
  color?: string
  note?: string
}

// §3.5 Tags & Tag Groups
export interface TagGroupDTO {
  id: string
  name: string
  color: string
  position?: number
  created_at?: string
}

export interface TagItemDTO {
  key: string
  ns: string
  value: string
  count: number
  group_id?: string
  color?: string
  pinned?: boolean
}

export interface TagMetaDTO {
  tag_key: string
  group_id?: string
  color?: string
  pinned?: boolean
  updated_at?: string
}

export interface TagsListResponse {
  items: TagItemDTO[]
  groups: TagGroupDTO[]
  untagged_count: number
}

// §3.6 Creator Build & Monetize Projects / Packs
export type ProjectStage = 'idea' | 'building' | 'realized' | 'monetized'
export type ProjectAssetRole = 'inspiration' | 'prototype' | 'deliverable' | 'pack_item'
export type LicenseTier = 'private' | 'free' | 'paid' | 'commercial'

export interface ProjectAssetLinkDTO {
  asset_id: string
  role: ProjectAssetRole
  position: number
  asset?: AssetDTO
}

export interface CreatorProjectDTO {
  id: string
  slug: string
  title: string
  summary: string
  stage: ProjectStage
  markdown_doc: string
  cover_asset_id?: string
  cover_url?: string
  license_tier: LicenseTier
  price_cents: number
  currency: string
  sales_count: number
  revenue_cents: number
  export_count: number
  showcase_url?: string
  hide_branding?: boolean
  custom_footer?: string
  tags?: string[]
  assets?: ProjectAssetLinkDTO[]
  asset_counts?: Record<string, number>
  revision: number
  created_at: string
  updated_at: string
}

export interface ListProjectsResponse {
  items: CreatorProjectDTO[]
}

export interface CreateProjectRequest {
  title: string
  summary?: string
  stage?: ProjectStage
  markdown_doc?: string
  cover_asset_id?: string
  license_tier?: LicenseTier
  price_cents?: number
  currency?: string
  tags?: string[]
  asset_ids?: string[]
}

export interface UpdateProjectRequest {
  title?: string
  summary?: string
  stage?: ProjectStage
  markdown_doc?: string
  cover_asset_id?: string
  license_tier?: LicenseTier
  price_cents?: number
  currency?: string
  sales_count?: number
  revenue_cents?: number
  showcase_url?: string
  hide_branding?: boolean
  custom_footer?: string
  tags?: string[]
  /** Goes to the end of the document as it is on the server. Not together with `markdown_doc`. */
  append_markdown?: string
}

export interface PackAuditItemDTO {
  asset_id: string
  title: string
  role: string
  media_kind: string
  size_bytes: number
  excluded: boolean
  reason?: string
}

export interface PackAuditResponse {
  project_id: string
  eligible_count: number
  skipped_private_count: number
  total_bytes: number
  has_cover: boolean
  has_summary: boolean
  has_checkout_url: boolean
  ready_to_ship: boolean
  warnings: string[]
  items: PackAuditItemDTO[]
}

export interface ImportPackResponse {
  schema?: string
  dry_run?: boolean
  imported?: number
  deduplicated?: number
  blobs_verified?: number
  blobs_imported?: number
  blobs_deduplicated?: number
  collections_imported?: number
  projects_imported?: number
  rewritten_refs?: number
  asset_id_map?: Record<string, string>
  issues?: string[]
}

// §3.7 Approve-Before-Apply & Undo Change Log
export interface ChangeLogItemDTO {
  id: string
  actor: string
  summary: string
  affected_count: number
  undone: boolean
  created_at: string
}

export interface ListChangesResponse {
  items: ChangeLogItemDTO[]
}

export interface ChangesPreviewRequest {
  query?: string
  asset_ids?: string[]
  add_tags?: string[]
  remove_tags?: string[]
  stage?: AssetStage
  rating?: number
}

export interface ChangesPreviewSample {
  id: string
  title: string
  before_tags?: string[]
  after_tags?: string[]
  before_stage?: AssetStage
  after_stage?: AssetStage
}

export interface ChangesPreviewResponse {
  matched_count: number
  sample_items: ChangesPreviewSample[]
}

export interface ChangesApplyResponse {
  change_id: string
  affected_count: number
}

export interface ChangesUndoResponse {
  undone_change_id: string
  restored_count: number
}

// §3.8 Unified 3-in-1 Creator Insights
export interface TelemetryEventDTO {
  id: string
  kind: string
  name: string
  status: string
  duration_ms: number
  created_at: string
}

export interface CreatorInsightsResponse {
  generated_at: string
  index_stats: {
    indexed_assets: number
    last_query_ms: number
    cache_hit: boolean
  }
  distribution: {
    total_assets: number
    total_bytes: number
    tagged_pct: number
    untagged_count: number
    by_media_kind: Array<{ kind: string; count: number }>
    by_source_type: Array<{ source: string; count: number }>
    top_tags: Array<{ tag: string; count: number }>
    top_colors: string[]
    daily_velocity: Array<{ date: string; count: number }>
  }
  funnel: {
    stages: Array<{ stage: AssetStage; count: number; pct: number }>
    active_projects: number
    realized_projects: number
    monetized_packs: number
    total_exports: number
    total_revenue_cents: number
    currency: string
    next_actions: Array<{
      id: string
      kind: string
      title: string
      count: number
      query: string
    }>
  }
  telemetry: {
    total_mcp_calls: number
    total_skill_runs: number
    total_cli_cmds: number
    proposals_applied: number
    adoption_pct: number
    avg_latency_ms: number
    top_tools: Array<{ name: string; calls: number; avg_ms: number; error_count: number }>
    by_skill: Array<{ skill_id: string; runs: number; applied: number }>
    recent_events: TelemetryEventDTO[]
  }
}

// §3.9 BYOK Providers, Creator Skills & Runs
export type AgentProviderKind = 'openai' | 'anthropic' | 'gemini' | 'openai_compatible'

export interface AgentProviderDTO {
  id: string
  name: string
  kind: AgentProviderKind
  base_url?: string
  default_model?: string
  enabled?: boolean
  is_default: boolean
  has_api_key: boolean
  created_at: string
  updated_at: string
}

export interface CreateAgentProviderRequest {
  name: string
  kind: AgentProviderKind
  base_url?: string
  default_model?: string
  api_key?: string
  is_default?: boolean
}

export interface UpdateAgentProviderRequest {
  name?: string
  kind?: AgentProviderKind
  base_url?: string
  default_model?: string
  api_key?: string
  clear_api_key?: boolean
  is_default?: boolean
}

export interface TestAgentProviderResponse {
  ok: boolean
  latency_ms: number
  message: string
}

export interface CreatorSkillDTO {
  id: string
  slug: string
  name: string
  description: string
  icon?: string
  system_prompt: string
  provider_id?: string
  model?: string
  allowed_tools?: string[]
  builtin: boolean
  enabled: boolean
}

export interface CreateSkillRequest {
  slug?: string
  name: string
  description?: string
  icon?: string
  system_prompt: string
  provider_id?: string
  model?: string
  allowed_tools?: string[]
  enabled?: boolean
}

export interface UpdateSkillRequest {
  name?: string
  description?: string
  icon?: string
  system_prompt?: string
  provider_id?: string
  model?: string
  allowed_tools?: string[]
  enabled?: boolean
}

export type SkillProposalKind =
  | 'tag_batch'
  | 'asset_summary'
  | 'project_doc_patch'
  | 'smart_folder_create'
  | 'pack_metadata'

export interface SkillProposalDTO {
  id: string
  kind: SkillProposalKind
  title: string
  summary: string
  target_ref?: string
  before_text?: string
  after_text?: string
  patch_payload?: Record<string, unknown>
  applied: boolean
}

export interface SkillRunRequest {
  prompt?: string
  query?: string
  asset_ids?: string[]
  project_id?: string
  provider_id?: string
  model?: string
}

export interface SkillRunDTO {
  id: string
  skill_id: string
  prompt: string
  mode: 'live_llm' | 'offline_fallback'
  status: string
  response_markdown: string
  tool_calls?: Array<{
    tool: string
    args_summary?: string
    status?: string
    duration_ms?: number
    result_preview?: string
  }>
  proposals?: SkillProposalDTO[]
  applied_count: number
  duration_ms: number
  created_at: string
}

export interface ApplyProposalResponse {
  run: SkillRunDTO
  applied_proposal_id: string
  change_id?: string
  message: string
}

// §3.10 MCP 2.0
export interface MCPToolDetailDTO {
  name: string
  description: string
  read_only?: boolean
  input_schema?: Record<string, unknown>
}

export interface MCPStatusResponse {
  protocol_version: string
  http_endpoint: string
  tool_count: number
  resources_count?: number
  prompts_count?: number
  tools: MCPToolDetailDTO[]
  client_snippets?: Record<string, string>
  recent_calls?: TelemetryEventDTO[]
}

export interface MCPJsonRpcRequest {
  jsonrpc: '2.0'
  id: string | number
  method: string
  params?: Record<string, unknown>
}

export interface MCPJsonRpcResponse {
  jsonrpc: '2.0'
  id: string | number | null
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

// SSE Event Payloads
export interface VaultAssetEventDTO {
  op?: string
  asset_id?: string
  revision?: number
}

export interface DaemonStateEventDTO {
  role?: string
  mode?: string
}

export interface ResyncEventDTO {
  reason?: string
}

// §3.11 Image Region Annotations & Companion Pairing (Wave 1)
export type AssetRegionKind = 'rect' | 'pin'

export interface AssetRegionDTO {
  id: string
  asset_id: string
  kind: AssetRegionKind
  x: number
  y: number
  w: number
  h: number
  label: string
  note?: string
  color_hex?: string
  tags?: string[]
  linked_ref?: string
  revision: number
  created_at: string
  updated_at: string
}

export interface ListAssetRegionsResponse {
  items: AssetRegionDTO[]
}

export interface CreateAssetRegionRequest {
  kind: AssetRegionKind
  x: number
  y: number
  w?: number
  h?: number
  label?: string
  note?: string
  color_hex?: string
  tags?: string[]
  linked_ref?: string
}

export interface UpdateAssetRegionRequest {
  kind?: AssetRegionKind
  x?: number
  y?: number
  w?: number
  h?: number
  label?: string
  note?: string
  color_hex?: string
  tags?: string[]
  linked_ref?: string
}

export type CompanionClientKind = 'clipper' | 'raycast' | 'shortcuts' | 'custom'
export type CompanionScope = 'read' | 'capture' | 'tag' | 'full'

export interface CompanionClientDTO {
  id: string
  name: string
  kind: CompanionClientKind | string
  allowed_origin?: string
  scopes: string[]
  created_at: string
  last_used_at?: string
  revoked_at?: string
}

export interface ListCompanionClientsResponse {
  items: CompanionClientDTO[]
}

export interface CreatePairingChallengeRequest {
  name: string
  kind: CompanionClientKind | string
  scopes?: string[]
  origin?: string
}

export interface PairingChallengeDTO {
  challenge_id: string
  code: string
  name: string
  kind: CompanionClientKind | string
  allowed_origin?: string
  origin?: string
  scopes: string[]
  status?: 'pending' | 'approved' | 'denied' | 'expired' | 'claimed' | string
  expires_at: string
  created_at?: string
  token?: string
  client?: CompanionClientDTO
}

export interface ApprovePairingRequest {
  code?: string
  scopes?: string[]
  deny?: boolean
  approved?: boolean
}

export interface ApprovePairingResponse {
  challenge_id?: string
  status?: string
  approved?: boolean
  denied?: boolean
  client?: CompanionClientDTO
}
