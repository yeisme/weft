export type AssetStage = "spark" | "curated" | "building" | "realized";

export interface RaycastPreferences {
  endpoint?: string;
  token?: string;
  dataDir?: string;
  defaultStage?: AssetStage;
}

export interface WeftDiscoveryRecord {
  pid?: number;
  version?: string;
  api?: number;
  endpoint: string;
  token_path?: string;
  started_at?: string;
}

export type ConnectionSource = "preference" | "env" | "discovery" | "default";

export interface ResolvedConnection {
  endpoint: string;
  token: string;
  source: ConnectionSource;
  dataDir: string;
  discoveryPath?: string;
  tokenPath?: string;
  discovery?: WeftDiscoveryRecord;
  isUnixSocket: boolean;
  socketPath?: string;
}

export interface HealthResponse {
  ok: boolean;
  version: string;
  api: number;
  role: string;
  mode: string;
  active_jobs: number;
  indexed_assets: number;
  index_gen: number;
  started_at: string;
}

export interface BlobMetaDTO {
  sha256: string;
  size: number;
  mime: string;
  media_kind?: string;
  width?: number;
  height?: number;
  duration_ms?: number;
  palette?: string[];
  analysis_version?: number;
  created_at?: string;
}

export interface AssetTagDTO {
  ns: string;
  value: string;
}

export interface AssetDTO {
  id: string;
  blob_sha256: string;
  title: string;
  note?: string;
  summary?: string;
  excerpt?: string;
  language?: string;
  stage: AssetStage | string;
  rating: number;
  source_type: string;
  source_url?: string;
  source_label?: string;
  rights?: string;
  sensitivity?: string;
  qa_status?: string;
  tags: AssetTagDTO[];
  collection_ids: string[];
  project_ids: string[];
  blob?: BlobMetaDTO;
  content_url: string;
  thumb_url: string;
  preview_url: string;
  revision: number;
  etag?: string;
  created_at: string;
  updated_at: string;
  last_used_at?: string;
}

export interface QueryTokenDTO {
  raw: string;
  field: string;
  value: string;
  negated: boolean;
}

export interface ListAssetsResponse {
  items: AssetDTO[];
  total: number;
  next_cursor?: string;
  query_ms: number;
  parsed_tokens: QueryTokenDTO[];
}

export interface IngestAssetResponse {
  asset: AssetDTO;
  deduplicated: boolean;
}

export interface CollectionDTO {
  id: string;
  kind: "folder" | "smart" | "board" | string;
  name: string;
  parent_id?: string;
  query_expr?: string;
  icon?: string;
  color?: string;
  item_count: number;
  preview_asset_ids?: string[];
  revision: number;
  created_at: string;
  updated_at: string;
}

export interface ListCollectionsResponse {
  items: CollectionDTO[];
}

export interface FacetBucketDTO {
  value: string;
  count: number;
}

export interface VaultFacetsResponse {
  total: number;
  untagged_count: number;
  by_stage: Record<string, number>;
  by_media_kind: Record<string, number>;
  by_source_type: Record<string, number>;
  by_aspect: Record<string, number>;
  by_qa: Record<string, number>;
  tags: FacetBucketDTO[];
  top_colors: string[];
  smart_folder_counts: Record<string, number>;
}

export interface CaptureThoughtRequest {
  title?: string;
  content: string;
  kind?: "thought" | "prompt" | "transcript" | "skill_output";
  source_type?: string;
  tool_name?: string;
  tags?: string[];
  stage?: AssetStage | string;
  collection_id?: string;
  auto_tag?: boolean;
  auto_summarize?: boolean;
}

export interface CaptureThoughtResponse {
  asset: AssetDTO;
  deduplicated: boolean;
  auto_tags?: string[];
  summary?: string;
}

export interface CaptureURLRequest {
  url: string;
  title?: string;
  note?: string;
  html_snapshot?: string;
  excerpt?: string;
  tags?: string[];
  stage?: AssetStage | string;
  collection_id?: string;
  auto_tag?: boolean;
}

export interface CaptureURLResponse {
  asset: AssetDTO;
  deduplicated: boolean;
  fetched?: boolean;
  fetch_note?: string;
  auto_tags?: string[];
}

export interface CaptureSnippetRequest {
  title: string;
  content: string;
  language?: string;
  mime?: string;
  note?: string;
  tags?: string[];
  stage?: AssetStage | string;
  collection_id?: string;
  auto_tag?: boolean;
}

export interface CaptureSnippetResponse {
  asset: AssetDTO;
  deduplicated: boolean;
  auto_tags?: string[];
}

export interface UpdateAssetRequest {
  title?: string;
  note?: string;
  summary?: string;
  stage?: AssetStage | string;
  rating?: number;
  source_url?: string;
  language?: string;
  tags?: string[];
  touch_used?: boolean;
}
