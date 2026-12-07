/**
 * Wire contract mirror of pkg/apitypes/*.go and internal/domain/*.go.
 * Zero host absolute paths exist in any DTO.
 */

export const API_VERSION = 1

export type ErrorCode =
  | 'INVALID_ARGUMENT'
  | 'PATH_DENIED'
  | 'METADATA_FILE_READONLY'
  | 'FORBIDDEN_ORIGIN'
  | 'NOT_FOUND'
  | 'SOLUTION_EXISTS'
  | 'REPO_BUSY'
  | 'EVIDENCE_IMMUTABLE'
  | 'STALE_TEMPLATE_DIGEST'
  | 'REVISION_CONFLICT'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_MEDIA'
  | 'REGISTRY_FAILED'
  | 'LOCKED'
  | 'PRECONDITION_REQUIRED'
  | 'INTERNAL'
  | 'REGISTRY_UNAVAILABLE'
  | 'DAEMON_REQUIRED'
  | 'DAEMON_VERSION_SKEW'
  | 'DAEMON_BUSY_UPGRADE'
  | 'DAEMON_UNHEALTHY'

export interface ErrorDetail {
  code: ErrorCode | string
  message: string
  details?: Record<string, unknown>
  retryable: boolean
}

export interface ErrorEnvelope {
  error: ErrorDetail
}

export interface HealthResponse {
  version: string
  api: number
  role: 'leader' | 'client' | 'readonly' | string
  mode: 'rw' | 'ro' | string
  active_jobs?: number
  started_at: string
}

export interface DrainResponse {
  draining: boolean
  active_jobs: number
}

export interface DependencyItemDTO {
  name: string
  found: boolean
  version?: string
  source?: string
  detail?: string
}

export interface ListDependenciesResponse {
  items: DependencyItemDTO[]
}

export interface RepoGrantDTO {
  repo_id: string
  display_label: string
}

export interface RepoDTO {
  id: string
  display_label: string
  description?: string
  default_locale?: string
  taxonomy_version?: string
  remote_host?: string
  git_branch?: string
  created_at?: string
  updated_at?: string
}

export interface ListReposResponse {
  items: RepoDTO[]
}

export interface RegisterRepoRequest {
  id?: string
  display_label?: string
  description?: string
  grant_id?: string
  root_alias?: string
  rel_subdir?: string
  remote_host?: string
  remote_ref?: string
  scaffold?: boolean
  init_git?: boolean
}

export interface RepoStatusDTO {
  repo_id: string
  display_label: string
  catalog_exists: boolean
  catalog_digest?: string
  solution_count: number
  git_branch?: string
  git_head?: string
  git_dirty: boolean
  changed_files?: string[]
  validation_ok: boolean
  validation_note?: string
  checked_at?: string
}

export interface FacetBucketDTO {
  value: string
  count: number
}

export interface RepoFacetsDTO {
  categories: FacetBucketDTO[]
  maturities: FacetBucketDTO[]
  tags: FacetBucketDTO[]
  capabilities: FacetBucketDTO[]
  rights: FacetBucketDTO[]
  locales: FacetBucketDTO[]
}

export interface SolutionKeyDTO {
  repo: string
  package: string
  id: string
}

export interface RevisionDTO {
  value: string
  merkle?: string
  etag: string
}

export interface LocaleTextDTO {
  title: string
  summary: string
  usage?: string
  aliases?: string[]
}

export interface TemplateVariantDTO {
  locale: string
  rel_path: string
  title?: string
  summary?: string
  media?: string[]
  consumers?: string[]
  template_digest?: string
}

export type InputType = 'string' | 'integer' | 'number' | 'boolean' | 'enum'
export type InputSensitivity = 'public' | 'sensitive'

export interface InputSpecDTO {
  name: string
  type: InputType
  required: boolean
  default?: unknown
  examples?: unknown[]
  enum?: unknown[]
  regex?: string
  min?: number
  max?: number
  min_length?: number
  max_length?: number
  labels?: Record<string, string>
  descriptions?: Record<string, string>
  sensitive?: boolean
  sensitivity?: InputSensitivity | string
}

export interface ContractViewDTO {
  role: string
  locale: string
  rel_path?: string
  inputs: InputSpecDTO[]
  template_digest?: string
  digest?: string
  digest_fresh: boolean
  license?: string
  permissions?: string[]
}

export interface ConsistencyDTO {
  declared?: string[]
  used?: string[]
  undeclared?: string[]
  unused?: string[]
  type_warnings?: string[]
}

