import http from "node:http";
import type {
  AssetDTO,
  AssetStage,
  AssetTagDTO,
  CaptureSnippetRequest,
  CaptureSnippetResponse,
  CaptureThoughtRequest,
  CaptureThoughtResponse,
  CaptureURLRequest,
  CaptureURLResponse,
  CollectionDTO,
  HealthResponse,
  IngestAssetResponse,
  ListAssetsResponse,
  ListCollectionsResponse,
  ResolvedConnection,
  UpdateAssetRequest,
  VaultFacetsResponse,
} from "./types.ts";

export class WeftClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly endpoint: string;
  readonly retryable: boolean;

  constructor(params: {
    status?: number;
    code?: string;
    message?: string;
    endpoint?: string;
    retryable?: boolean;
  }) {
    const status = params.status ?? 0;
    super(params.message || (status ? `HTTP ${status}` : "Unable to reach local Weft daemon"));
    this.name = "WeftClientError";
    this.status = status;
    this.code = params.code ?? "";
    this.endpoint = params.endpoint ?? "";
    this.retryable = params.retryable ?? (status === 0 || status >= 500 || status === 429);
  }
}

export function isDaemonOfflineError(err: unknown): boolean {
  if (err instanceof WeftClientError) {
    return err.status === 0 || err.code === "network_error" || err.code === "timeout";
  }
  return false;
}

export interface ListAssetsParams {
  q?: string;
  color?: string;
  stage?: string;
  type?: string;
  tag?: string;
  collectionId?: string;
  sort?: "newest" | "updated" | "rating" | "title" | "recent";
  cursor?: string;
  limit?: number;
}

export interface IngestBinaryParams {
  buffer: Uint8Array;
  filename: string;
  mimeType: string;
  title?: string;
  note?: string;
  summary?: string;
  stage?: AssetStage | string;
  tags?: string[];
  collectionId?: string;
  sourceType?: string;
  sourceUrl?: string;
  sourceLabel?: string;
}

export interface DownloadedMedia {
  buffer: Uint8Array;
  mimeType: string;
  etag?: string;
}

export interface WeftClientOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function parseErrorPayload(rawText: string, status: number, endpoint: string): WeftClientError {
  let code = "";
  let message = "";
  let retryable = status >= 500 || status === 429;
  if (rawText) {
    try {
      const parsed = JSON.parse(rawText) as {
        error?: { code?: string; message?: string; retryable?: boolean };
        message?: string;
      };
      if (parsed.error && typeof parsed.error === "object") {
        code = String(parsed.error.code ?? "");
        message = String(parsed.error.message ?? "");
        if (typeof parsed.error.retryable === "boolean") retryable = parsed.error.retryable;
      } else if (typeof parsed.message === "string") {
        message = parsed.message;
      }
    } catch {
      message = rawText.slice(0, 240);
    }
  }
  return new WeftClientError({
    status,
    code,
    message: message || `HTTP ${status}`,
    endpoint,
    retryable,
  });
}

function requestOverUnixSocket(
  socketPath: string,
  endpoint: string,
  method: string,
  reqPath: string,
  headers: Record<string, string>,
  body: Buffer | undefined,
  timeoutMs: number,
): Promise<{ status: number; headers: Record<string, string>; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath,
        method,
        path: reqPath,
        headers: body ? { ...headers, "Content-Length": String(body.length) } : headers,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const outHeaders: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (typeof v === "string") outHeaders[k.toLowerCase()] = v;
            else if (Array.isArray(v)) outHeaders[k.toLowerCase()] = v.join(", ");
          }
          resolve({
            status: res.statusCode ?? 0,
            headers: outHeaders,
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    req.on("timeout", () => {
      req.destroy();
      reject(
        new WeftClientError({
          status: 0,
          code: "timeout",
          message: "Request timed out connecting to Weft Unix socket",
          endpoint,
          retryable: true,
        }),
      );
    });
    req.on("error", (err) => {
      reject(
        new WeftClientError({
          status: 0,
          code: "network_error",
          message: err.message || "Failed to connect to Weft Unix socket",
          endpoint,
          retryable: true,
        }),
      );
    });
    if (body) req.write(body);
    req.end();
  });
}

