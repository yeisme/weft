import type { ErrorCode, ErrorDetail, ErrorEnvelope } from './types.gen'

export class WeftAPIError extends Error {
  readonly status: number
  readonly code: ErrorCode | string
  readonly details?: Record<string, unknown>
  readonly retryable: boolean

  constructor(status: number, detail: ErrorDetail) {
    super(detail.message || detail.code || `HTTP ${status}`)
    this.name = 'WeftAPIError'
    this.status = status
    this.code = detail.code || 'INTERNAL'
    this.details = detail.details
    this.retryable = Boolean(detail.retryable)
  }

  get currentETag(): string | undefined {
    const val = this.details?.current
    return typeof val === 'string' ? val : undefined
  }
}

export function isWeftAPIError(err: unknown): err is WeftAPIError {
  return err instanceof WeftAPIError
}

export function encodePathSegment(segment: string): string {
  return encodeURIComponent(segment)
}

export function encodeRelPath(relPath: string): string {
  return relPath
    .split('/')
    .filter((seg) => seg.length > 0)
    .map((seg) => encodeURIComponent(seg))
    .join('/')
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown
  ifMatch?: string
  idempotencyKey?: string
  token?: string
}

export interface ResponseWithMeta<T> {
  data: T
  etag?: string
  status: number
}

let sessionToken: string | null = null

export function setSessionToken(token: string | null): void {
  sessionToken = token
}

export function getSessionToken(): string | null {
  return sessionToken
}

function buildHeaders(options?: RequestOptions): Headers {
  const headers = new Headers(options?.headers)
  const hasBody = options?.body !== undefined && options?.body !== null
  const isFormData = typeof FormData !== 'undefined' && options?.body instanceof FormData
  const isRawText = typeof options?.body === 'string'

  if (hasBody && !isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', isRawText ? 'text/plain; charset=utf-8' : 'application/json')
  }
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json')
  }
  if (options?.ifMatch) {
    headers.set('If-Match', options.ifMatch)
  }
  if (options?.idempotencyKey) {
    headers.set('Idempotency-Key', options.idempotencyKey)
  }
  const activeToken = options?.token ?? sessionToken
  if (activeToken && !headers.has('X-Weft-Token')) {
    headers.set('X-Weft-Token', activeToken)
  }
  return headers
}

function serializeBody(body: unknown): BodyInit | undefined {
  if (body === undefined || body === null) {
    return undefined
  }
  if (
    typeof body === 'string' ||
    body instanceof Blob ||
    body instanceof ArrayBuffer ||
    (typeof FormData !== 'undefined' && body instanceof FormData)
  ) {
    return body as BodyInit
  }
  return JSON.stringify(body)
}

function decodeErrorDetail(status: number, raw: unknown): ErrorDetail {
  if (raw && typeof raw === 'object') {
    const maybeEnvelope = raw as Partial<ErrorEnvelope>
    if (maybeEnvelope.error && typeof maybeEnvelope.error === 'object') {
      return {
        code: maybeEnvelope.error.code || `HTTP_${status}`,
        message: maybeEnvelope.error.message || `Request failed with status ${status}`,
        details: maybeEnvelope.error.details,
        retryable: Boolean(maybeEnvelope.error.retryable),
      }
    }
    const legacyErr = (raw as { error?: unknown }).error
    if (typeof legacyErr === 'string') {
      return { code: `HTTP_${status}`, message: legacyErr, retryable: status >= 500 }
    }
  }
  return {
    code: status === 412 ? 'REVISION_CONFLICT' : status === 428 ? 'PRECONDITION_REQUIRED' : `HTTP_${status}`,
    message: `Request failed with HTTP ${status}`,
    retryable: status === 409 || status === 503,
  }
}

export async function requestWithMeta<T>(
  path: string,
  options?: RequestOptions,
): Promise<ResponseWithMeta<T>> {
  const { body, ifMatch: _ifMatch, idempotencyKey: _idem, token: _tok, headers: _h, ...rest } =
    options ?? {}

  const mergedHeaders = buildHeaders(options)
  const serializedBody = serializeBody(body)

  const res = await fetch(path, {
    credentials: 'same-origin',
    ...rest,
    headers: mergedHeaders,
    body: serializedBody,
  })

  const etag = res.headers.get('ETag') ?? undefined
  const contentType = res.headers.get('Content-Type') ?? ''

  if (res.status === 204) {
    return { data: undefined as T, etag, status: res.status }
  }

  let parsed: unknown
  if (contentType.includes('application/json')) {
    parsed = await res.json().catch(() => undefined)
  } else {
    const text = await res.text().catch(() => '')
    try {
      parsed = text ? JSON.parse(text) : undefined
    } catch {
      parsed = text
    }
  }

  if (!res.ok) {
    throw new WeftAPIError(res.status, decodeErrorDetail(res.status, parsed))
  }

  return { data: parsed as T, etag, status: res.status }
}

export async function request<T>(path: string, options?: RequestOptions): Promise<T> {
  const { data } = await requestWithMeta<T>(path, options)
  return data
}