export interface FixtureCaseDTO {
  name: string
  rel_path: string
  role?: string
  locale?: string
  variables?: Record<string, unknown>
  expected_error?: string
}

export interface FixtureSummaryDTO {
  total: number
  cases?: FixtureCaseDTO[]
}

export interface TutorialRefDTO {
  id: string
  rel_path: string
  locale?: string
  template_digest?: string
  contract_digest?: string
  stale: boolean
}

export type MirrorState = 'fresh' | 'stale' | 'missing' | 'legacy_registered_zh'

export interface LocaleMirrorDTO {
  canonical: string
  mirror_rel?: string
  state: MirrorState | string
  basis?: string
}

export interface RoleDTO {
  name: string
  templates: TemplateVariantDTO[]
  contract?: ContractViewDTO
  consistency: ConsistencyDTO
  fixtures: FixtureSummaryDTO
  tutorials?: TutorialRefDTO[]
  mirror: LocaleMirrorDTO
}

export interface SolutionSummaryDTO {
  key: SolutionKeyDTO
  version: string
  digest?: string
  category: string
  maturity: string
  rights: string
  tags?: string[]
  capabilities?: string[]
  locales: Record<string, LocaleTextDTO>
  role_count: number
  revision: RevisionDTO
}

export interface ListSolutionsResponse {
  items: SolutionSummaryDTO[]
  total: number
  next_cursor?: string
}

export interface SolutionDetailDTO {
  key: SolutionKeyDTO
  version: string
  digest?: string
  category: string
  maturity: string
  rights: string
  tags?: string[]
  capabilities?: string[]
  locales: Record<string, LocaleTextDTO>
  roles: RoleDTO[]
  extensions?: Record<string, unknown>
  revision: RevisionDTO
}

export interface CreateSolutionRequest {
  package: string
  id: string
  version?: string
  category?: string
  maturity?: string
  rights?: string
  locale?: string
  title: string
  summary: string
  usage?: string
  tags?: string[]
  capabilities?: string[]
  role?: string
}

export interface CreateSolutionResponse {
  solution: SolutionDetailDTO
  job?: JobDTO
}

export interface FileContentDTO {
  rel_path: string
  content: string
  sha256: string
  etag: string
  read_only: boolean
}

export interface PutFileRequest {
  content: string
}

export interface PutFileResponse {
  file: FileContentDTO
  refresh_job?: JobDTO
}

export type AuthoringOp =
  | 'contract.input.set'
  | 'contract.input.remove'
  | 'contract.validate'
  | 'contract.refresh'
  | 'solution.tag.set'
  | 'solution.capability.set'
  | 'solution.locale.describe'
  | 'fixture.case.add'
  | 'fixture.validate'

export interface AuthoringCommandDTO {
  op: AuthoringOp | string
  args?: Record<string, unknown>
}

export interface ApplyCommandsRequest {
  commands: AuthoringCommandDTO[]
  dry_run?: boolean
}

export interface ApplyCommandsResponse {
  dry_run: boolean
  argv_preview: string[][]
  applied: boolean
  solution_rev?: string
  registry_output?: unknown
  job?: JobDTO
}

export interface PreviewRequest {
  package: string
  solution_id: string
  role: string
  locale: string
  prompt_override?: string
  variables?: Record<string, unknown>
}

export interface PreviewIssueDTO {
  code: string
  field?: string
  message: string
}

export interface PreviewResponse {
  rendered: string
  placeholders?: string[]
  missing?: string[]
  issues?: PreviewIssueDTO[]
  ready: boolean
}

export type JobKind =
  | 'validate'
  | 'build'
  | 'fixture_validate'
  | 'tutorial_validate'
  | 'recipe_conformance'
  | 'contract_refresh'
  | 'git_pull'
  | 'git_push'
  | 'vault_ingest'
  | 'vault_analyze'

export type JobState = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'

export interface CreateJobRequest {
  kind: JobKind | string
  params?: Record<string, unknown>
}

export interface JobDTO {
  id: string
  kind: JobKind | string
  repo_id?: string
  state: JobState | string
  progress: number
  error_code?: string
  message?: string
  result?: Record<string, unknown>
  created_at: string
  finished_at?: string
}

export type SSEEventType =
  | 'solution.changed'
  | 'repo.status'
  | 'job.progress'
  | 'job.done'
  | 'vault.asset'
  | 'daemon.state'
  | 'resync'

export interface SolutionChangedEventDTO {
  repo: string
  key: SolutionKeyDTO
  revision: string
  rel_paths?: string[]
  origin: 'weft' | 'external'
}

