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

export interface BlobMetaDTO {
  sha256: string
  size: number
  mime: string
  width?: number
  height?: number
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

export interface MCPToolSummaryDTO {
  name: string
  description: string
}

export interface MCPStatusResponse {
  ready: boolean
  transport: string
  command: string
  args: string[]
  tool_count: number
  tools: MCPToolSummaryDTO[]
  vault_asset_count: number
  kit_count: number
  repo_count: number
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