function encodeMultipartFormData(
  fields: Array<[string, string]>,
  file: { name: string; filename: string; mimeType: string; data: Uint8Array },
): { body: Buffer; contentType: string } {
  const boundary = `----WeftRaycastBoundary${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`;
  const chunks: Buffer[] = [];
  const push = (str: string) => chunks.push(Buffer.from(str, "utf8"));

  for (const [key, value] of fields) {
    push(`--${boundary}\r\n`);
    push(`Content-Disposition: form-data; name="${key.replace(/"/g, "")}"\r\n\r\n`);
    push(`${value}\r\n`);
  }

  const safeFilename = file.filename.replace(/["\r\n]/g, "_");
  push(`--${boundary}\r\n`);
  push(`Content-Disposition: form-data; name="${file.name}"; filename="${safeFilename}"\r\n`);
  push(`Content-Type: ${file.mimeType || "application/octet-stream"}\r\n\r\n`);
  chunks.push(Buffer.from(file.data));
  push(`\r\n--${boundary}--\r\n`);

  return {
    body: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

export class WeftClient {
  readonly connection: ResolvedConnection;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(connection: ResolvedConnection, options: WeftClientOptions = {}) {
    this.connection = connection;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? 12000;
  }

  private authHeaders(extra: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = { ...extra };
    if (this.connection.token) {
      headers["X-Weft-Token"] = this.connection.token;
    }
    return headers;
  }

  private async requestRaw(
    method: string,
    reqPath: string,
    options: {
      headers?: Record<string, string>;
      body?: Buffer | Uint8Array | string;
      timeoutMs?: number;
    } = {},
  ): Promise<{ status: number; headers: Record<string, string>; body: Uint8Array }> {
    const timeoutMs = options.timeoutMs ?? this.timeoutMs;
    const headers = this.authHeaders(options.headers);

    if (this.connection.isUnixSocket && this.connection.socketPath) {
      const bodyBuf =
        options.body === undefined
          ? undefined
          : typeof options.body === "string"
            ? Buffer.from(options.body, "utf8")
            : Buffer.from(options.body);
      const res = await requestOverUnixSocket(
        this.connection.socketPath,
        this.connection.endpoint,
        method,
        reqPath,
        headers,
        bodyBuf,
        timeoutMs,
      );
      if (res.status < 200 || res.status >= 300) {
        throw parseErrorPayload(res.body.toString("utf8"), res.status, this.connection.endpoint);
      }
      return res;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const url = `${this.connection.endpoint}${reqPath}`;
    try {
      const fetchBody =
        options.body === undefined
          ? undefined
          : typeof options.body === "string"
            ? options.body
            : Buffer.from(options.body);
      const res = await this.fetchImpl(url, {
        method,
        headers,
        body: fetchBody,
        signal: controller.signal,
      });
      const buf = new Uint8Array(await res.arrayBuffer());
      if (!res.ok) {
        throw parseErrorPayload(Buffer.from(buf).toString("utf8"), res.status, this.connection.endpoint);
      }
      const outHeaders: Record<string, string> = {};
      res.headers.forEach((value, key) => {
        outHeaders[key.toLowerCase()] = value;
      });
      return { status: res.status, headers: outHeaders, body: buf };
    } catch (err) {
      if (err instanceof WeftClientError) throw err;
      const isAbort = err instanceof Error && err.name === "AbortError";
      throw new WeftClientError({
        status: 0,
        code: isAbort ? "timeout" : "network_error",
        message: err instanceof Error ? err.message : "Failed to reach Weft daemon",
        endpoint: this.connection.endpoint,
        retryable: true,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async requestJSON<T>(
    method: string,
    reqPath: string,
    payload?: unknown,
    timeoutMs?: number,
  ): Promise<T> {
    const hasBody = payload !== undefined;
    const res = await this.requestRaw(method, reqPath, {
      headers: hasBody ? { "Content-Type": "application/json" } : {},
      body: hasBody ? JSON.stringify(payload) : undefined,
      timeoutMs,
    });
    const text = Buffer.from(res.body).toString("utf8").trim();
    if (!text) return {} as T;
    return JSON.parse(text) as T;
  }

  async health(): Promise<HealthResponse> {
    return this.requestJSON<HealthResponse>("GET", "/api/v1/health", undefined, 4000);
  }

  async listAssets(params: ListAssetsParams = {}): Promise<ListAssetsResponse> {
    const qs = new URLSearchParams();
    if (params.q?.trim()) qs.set("q", params.q.trim());
    if (params.color?.trim()) qs.set("color", params.color.trim());
    if (params.stage?.trim()) qs.set("stage", params.stage.trim());
    if (params.type?.trim()) qs.set("type", params.type.trim());
    if (params.tag?.trim()) qs.set("tag", params.tag.trim());
    if (params.collectionId?.trim()) qs.set("collection_id", params.collectionId.trim());
    if (params.sort?.trim()) qs.set("sort", params.sort.trim());
    if (params.cursor?.trim()) qs.set("cursor", params.cursor.trim());
    if (params.limit && params.limit > 0) qs.set("limit", String(params.limit));
    const query = qs.toString();
    return this.requestJSON<ListAssetsResponse>(
      "GET",
      query ? `/api/v1/vault/assets?${query}` : "/api/v1/vault/assets",
    );
  }

  async getAsset(id: string): Promise<AssetDTO> {
    return this.requestJSON<AssetDTO>("GET", `/api/v1/vault/assets/${encodeURIComponent(id)}`);
  }

  async getFacets(): Promise<VaultFacetsResponse> {
    return this.requestJSON<VaultFacetsResponse>("GET", "/api/v1/vault/facets");
  }

  async listFolders(): Promise<CollectionDTO[]> {
    const res = await this.requestJSON<ListCollectionsResponse>(
      "GET",
      "/api/v1/vault/collections?kind=folder",
    );
    return Array.isArray(res.items) ? res.items : [];
  }

  async updateAsset(id: string, patch: UpdateAssetRequest): Promise<AssetDTO> {
    return this.requestJSON<AssetDTO>(
      "PATCH",
      `/api/v1/vault/assets/${encodeURIComponent(id)}`,
      patch,
    );
  }

  async updateAssetTags(id: string, tags: string[]): Promise<AssetDTO> {
    return this.updateAsset(id, { tags: normalizeTagList(tags) });
  }

  async captureThought(req: CaptureThoughtRequest): Promise<CaptureThoughtResponse> {
    return this.requestJSON<CaptureThoughtResponse>("POST", "/api/v1/capture/thought", {
      title: req.title ?? "",
      content: req.content,
      kind: req.kind ?? "thought",
      source_type: req.source_type ?? "cli",
      tool_name: req.tool_name ?? "weft-raycast",
      tags: normalizeTagList(req.tags ?? []),
      stage: req.stage ?? "spark",
      collection_id: req.collection_id ?? "",
      auto_tag: req.auto_tag !== false,
      auto_summarize: req.auto_summarize !== false,
    });
  }

  async captureURL(req: CaptureURLRequest): Promise<CaptureURLResponse> {
    return this.requestJSON<CaptureURLResponse>("POST", "/api/v1/capture/url", {
      url: req.url,
      title: req.title ?? "",
      note: req.note ?? "",
      html_snapshot: req.html_snapshot ?? "",
      excerpt: req.excerpt ?? "",
      tags: normalizeTagList(req.tags ?? []),
      stage: req.stage ?? "spark",
      collection_id: req.collection_id ?? "",
      auto_tag: req.auto_tag !== false,
    });
  }

  async captureSnippet(req: CaptureSnippetRequest): Promise<CaptureSnippetResponse> {
    return this.requestJSON<CaptureSnippetResponse>("POST", "/api/v1/capture/snippet", {
      title: req.title,
      content: req.content,
      language: req.language ?? "plaintext",
      mime: req.mime ?? "",
      note: req.note ?? "",
      tags: normalizeTagList(req.tags ?? []),
      stage: req.stage ?? "spark",
      collection_id: req.collection_id ?? "",
      auto_tag: req.auto_tag !== false,
    });
  }

  async ingestBinary(params: IngestBinaryParams): Promise<IngestAssetResponse> {
    const fields: Array<[string, string]> = [];
    if (params.title) fields.push(["title", params.title]);
    if (params.note) fields.push(["note", params.note]);
    if (params.summary) fields.push(["summary", params.summary]);
    if (params.stage) fields.push(["stage", params.stage]);
    if (params.sourceType) fields.push(["source_type", params.sourceType]);
    if (params.sourceUrl) fields.push(["source_url", params.sourceUrl]);
    if (params.sourceLabel) fields.push(["source_label", params.sourceLabel]);
    if (params.collectionId) fields.push(["collection_id", params.collectionId]);
    const tags = normalizeTagList(params.tags ?? []);
    if (tags.length > 0) fields.push(["tags", tags.join(",")]);

    const encoded = encodeMultipartFormData(fields, {
      name: "file",
      filename: params.filename || "clipboard.png",
      mimeType: params.mimeType || "application/octet-stream",
      data: params.buffer,
    });

    const res = await this.requestRaw("POST", "/api/v1/vault/assets:ingest", {
      headers: { "Content-Type": encoded.contentType },
      body: encoded.body,
      timeoutMs: 25000,
    });
    return JSON.parse(Buffer.from(res.body).toString("utf8")) as IngestAssetResponse;
  }

  async downloadAssetContent(
    assetId: string,
    variant?: "thumb256" | "preview1024",
  ): Promise<DownloadedMedia> {
    const suffix = variant ? `?variant=${encodeURIComponent(variant)}` : "";
    const res = await this.requestRaw(
      "GET",
      `/api/v1/vault/assets/${encodeURIComponent(assetId)}/content${suffix}`,
      { timeoutMs: 20000 },
    );
    return {
      buffer: res.body,
      mimeType: (res.headers["content-type"] || "application/octet-stream").split(";")[0].trim(),
      etag: res.headers["etag"],
    };
  }
}

export function formatAssetTags(tags: AssetTagDTO[] | undefined): string[] {
  if (!Array.isArray(tags)) return [];
  const out: string[] = [];
  for (const t of tags) {
    if (!t?.value) continue;
    out.push(!t.ns || t.ns === "tag" ? t.value : `${t.ns}:${t.value}`);
  }
  return out;
}

export function normalizeTagList(raw: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    const cleaned = entry.trim().replace(/^#+/, "").toLowerCase();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
  }
  return out;
}

export function parseTagCSV(input: string): string[] {
  return normalizeTagList(input.split(/[,，\n]+/));
}

export function normalizeHexColor(raw: string): string | null {
  const trimmed = raw.trim();
  const short = /^#?([0-9a-fA-F]{3})$/.exec(trimmed);
  if (short) {
    const [r, g, b] = short[1].split("");
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  const full = /^#?([0-9a-fA-F]{6})$/.exec(trimmed);
  if (full) {
    return `#${full[1]}`.toUpperCase();
  }
  return null;
}

export type ClipboardTextKind = "url" | "color" | "code" | "text";

export function detectClipboardKind(text: string): ClipboardTextKind {
  const trimmed = text.trim();
  if (!trimmed) return "text";
  if (/^https?:\/\/\S+$/i.test(trimmed)) return "url";
  if (normalizeHexColor(trimmed) || /^oklch\(\s*[\d.]+%?\s+[\d.]+\s+[\d.]+\s*(?:\/\s*[\d.]+%?)?\s*\)$/i.test(trimmed)) {
    return "color";
  }
  const lines = trimmed.split(/\r?\n/);
  if (
    lines.length >= 2 &&
    (/^#!\/[\w/]+/.test(trimmed) ||
      /(?:^|\s)(?:function|const|let|var|import|export|class|interface|type|func|package|def|return|SELECT|CREATE TABLE)\b/.test(
        trimmed,
      ))
  ) {
    return "code";
  }
  if (/^```[\s\S]+```$/.test(trimmed)) return "code";
  return "text";
}

export function buildColorQuery(colorToken: string, extraQuery = ""): { color?: string; q?: string } {
  const cleanColor = colorToken.trim();
  const normalizedHex = normalizeHexColor(cleanColor);
  const color = normalizedHex ?? (cleanColor || undefined);
  const q = extraQuery.trim() || undefined;
  return { color, q };
}

export function inferExtFromMime(mimeType: string): string {
  const m = mimeType.toLowerCase();
  if (m.includes("png")) return "png";
  if (m.includes("jpeg") || m.includes("jpg")) return "jpg";
  if (m.includes("webp")) return "webp";
  if (m.includes("gif")) return "gif";
  if (m.includes("svg")) return "svg";
  if (m.includes("avif")) return "avif";
  if (m.includes("pdf")) return "pdf";
  return "bin";
}