export interface RepoStatusEventDTO {
  repo_id: string
  git_branch?: string
  git_head?: string
  git_dirty: boolean
  catalog_digest?: string
  solution_count: number
}

export interface JobProgressEventDTO {
  job_id: string
  kind: string
  repo_id?: string
  state: string
  progress: number
  message?: string
}

export interface JobDoneEventDTO {
  job_id: string
  kind: string
  ok: boolean
  error?: ErrorDetail
}

export interface VaultAssetEventDTO {
  op: string
  asset_id: string
  revision: number
}

export interface DaemonStateEventDTO {
  role: string
  mode: string
  active_jobs: number
  draining: boolean
}

export interface ResyncEventDTO {
  reason: string
  oldest_event_id: number
  latest_event_id: number
}

export type AssetKind =
  | 'reference'
  | 'slot'
  | 'style_anchor'
  | 'pose'
  | 'audio_sample'
  | 'render'

export type AssetSlot =
  | 'head_core'
  | 'body_core'
  | 'surface_coat'
  | 'wearable'
  | 'accessory'
  | 'extension_part'
  | 'semantic_object'
  | 'environment_shell'
  | 'preview'

export type AssetViewID =
  | 'detail_front'
  | 'front_left_three_quarter'
  | 'left_profile'
  | 'back'
  | 'right_profile'
  | 'front_right_three_quarter'

export type AssetRights = 'internal' | 'public-eval' | 'licensed' | 'user-private'

export type AssetSensitivity = 'normal' | 'personal' | 'restricted'

export type QAStatus = 'pending' | 'approved' | 'rejected'

export type CollectionKind = 'board' | 'subject_kit'

export type LinkPurpose = 'cover' | 'example' | 'reference_binding' | 'fixture_visual'

export type MediaVariant = 'thumb256' | 'preview1024' | 'original'

export type MediaKind = 'image' | 'video' | 'audio' | 'document' | 'interactive'

export interface BlobMetaDTO {
  sha256: string
  size: number
  mime: string
  media_kind?: MediaKind | string
  width?: number
  height?: number
  duration_ms?: number
  has_alpha?: boolean
  alpha_coverage?: number
  edge_fringe_ratio?: number
  fake_alpha_suspect?: boolean
  palette?: string[]
  analysis_version: number
  created_at: string
}

export interface AssetTagDTO {
  ns: string
  value: string
}

export interface AssetDTO {
  id: string
  blob_sha256: string
  blob?: BlobMetaDTO
  kind: AssetKind | string
  slot?: AssetSlot | string
  view_id?: AssetViewID | string
  title: string
  note?: string
  rights: AssetRights | string
  sensitivity: AssetSensitivity | string
  qa_status: QAStatus | string
  source_label?: string
  tags?: AssetTagDTO[]
  thumb_url?: string
  preview_url?: string
  media_url?: string
  revision: number
  etag: string
  created_at: string
  updated_at: string
}

export interface ListAssetsResponse {
  items: AssetDTO[]
  total: number
  next_cursor?: string
}

export interface IngestAssetResponse {
  asset: AssetDTO
  dedupe_hit: boolean
  analyze_job?: JobDTO
}

export interface UpdateAssetRequest {
  title?: string
  note?: string
  kind?: AssetKind | string
  slot?: AssetSlot | string
  view_id?: AssetViewID | string
  rights?: AssetRights | string
  sensitivity?: AssetSensitivity | string
  qa_status?: QAStatus | string
  tags?: AssetTagDTO[]
}

export interface CollectionItemDTO {
  collection_id: string
  asset_id: string
  position: number
  binding_role?: string
  inherit_json?: unknown
  forbid_json?: unknown
}

export interface CollectionDTO {
  id: string
  kind: CollectionKind | string
  name: string
  defaults_json?: unknown
  items?: CollectionItemDTO[]
  revision: number
  etag: string
  created_at: string
  updated_at: string
}

export interface ListCollectionsResponse {
  items: CollectionDTO[]
}

export interface CreateCollectionRequest {
  kind: CollectionKind | string
  name: string
  defaults_json?: unknown
}

export interface UpsertCollectionItemRequest {
  asset_id: string
  position: number
  binding_role?: string
  inherit_json?: unknown
  forbid_json?: unknown
}

export interface TemplateAssetLinkDTO {
  id: string
  asset_id: string
  repo_id: string
  solution_ref: string
  role: string
  locale: string
  purpose: LinkPurpose | string
  pinned_template_digest?: string
  template_drifted?: boolean
  binding_json?: unknown
  created_at: string
}

export interface CreateTemplateAssetLinkRequest {
  asset_id: string
  repo_id: string
  solution_ref: string
  role?: string
  locale?: string
  purpose: LinkPurpose | string
  pinned_template_digest?: string
  binding_json?: unknown
}

export interface ListTemplateAssetLinksResponse {
  items: TemplateAssetLinkDTO[]
}

export interface MediaCapRequest {
  asset_id: string
  variant?: MediaVariant
}

export interface MediaCapResponse {
  url: string
  cap?: string
  expires_at?: string
  asset_id?: string
  variant?: string
}

export interface RenderEvidenceDTO {
  id: string
  output_asset_id: string
  solution_ref: string
  role: string
  locale: string
  template_digest: string
  contract_digest?: string
  variables_redacted_json: unknown
  variables_digest: string
  input_asset_ids?: string[]
  provider?: string
  model?: string
  seed?: string
  run_id?: string
  result_id?: string
  registry_session_ref?: string
  canonical: boolean
  qa_status: QAStatus | string
  failure_tags?: string[]
  parent_evidence_id?: string
  stale_digest?: boolean
  created_at: string
}

export interface RecordEvidenceRequest {
  output_asset_id: string
  solution_ref: string
  role: string
  locale: string
  template_digest: string
  contract_digest?: string
  variables: Record<string, unknown>
  input_asset_ids?: string[]
  provider?: string
  model?: string
  seed?: string
  run_id?: string
  result_id?: string
  registry_session_ref?: string
  canonical?: boolean
  qa_status?: QAStatus | string
  failure_tags?: string[]
  parent_evidence_id?: string
  force_stale?: boolean
}

export interface ListEvidenceResponse {
  items: RenderEvidenceDTO[]
}

export type RecipeEdgeKind = 'explicit' | 'implicit'

export type RecipeBindingSourceKind =
  | 'step_output'
  | 'preset'
  | 'runtime_input'
  | 'literal'
  | 'field'
  | 'source'

export interface RecipeBindingDTO {
  input: string
  source_kind: RecipeBindingSourceKind | string
  from_step?: string
  from_field?: string
  literal?: unknown
}

export interface RecipeStepDTO {
  id: string
  ref: string
  role?: string
  locale?: string
  depends_on?: string[]
  bindings?: RecipeBindingDTO[]
  layer: number
}

export interface RecipeEdgeDTO {
  from: string
  to: string
  kind: RecipeEdgeKind | string
  field?: string
}

export type RecipeFindingSeverity = 'error' | 'warning' | 'info'

export interface RecipeFindingDTO {
  code: string
  severity: RecipeFindingSeverity | string
  step?: string
  field?: string
  ref?: string
  message: string
}

export interface RecipeConformanceDTO {
  schema_version?: string
  conformant: boolean
  valid: boolean
  order?: string[]
  findings?: RecipeFindingDTO[]
}

export interface RecipeSummaryDTO {
  id: string
  schema_version?: string
  rel_path: string
  title?: string
  summary?: string
  step_count: number
  edge_count: number
  has_cycle: boolean
}

export interface ListRecipesResponse {
  items: RecipeSummaryDTO[]
}

export interface RecipeDetailDTO {
  id: string
  schema_version?: string
  rel_path: string
  title?: string
  summary?: string
  steps: RecipeStepDTO[]
  edges: RecipeEdgeDTO[]
  layers?: string[][]
  presets?: Record<string, Record<string, unknown>>
  has_cycle: boolean
  conformance?: RecipeConformanceDTO
}

export interface CheckRecipeResponse {
  recipe_id: string
  conformance: RecipeConformanceDTO
}

export type RecipeDTO = RecipeDetailDTO
export type RecipeCheckDTO = RecipeConformanceDTO

// --- M4 Wire Contracts: Auth, Vault Visual Filters & Batch, Repo Git ---

export interface AuthStatusResponse {
  auth_required: boolean
  authenticated: boolean
  readonly_mode: boolean
}

export interface AuthSessionRequest {
  token: string
}

export type AssetAspectFilter = 'square' | 'landscape' | 'wide' | 'portrait'
export type AssetAlphaFilter = 'true' | 'false' | 'fake'

export interface BatchAssetsRequest {
  asset_ids: string[]
  qa_status?: QAStatus
  add_tags?: AssetTagDTO[]
  remove_tags?: AssetTagDTO[]
  add_to_collection_id?: string
  delete?: boolean
}

export interface BatchAssetFailureDTO {
  asset_id: string
  code: string
  message: string
}

export interface BatchAssetsResponse {
  updated_ids: string[]
  deleted_ids: string[]
  failed: BatchAssetFailureDTO[]
}

export interface SeedSamplesResponse {
  created_assets: AssetDTO[]
  reused_count: number
  collection?: CollectionDTO
}

export interface RepoDiffFileDTO {
  rel_path: string
  status: string
  additions: number
  deletions: number
}

export interface RepoDiffResponse {
  repo_id: string
  branch?: string
  head?: string
  path?: string
  files: RepoDiffFileDTO[]
  diff: string
  truncated: boolean
}

export interface RepoCommitItemDTO {
  hash: string
  short_hash: string
  author: string
  authored_at: string
  subject: string
  files?: string[]
}

export interface RepoHistoryResponse {
  repo_id: string
  path?: string
  commits: RepoCommitItemDTO[]
}

export interface RepoCommitRequest {
  message: string
  paths?: string[]
  validate?: boolean
}

export interface RepoCommitResponse {
  ok: boolean
  commit_hash: string
  short_hash: string
  branch?: string
  committed_files: string[]
  validated: boolean
}

// --- M5 Wire Contracts: Collection CRUD, Vault Facets, MCP Status, Auth Logout, Evidence Summary ---

export interface UpdateCollectionRequest {
  name?: string
  kind?: CollectionKind | string
  defaults_json?: unknown
}

export interface VaultFacetsResponse {
  total: number
  by_qa: {
    approved: number
    pending: number
    rejected: number
  }
  by_slot: FacetBucketDTO[]
  by_aspect: {
    square: number
    landscape: number
    wide: number
    portrait: number
  }
  by_alpha: {
    rgba: number
    opaque: number
    fake: number
  }
  top_colors: string[]
  tags: FacetBucketDTO[]
}

export interface TelemetryEventDTO {
  id: string
  kind: 'mcp_call' | 'export_compile' | 'translation' | string
  name: string
  status: string
  duration_ms: number
  meta_json?: Record<string, unknown>
  created_at: string
}

export interface MCPToolSummaryDTO {
  name: string
  description: string
  input_schema?: Record<string, unknown>
  read_only?: boolean
}

export type MCPToolDetailDTO = MCPToolSummaryDTO

export interface MCPStatusResponse {
  ready: boolean
  transport: string
  command: string
  args: string[]
  tool_count: number
  tools: MCPToolDetailDTO[]
  vault_asset_count: number
  kit_count: number
  repo_count: number
  http_endpoint?: string
  resources_count?: number
  prompts_count?: number
  client_snippets?: Record<string, string>
  recent_calls?: TelemetryEventDTO[]
}

export interface EvidenceSummaryItemDTO {
  solution_ref: string
  total_count: number
  approved_count: number
  latest_output_asset_id: string
  latest_created_at: string
  recent_asset_ids: string[]
}

export interface EvidenceSummaryResponse {
  items: EvidenceSummaryItemDTO[]
}

// --- M6 Wire Contracts: AI Drama Studio, Local/Remote Template Hub, Overview Analytics ---

export type DramaGenre =
  | 'cinematic'
  | 'vertical_short'
  | 'manga_drama'
  | 'brand_micro'
  | 'audio_drama'

export type DramaStage = 'story' | 'character' | 'scene' | 'shot' | 'audio'

export type DramaItemStatus = 'draft' | 'ready' | 'approved'

export interface DramaStageCountDTO {
  total: number
  ready: number
  approved: number
}

export interface DramaStageItemDTO {
  id: string
  project_id: string
  stage: DramaStage | string
  position: number
  title: string
  icon?: string
  solution_ref?: string
  role?: string
  locale?: string
  variables_json?: Record<string, unknown>
  compiled_output?: string
  kit_collection_id?: string
  linked_asset_ids?: string[]
  status: DramaItemStatus | string
  updated_at: string
}

export interface DramaProjectDTO {
  id: string
  title: string
  genre: DramaGenre | string
  icon?: string
  accent_color?: string
  recipe_id?: string
  repo_id?: string
  summary?: string
  bible_json?: Record<string, unknown>
  items?: DramaStageItemDTO[]
  stage_counts?: Record<string, DramaStageCountDTO>
  revision: number
  etag: string
  created_at: string
  updated_at: string
}

export interface ListDramaProjectsResponse {
  items: DramaProjectDTO[]
}

export interface CreateDramaProjectRequest {
  title: string
  genre?: DramaGenre | string
  icon?: string
  accent_color?: string
  recipe_id?: string
  repo_id?: string
  summary?: string
  bible_json?: Record<string, unknown>
  bootstrap_from_blueprint?: boolean
}

export interface UpdateDramaProjectRequest {
  title?: string
  genre?: DramaGenre | string
  icon?: string
  accent_color?: string
  summary?: string
  bible_json?: Record<string, unknown>
}

export interface CreateDramaStageItemRequest {
  stage: DramaStage | string
  position?: number
  title: string
  icon?: string
  solution_ref?: string
  role?: string
  locale?: string
  variables_json?: Record<string, unknown>
  compiled_output?: string
  kit_collection_id?: string
  linked_asset_ids?: string[]
  status?: DramaItemStatus | string
}

export interface UpdateDramaStageItemRequest {
  stage?: DramaStage | string
  position?: number
  title?: string
  icon?: string
  solution_ref?: string
  role?: string
  locale?: string
  variables_json?: Record<string, unknown>
  compiled_output?: string
  kit_collection_id?: string
  linked_asset_ids?: string[]
  status?: DramaItemStatus | string
}

export interface SeedDemoDramaResponse {
  project: DramaProjectDTO
  reused: boolean
}

export type CompileExportTarget =
  | 'eikona_scaena'
  | 'midjourney'
  | 'flux'
  | 'kling_seedance'
  | 'comfyui'
  | 'storyboard_csv'
  | 'production_markdown'

export interface CompileExportRequest {
  target: CompileExportTarget | string
  item_ids?: string[]
}

export interface CompileExportResponse {
  project_id: string
  target: CompileExportTarget | string
  format: 'json' | 'text' | 'csv' | 'markdown' | string
  filename: string
  content: string
  item_count: number
  warnings?: string[]
}

export interface ExportDramaPackRequest {
  name?: string
  author?: string
  license?: string
  tier?: string
  version?: string
  include_private?: boolean
}

export interface ImportPackResponse {
  schema: string
  dry_run: boolean
  imported_assets: number
  deduplicated_assets: number
  imported_collections: number
  imported_projects: number
  imported_items: number
  issues?: string[]
}

export type RemoteSourceKind = 'git' | 'registry_http' | 'builtin_market'
export type RemoteTier = 'free' | 'pro' | 'team' | 'community'

export interface RemoteCatalogItemDTO {
  id: string
  package: string
  name: string
  title: string
  summary?: string
  category?: string
  icon?: string
  tier: RemoteTier | string
  version?: string
  roles_count?: number
  tags?: string[]
  target_models?: string[]
  solution_ref?: string
  installed: boolean
  preview_prompt?: string
}

export interface RemoteSourceDTO {
  id: string
  name: string
  kind: RemoteSourceKind | string
  url: string
  branch_or_tag?: string
  tier?: RemoteTier | string
  auth_mode?: string
  has_token: boolean
  local_repo_id?: string
  last_sync_at?: string
  remote_head?: string
  updates_available: number
  item_count: number
  builtin: boolean
  created_at: string
  updated_at: string
}

export interface ListRemoteSourcesResponse {
  items: RemoteSourceDTO[]
}

export interface CreateRemoteSourceRequest {
  name: string
  kind: 'git' | 'registry_http' | string
  url: string
  branch_or_tag?: string
  tier?: RemoteTier | string
  auth_mode?: string
  token?: string
}

export interface RemoteCatalogResponse {
  source: RemoteSourceDTO
  items: RemoteCatalogItemDTO[]
}

export interface SyncRemoteSourceResponse {
  source: RemoteSourceDTO
  synced: boolean
  updates_available: number
  message?: string
}

export interface InstallRemoteItemRequest {
  item_id: string
  target_repo_id?: string
  new_id?: string
  create_drama_project?: boolean
}

export interface InstallRemoteItemResponse {
  installed: boolean
  kind: 'solution' | 'drama_project' | string
  repo_id?: string
  solution_ref?: string
  drama_project_id?: string
  message?: string
}

export interface ForkSolutionRequest {
  target_repo_id?: string
  new_package?: string
  new_id: string
  title?: string
}

export interface ForkSolutionResponse {
  repo_id: string
  package: string
  id: string
  solution_ref: string
  message?: string
}

export interface OverviewAnalyticsSummaryDTO {
  drama_project_count: number
  drama_completion_pct: number
  local_template_count: number
  remote_source_count: number
  remote_pack_count: number
  vault_asset_count: number
  vault_approved_pct: number
  evidence_count: number
}

export interface OverviewStageStatDTO {
  stage: DramaStage | string
  total: number
  ready: number
  approved: number
}

export interface OverviewTemplateSourcesDTO {
  local: number
  remote_subscribed: number
  remote_available: number
}

export interface OverviewEvidenceTrendDTO {
  date: string
  total: number
  approved: number
}

export interface OverviewAnalyticsResponse {
  repo_id?: string
  summary: OverviewAnalyticsSummaryDTO
  drama_stages: OverviewStageStatDTO[]
  template_categories: FacetBucketDTO[]
  template_sources: OverviewTemplateSourcesDTO
  vault_spectrum: string[]
  vault_qa: {
    approved: number
    pending: number
    rejected: number
  }
  vault_aspects: {
    square: number
    landscape: number
    wide: number
    portrait: number
  }
  evidence_trend: OverviewEvidenceTrendDTO[]
  active_project?: DramaProjectDTO | null
  m7_insights?: OverviewM7InsightsDTO
}

// --- M7 Wire Contracts: Multimodal Demos, Multi-Agent Runtime, AI Translation, MCP 2.0 & 3-Perspective Insights ---

export interface TemplateDemoDTO {
  id: string
  source: 'vault' | 'repo' | string
  repo_id: string
  package: string
  solution_id: string
  role: string
  title: string
  summary?: string
  media_asset_id?: string
  media_kind: MediaKind | string
  media_mime?: string
  media_url: string
  thumb_url?: string
  compare_asset_id?: string
  compare_url?: string
  poster_asset_id?: string
  poster_url?: string
  target_model?: string
  variables_json?: Record<string, unknown>
  compiled_preview?: string
  is_featured: boolean
  position: number
  created_at: string
  updated_at: string
}

export interface ListTemplateDemosResponse {
  items: TemplateDemoDTO[]
  total: number
}

export interface CreateTemplateDemoRequest {
  repo_id: string
  package: string
  solution_id: string
  role?: string
  title: string
  summary?: string
  media_asset_id: string
  compare_asset_id?: string
  poster_asset_id?: string
  target_model?: string
  variables_json?: Record<string, unknown>
  compiled_preview?: string
  is_featured?: boolean
  position?: number
}

export interface UpdateTemplateDemoRequest {
  title?: string
  summary?: string
  media_asset_id?: string
  compare_asset_id?: string
  poster_asset_id?: string
  target_model?: string
  variables_json?: Record<string, unknown>
  compiled_preview?: string
  is_featured?: boolean
  position?: number
}

export interface SeedTemplateDemosResponse {
  items: TemplateDemoDTO[]
  reused: boolean
}

export type AgentProviderKind = 'openai' | 'anthropic' | 'gemini' | 'openai_compatible'

export interface AgentProviderDTO {
  id: string
  name: string
  kind: AgentProviderKind | string
  base_url?: string
  default_model: string
  has_api_key: boolean
  is_default: boolean
  created_at: string
  updated_at: string
}

export interface ListAgentProvidersResponse {
  items: AgentProviderDTO[]
}

export interface CreateAgentProviderRequest {
  name: string
  kind: AgentProviderKind | string
  base_url?: string
  default_model: string
  api_key?: string
  is_default?: boolean
}

export interface UpdateAgentProviderRequest {
  name?: string
  kind?: AgentProviderKind | string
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

export interface AgentProfileDTO {
  id: string
  slug: string
  name: string
  description?: string
  icon: string
  accent_color: string
  system_prompt: string
  provider_id?: string
  model?: string
  allowed_tools: string[]
  builtin: boolean
  enabled: boolean
  created_at: string
  updated_at: string
}

export interface ListAgentProfilesResponse {
  items: AgentProfileDTO[]
}

export interface CreateAgentProfileRequest {
  slug?: string
  name: string
  description?: string
  icon?: string
  accent_color?: string
  system_prompt: string
  provider_id?: string
  model?: string
  allowed_tools?: string[]
  enabled?: boolean
}

export interface UpdateAgentProfileRequest {
  name?: string
  description?: string
  icon?: string
  accent_color?: string
  system_prompt?: string
  provider_id?: string
  model?: string
  allowed_tools?: string[]
  enabled?: boolean
}

export interface AgentToolCallDTO {
  tool: string
  args_summary: string
  status: 'ok' | 'error' | string
  duration_ms: number
  result_preview: string
}

export type AgentProposalKind =
  | 'drama_item_patch'
  | 'template_translation'
  | 'template_body_patch'
  | 'demo_preset_draft'

export interface AgentProposalDTO {
  id: string
  kind: AgentProposalKind | string
  title: string
  summary?: string
  target_ref: string
  before_text: string
  after_text: string
  patch_payload?: Record<string, unknown>
  applied: boolean
}

export type AgentRunMode = 'live_llm' | 'offline_fallback'
export type AgentRunStatus = 'running' | 'completed' | 'failed' | 'cancelled'

export interface AgentRunDTO {
  id: string
  agent_id: string
  context_kind?: string
  context_ref?: string
  prompt: string
  mode: AgentRunMode | string
  status: AgentRunStatus | string
  response_markdown: string
  tool_calls: AgentToolCallDTO[]
  proposals: AgentProposalDTO[]
  applied_count: number
  duration_ms: number
  created_at: string
  completed_at?: string
}

export interface ListAgentRunsResponse {
  items: AgentRunDTO[]
}

export interface CreateAgentRunRequest {
  agent_id: string
  prompt: string
  context_kind?: string
  context_ref?: string
  context_payload?: Record<string, unknown>
  provider_id?: string
  model?: string
}

export interface ApplyAgentProposalRequest {
  proposal_id: string
}

export interface ApplyAgentProposalResponse {
  run: AgentRunDTO
  applied_proposal_id: string
  message: string
}

export interface TemplateTranslateRequest {
  role?: string
  source_locale?: string
  target_locale: string
  provider_id?: string
  model?: string
  glossary?: Record<string, string>
}

export interface TemplateTranslateResponse {
  repo: string
  package: string
  solution_id: string
  role: string
  source_locale: string
  target_locale: string
  mode: AgentRunMode | string
  source_body: string
  translated_body: string
  source_title?: string
  translated_title?: string
  source_summary?: string
  translated_summary?: string
  placeholders_source: string[]
  placeholders_preserved: string[]
  placeholders_missing: string[]
  placeholders_extra: string[]
  fidelity_ok: boolean
  warnings?: string[]
}

export interface ApplyTemplateTranslationRequest {
  role?: string
  target_locale: string
  translated_body: string
  translated_title?: string
  translated_summary?: string
  expected_revision?: string
  force?: boolean
}

export interface ApplyTemplateTranslationResponse {
  applied: boolean
  target_locale: string
  revision?: string
}

export interface MCPResourceDTO {
  uri: string
  name: string
  description?: string
  mimeType?: string
}

export interface MCPPromptArgDTO {
  name: string
  description?: string
  required?: boolean
}

export interface MCPPromptDTO {
  name: string
  description?: string
  arguments?: MCPPromptArgDTO[]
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
  error?: {
    code: number
    message: string
    data?: unknown
  }
}

export interface OverviewRadarDimensionDTO {
  axis: string
  label_zh: string
  label_en: string
  score: number
}

export interface OverviewMediaKindCountDTO {
  kind: MediaKind | string
  count: number
}

export interface OverviewDemoCoverageDTO {
  total_demos: number
  templates_with_demo: number
  coverage_pct: number
  by_media_kind: OverviewMediaKindCountDTO[]
}

export interface OverviewTranslationHealthDTO {
  package: string
  fresh: number
  stale: number
  missing_zh: number
}

export interface OverviewCategoryTreemapDTO {
  category: string
  count: number
  demo_count: number
}

export interface OverviewExportTargetCountDTO {
  target: string
  count: number
}

export interface OverviewMcpToolStatDTO {
  name: string
  calls: number
  avg_ms: number
  error_count: number
}

export interface OverviewAgentStatDTO {
  agent_id: string
  runs: number
  applied: number
}

export interface OverviewAgentMcpTelemetryDTO {
  total_agent_runs: number
  proposals_applied: number
  total_mcp_calls: number
  top_tools: OverviewMcpToolStatDTO[]
  by_agent: OverviewAgentStatDTO[]
}

export interface OverviewM7InsightsDTO {
  radar_dimensions: OverviewRadarDimensionDTO[]
  demo_coverage: OverviewDemoCoverageDTO
  translation_health: OverviewTranslationHealthDTO[]
  category_treemap: OverviewCategoryTreemapDTO[]
  media_kinds: OverviewMediaKindCountDTO[]
  export_targets: OverviewExportTargetCountDTO[]
  agent_mcp_telemetry: OverviewAgentMcpTelemetryDTO
}
