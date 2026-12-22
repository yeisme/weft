// Shared Weft local HTTP API client for MV3 background service worker and popup.
// Weft Clipper 2.5: adds 1-click loopback Companion Pairing, optional Native Messaging discovery,
// and Hover Save Overlay settings persistence.

import { detectDefaultLocale, normalizeLocale } from './i18n.js'
import { normalizeTags } from './extractor.js'

export const DEFAULT_ENDPOINT = 'http://127.0.0.1:17788'
export const NATIVE_HOST_NAME = 'com.yeisme.weft'
export const DEFAULT_CLIPPER_SCOPES = ['capture', 'read', 'tag']

const DEFAULT_CONFIG = {
  endpoint: DEFAULT_ENDPOINT,
  token: '',
  pairedClientId: '',
  pairedClientName: '',
  pairedScopes: [],
  locale: '',
  defaultFolderId: '',
  defaultStage: 'spark',
  lastMode: 'page',
  hoverSaveEnabled: false,
  hoverMutedDomains: [],
}

export class WeftClipperError extends Error {
  constructor({ status = 0, code = '', message = '', endpoint = DEFAULT_ENDPOINT, retryable = true }) {
    super(message || (status ? `HTTP ${status}` : 'Network error'))
    this.name = 'WeftClipperError'
    this.status = status
    this.code = code
    this.endpoint = endpoint
    this.retryable = retryable
  }
}

export function normalizeEndpoint(raw) {
  const cleaned = String(raw || '').trim().replace(/\/+$/, '')
  return cleaned || DEFAULT_ENDPOINT
}

export function normalizeDomainName(raw) {
  const str = String(raw || '').trim().toLowerCase()
  if (!str) return ''
  try {
    const withScheme = /^[a-z]+:\/\//i.test(str) ? str : `https://${str}`
    return new URL(withScheme).hostname.replace(/^www\./, '').replace(/\.$/, '')
  } catch {
    return str.replace(/^www\./, '').split(/[/:?#]/)[0].replace(/\.$/, '')
  }
}

export function normalizeMutedDomains(list) {
  if (!Array.isArray(list)) return []
  const seen = new Set()
  const out = []
  for (const item of list) {
    const host = normalizeDomainName(item)
    if (!host || seen.has(host)) continue
    seen.add(host)
    out.push(host)
  }
  return out
}

export function isDomainMutedRule(hostname, mutedDomains) {
  const host = normalizeDomainName(hostname)
  if (!host || !Array.isArray(mutedDomains) || mutedDomains.length === 0) return false
  for (const entry of mutedDomains) {
    const rule = normalizeDomainName(entry)
    if (!rule) continue
    if (host === rule || host.endsWith(`.${rule}`)) return true
  }
  return false
}

export function toggleMutedDomainRules(mutedDomains, hostname) {
  const host = normalizeDomainName(hostname)
  const current = normalizeMutedDomains(mutedDomains)
  if (!host) return current
  if (isDomainMutedRule(host, current)) {
    return current.filter((rule) => !(host === rule || host.endsWith(`.${rule}`)))
  }
  return [...current, host]
}

export async function loadConfig() {
  const stored = await chrome.storage.local.get(DEFAULT_CONFIG)
  return {
    endpoint: normalizeEndpoint(stored.endpoint),
    token: String(stored.token || '').trim(),
    pairedClientId: String(stored.pairedClientId || '').trim(),
    pairedClientName: String(stored.pairedClientName || '').trim(),
    pairedScopes: Array.isArray(stored.pairedScopes) ? stored.pairedScopes.map(String) : [],
    locale: stored.locale ? normalizeLocale(stored.locale) : detectDefaultLocale(),
    defaultFolderId: String(stored.defaultFolderId || '').trim(),
    defaultStage: stored.defaultStage || 'spark',
    lastMode: stored.lastMode || 'page',
    hoverSaveEnabled: Boolean(stored.hoverSaveEnabled),
    hoverMutedDomains: normalizeMutedDomains(stored.hoverMutedDomains),
  }
}

export async function saveConfig(partial) {
  const patch = { ...partial }
  if (patch.endpoint !== undefined) patch.endpoint = normalizeEndpoint(patch.endpoint)
  if (patch.token !== undefined) patch.token = String(patch.token || '').trim()
  if (patch.locale !== undefined) patch.locale = normalizeLocale(patch.locale)
  if (patch.hoverSaveEnabled !== undefined) patch.hoverSaveEnabled = Boolean(patch.hoverSaveEnabled)
  if (patch.hoverMutedDomains !== undefined) {
    patch.hoverMutedDomains = normalizeMutedDomains(patch.hoverMutedDomains)
  }
  await chrome.storage.local.set(patch)
  return loadConfig()
}

function authHeaders(token, extra = {}) {
  const headers = { ...extra }
  if (token) headers['X-Weft-Token'] = token
  return headers
}

async function parseErrorResponse(res, endpoint) {
  let code = ''
  let message = ''
  let retryable = res.status >= 500 || res.status === 429
  const text = await res.text().catch(() => '')
  if (text) {
    try {
      const json = JSON.parse(text)
      if (json?.error && typeof json.error === 'object') {
        code = String(json.error.code || '')
        message = String(json.error.message || '')
        if (typeof json.error.retryable === 'boolean') retryable = json.error.retryable
      } else if (typeof json?.message === 'string') {
        message = json.message
      }
    } catch {
      message = text.slice(0, 240)
    }
  }
  return new WeftClipperError({
    status: res.status,
    code,
    message: message || `HTTP ${res.status}`,
    endpoint,
    retryable,
  })
}

async function requestJson(config, method, path, body, timeoutMs = 12000, fetchImpl = fetch) {
  const endpoint = normalizeEndpoint(config?.endpoint)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const headers = authHeaders(config?.token, body !== undefined ? { 'Content-Type': 'application/json' } : {})
    const res = await fetchImpl(`${endpoint}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    })
    if (!res.ok) throw await parseErrorResponse(res, endpoint)
    return await res.json()
  } catch (err) {
    if (err instanceof WeftClipperError) throw err
    throw new WeftClipperError({
      status: 0,
      code: err?.name === 'AbortError' ? 'timeout' : 'network_error',
      message: err?.message || 'Failed to fetch',
      endpoint,
      retryable: true,
    })
  } finally {
    clearTimeout(timer)
  }
}

export async function probeHealth(endpoint, token = '', fetchImpl = fetch) {
  return requestJson({ endpoint, token }, 'GET', '/api/v1/health', undefined, 4500, fetchImpl)
}

/**
 * Optionally queries the installed `com.yeisme.weft` Native Messaging host
 * to discover a daemon bound to a dynamic loopback port. Fails silently when absent.
 */
export async function discoverEndpointViaNativeHost({
  runtime = typeof chrome !== 'undefined' ? chrome.runtime : null,
  hostName = NATIVE_HOST_NAME,
  timeoutMs = 1200,
} = {}) {
  if (!runtime || typeof runtime.connectNative !== 'function') {
    return { ok: false, reason: 'unavailable' }
  }

  return new Promise((resolve) => {
    let settled = false
    let port = null
    const finish = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        port?.disconnect?.()
      } catch {
        // ignore disconnect failures
      }
      resolve(result)
    }

    const timer = setTimeout(() => finish({ ok: false, reason: 'timeout' }), timeoutMs)

    try {
      port = runtime.connectNative(hostName)
    } catch (err) {
      finish({ ok: false, reason: err?.message || 'connect_failed' })
      return
    }

    if (!port) {
      finish({ ok: false, reason: 'no_port' })
      return
    }

    port.onMessage?.addListener?.((msg) => {
      const endpoint = typeof msg?.endpoint === 'string' ? normalizeEndpoint(msg.endpoint) : ''
      if (endpoint && /^https?:\/\//i.test(endpoint)) {
        finish({
          ok: true,
          endpoint,
          version: typeof msg?.version === 'string' ? msg.version : '',
          via: 'native_host',
        })
      } else {
        finish({ ok: false, reason: 'invalid_response' })
      }
    })

    port.onDisconnect?.addListener?.(() => {
      finish({ ok: false, reason: runtime.lastError?.message || 'disconnected' })
    })

    try {
      port.postMessage?.({ action: 'discover', client: 'weft-clipper' })
    } catch (err) {
      finish({ ok: false, reason: err?.message || 'post_failed' })
    }
  })
}

/**
 * Collects unique candidate loopback endpoints in priority order:
 * 1. Optional Native Messaging host (`com.yeisme.weft`)
 * 2. Saved endpoint
 * 3. Default `http://127.0.0.1:17788`
 * 4. Loopback alias `http://localhost:17788`
 */
export async function collectCandidateEndpoints({
  savedEndpoint = DEFAULT_ENDPOINT,
  nativeDiscover = discoverEndpointViaNativeHost,
} = {}) {
  const candidates = []
  const addCandidate = (ep, via) => {
    const clean = normalizeEndpoint(ep)
    if (!clean || !/^https?:\/\//i.test(clean)) return
    if (candidates.some((c) => c.endpoint === clean)) return
    candidates.push({ endpoint: clean, via })
  }

  try {
    const native = await nativeDiscover()
    if (native?.ok && native.endpoint) {
      addCandidate(native.endpoint, 'native_host')
    }
  } catch {
    // Native messaging is strictly optional.
  }

  addCandidate(savedEndpoint, 'saved')
  addCandidate(DEFAULT_ENDPOINT, 'default')
  addCandidate('http://localhost:17788', 'localhost')
  return candidates
}

/**
 * Probes candidate loopback endpoints via `/api/v1/health`.
 * Note: An unpaired extension Origin receives 403/CORS rejection on `/api/v1/health`
 * while `/api/v1/companion/pair*` remains open for handshake; HTTP 403 is treated as reachable.
 */
export async function probeCandidateEndpoints({
  savedEndpoint = DEFAULT_ENDPOINT,
  token = '',
  nativeDiscover = discoverEndpointViaNativeHost,
  probeFn = probeHealth,
} = {}) {
  const candidates = await collectCandidateEndpoints({ savedEndpoint, nativeDiscover })

  let lastError = null
  for (const cand of candidates) {
    try {
      const health = await probeFn(cand.endpoint, token)
      if (health?.ok) {
        return { ok: true, endpoint: cand.endpoint, health, via: cand.via }
      }
    } catch (err) {
      if (err?.status === 403 || err?.code === 'forbidden_origin') {
        return { ok: true, unpaired: true, endpoint: cand.endpoint, via: cand.via }
      }
      lastError = err
    }
  }

  return {
    ok: false,
    endpoint: candidates[0]?.endpoint || DEFAULT_ENDPOINT,
    error:
      lastError ||
      new WeftClipperError({
        status: 0,
        code: 'network_error',
        message: 'Local Weft daemon not reachable',
        endpoint: normalizeEndpoint(savedEndpoint),
      }),
  }
}

export async function startCompanionPairing(
  endpoint,
  {
    name = 'Weft Clipper',
    kind = 'clipper',
    scopes = DEFAULT_CLIPPER_SCOPES,
  } = {},
  fetchImpl = fetch,
) {
  return requestJson(
    { endpoint, token: '' },
    'POST',
    '/api/v1/companion/pair:start',
    {
      name,
      kind,
      scopes: Array.isArray(scopes) && scopes.length > 0 ? scopes : DEFAULT_CLIPPER_SCOPES,
    },
    8000,
    fetchImpl,
  )
}

export async function pollCompanionPairing(endpoint, challengeId, fetchImpl = fetch) {
  return requestJson(
    { endpoint, token: '' },
    'GET',
    `/api/v1/companion/pair/${encodeURIComponent(challengeId)}`,
    undefined,
    6000,
    fetchImpl,
  )
}

/**
 * Deterministic 1-click pairing handshake state machine:
 * idle -> probing -> awaiting_approval -> approved | denied | expired | claimed | cancelled | error.
 * Injectable timers & transport functions make it 100% unit-testable in Node.
 */
export function createPairingSession({
  savedEndpoint = DEFAULT_ENDPOINT,
  clientName = 'Weft Clipper',
  clientKind = 'clipper',
  scopes = DEFAULT_CLIPPER_SCOPES,
  collectCandidatesFn = collectCandidateEndpoints,
  probeCandidatesFn = null,
  startFn = startCompanionPairing,
  pollFn = pollCompanionPairing,
  sleepFn = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  nowFn = () => Date.now(),
  pollIntervalMs = 1500,
  maxPollAttempts = 90,
  onStateChange = () => {},
} = {}) {
  let cancelled = false
  let state = {
    phase: 'idle', // idle | probing | awaiting_approval | approved | denied | expired | claimed | cancelled | error
    endpoint: normalizeEndpoint(savedEndpoint),
    via: '',
    challengeId: '',
    code: '',
    expiresAt: '',
    remainingSeconds: 0,
    token: '',
    clientId: '',
    client: null,
    error: null,
  }

  const emit = (patch) => {
    state = { ...state, ...patch }
    onStateChange({ ...state })
    return { ...state }
  }

  const computeRemaining = (expiresAtIso) => {
    const expMs = Date.parse(expiresAtIso || '')
    if (!Number.isFinite(expMs)) return 0
    return Math.max(0, Math.ceil((expMs - nowFn()) / 1000))
  }

  return {
    getState() {
      return { ...state }
    },
    cancel() {
      cancelled = true
      if (state.phase === 'probing' || state.phase === 'awaiting_approval') {
        emit({ phase: 'cancelled' })
      }
    },
    async run() {
      cancelled = false
      emit({ phase: 'probing', error: null, token: '', code: '', challengeId: '' })

      // Build ordered endpoint candidates without gating pair:start on /api/v1/health
      // (unpaired chrome-extension:// origins are allowed on /api/v1/companion/pair* only).
      let candidates = []
      if (typeof probeCandidatesFn === 'function') {
        const probed = await probeCandidatesFn({ savedEndpoint })
        if (cancelled) return emit({ phase: 'cancelled' })
        if (probed?.ok && probed.endpoint) {
          candidates.push({ endpoint: normalizeEndpoint(probed.endpoint), via: probed.via || 'probed' })
        } else if (probed?.error?.status === 403 || probed?.error?.code === 'forbidden_origin' || probed?.error?.status === 0) {
          candidates = await collectCandidatesFn({ savedEndpoint })
        } else {
          return emit({
            phase: 'error',
            endpoint: probed?.endpoint || normalizeEndpoint(savedEndpoint),
            error: probed?.error || new WeftClipperError({ status: 0, code: 'network_error', message: 'Weft daemon offline' }),
          })
        }
      } else {
        candidates = await collectCandidatesFn({ savedEndpoint })
      }
      if (cancelled) return emit({ phase: 'cancelled' })
      if (candidates.length === 0) {
        candidates = [{ endpoint: normalizeEndpoint(savedEndpoint), via: 'default' }]
      }

      let endpoint = candidates[0].endpoint
      let via = candidates[0].via || ''
      let challenge = null
      let lastStartErr = null

      for (const cand of candidates) {
        if (cancelled) return emit({ phase: 'cancelled' })
        try {
          challenge = await startFn(cand.endpoint, {
            name: clientName,
            kind: clientKind,
            scopes,
          })
          endpoint = normalizeEndpoint(cand.endpoint)
          via = cand.via || ''
          break
        } catch (err) {
          lastStartErr = err
          // Only fall through to next candidate on transport/reachability errors;
          // if the daemon actively answered with a 4xx validation error, stop early.
          if (err?.status && err.status >= 400 && err.status < 500 && err.status !== 404) {
            endpoint = normalizeEndpoint(cand.endpoint)
            via = cand.via || ''
            break
          }
        }
      }

      if (cancelled) return emit({ phase: 'cancelled' })
      if (!challenge) {
        return emit({
          phase: 'error',
          endpoint,
          via,
          error:
            lastStartErr ||
            new WeftClipperError({
              status: 0,
              code: 'network_error',
              message: 'Local Weft daemon not reachable',
              endpoint,
            }),
        })
      }

      const challengeId = String(challenge?.challenge_id || '').trim()
      const code = String(challenge?.code || '').trim()
      const expiresAt = String(challenge?.expires_at || '')
      if (!challengeId || !code) {
        return emit({
          phase: 'error',
          endpoint,
          error: new WeftClipperError({
            status: 500,
            code: 'invalid_pairing_response',
            message: 'Daemon returned an incomplete pairing challenge',
            endpoint,
          }),
        })
      }

      emit({
        phase: 'awaiting_approval',
        endpoint,
        via,
        challengeId,
        code,
        expiresAt,
        remainingSeconds: computeRemaining(expiresAt),
      })

      let currentExpiresAt = expiresAt
      for (let attempt = 0; attempt < maxPollAttempts; attempt += 1) {
        if (cancelled) return emit({ phase: 'cancelled' })

        await sleepFn(pollIntervalMs)
        if (cancelled) return emit({ phase: 'cancelled' })

        let pollRes
        try {
          pollRes = await pollFn(endpoint, challengeId)
        } catch (err) {
          if (cancelled) return emit({ phase: 'cancelled' })
          if (err?.status === 410 || err?.code === 'expired') {
            return emit({ phase: 'expired', remainingSeconds: 0, error: err })
          }
          if (err?.status === 403 || err?.code === 'denied') {
            return emit({ phase: 'denied', error: err })
          }
          if (err?.status === 404) {
            return emit({ phase: 'expired', remainingSeconds: 0, error: err })
          }
          return emit({ phase: 'error', error: err })
        }

        if (cancelled) return emit({ phase: 'cancelled' })

        if (pollRes?.expires_at) {
          currentExpiresAt = String(pollRes.expires_at)
        }
        const status = String(pollRes?.status || 'pending').toLowerCase()
        if (status === 'approved') {
          const token = String(pollRes?.token || '').trim()
          if (!token) {
            return emit({
              phase: 'error',
              error: new WeftClipperError({
                status: 500,
                code: 'missing_token',
                message: 'Pairing approved without an issued token',
                endpoint,
              }),
            })
          }
          return emit({
            phase: 'approved',
            token,
            clientId: String(pollRes?.client_id || pollRes?.client?.id || '').trim(),
            client: pollRes?.client || null,
            remainingSeconds: 0,
          })
        }

        if (status === 'denied') {
          return emit({ phase: 'denied', remainingSeconds: 0 })
        }
        if (status === 'expired') {
          return emit({ phase: 'expired', remainingSeconds: 0 })
        }
        if (status === 'claimed') {
          return emit({ phase: 'claimed', remainingSeconds: 0 })
        }

        const remaining = computeRemaining(currentExpiresAt)
        if (currentExpiresAt && remaining <= 0) {
          return emit({ phase: 'expired', remainingSeconds: 0 })
        }

        emit({
          phase: 'awaiting_approval',
          expiresAt: currentExpiresAt,
          remainingSeconds: remaining,
        })
      }

      return emit({ phase: 'expired', remainingSeconds: 0 })
    },
  }
}

export async function listFolders(config) {
  const res = await requestJson(config, 'GET', '/api/v1/vault/collections?kind=folder', undefined, 6000)
  return Array.isArray(res?.items) ? res.items : []
}

export async function captureUrl(config, payload) {
  return requestJson(config, 'POST', '/api/v1/capture/url', {
    url: payload.url,
    title: payload.title || '',
    note: payload.note || '',
    html_snapshot: payload.html_snapshot || '',
    excerpt: payload.excerpt || '',
    tags: normalizeTags(payload.tags || []),
    stage: payload.stage || 'spark',
    collection_id: payload.collection_id || '',
    auto_tag: payload.auto_tag !== false,
  })
}

export async function patchAssetSource(config, assetId, { sourceUrl = '', note = '' }) {
  if (!assetId || (!sourceUrl && !note)) return null
  const body = {}
  if (sourceUrl) body.source_url = sourceUrl
  if (note) body.note = note
  try {
    return await requestJson(config, 'PATCH', `/api/v1/vault/assets/${encodeURIComponent(assetId)}`, body, 5000)
  } catch {
    // Non-fatal: the captured markdown already embeds the source URL.
    return null
  }
}

export async function captureThought(config, payload, meta = {}) {
  const res = await requestJson(config, 'POST', '/api/v1/capture/thought', {
    title: payload.title || '',
    content: payload.content || '',
    kind: payload.kind || 'thought',
    source_type: payload.source_type || 'web',
    tool_name: payload.tool_name || 'weft-clipper',
    tags: normalizeTags(payload.tags || []),
    stage: payload.stage || 'spark',
    collection_id: payload.collection_id || '',
    auto_tag: payload.auto_tag !== false,
    auto_summarize: payload.auto_summarize !== false,
  })
  if (res?.asset?.id && (meta.sourceUrl || meta.note)) {
    await patchAssetSource(config, res.asset.id, meta)
  }
  return res
}

export async function captureSnippet(config, payload, meta = {}) {
  const res = await requestJson(config, 'POST', '/api/v1/capture/snippet', {
    title: payload.title || '',
    content: payload.content || '',
    language: payload.language || 'markdown',
    note: payload.note || '',
    tags: normalizeTags(payload.tags || []),
    stage: payload.stage || 'spark',
    collection_id: payload.collection_id || '',
    auto_tag: payload.auto_tag !== false,
  })
  if (res?.asset?.id && meta.sourceUrl) {
    await patchAssetSource(config, res.asset.id, { sourceUrl: meta.sourceUrl })
  }
  return res
}

/**
 * Uploads any binary/text Blob via multipart POST /api/v1/vault/assets:ingest.
 */
export async function ingestAssetFile(config, params) {
  const endpoint = normalizeEndpoint(config?.endpoint)
  const form = new FormData()
  form.append('file', params.blob, params.filename || 'clip.bin')
  if (params.title) form.append('title', params.title)
  if (params.note) form.append('note', params.note)
  if (params.summary) form.append('summary', params.summary)
  if (params.language) form.append('language', params.language)
  if (params.stage) form.append('stage', params.stage)
  if (params.sourceType) form.append('source_type', params.sourceType)
  if (params.sourceUrl) form.append('source_url', params.sourceUrl)
  if (params.sourceLabel) form.append('source_label', params.sourceLabel)
  if (params.collectionId) form.append('collection_id', params.collectionId)
  const tags = normalizeTags(params.tags || [])
  if (tags.length > 0) form.append('tags', tags.join(','))

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20000)
  try {
    const res = await fetch(`${endpoint}/api/v1/vault/assets:ingest`, {
      method: 'POST',
      headers: authHeaders(config?.token),
      body: form,
      signal: controller.signal,
    })
    if (!res.ok) throw await parseErrorResponse(res, endpoint)
    return await res.json()
  } catch (err) {
    if (err instanceof WeftClipperError) throw err
    throw new WeftClipperError({
      status: 0,
      code: err?.name === 'AbortError' ? 'timeout' : 'network_error',
      message: err?.message || 'Failed to fetch',
      endpoint,
      retryable: true,
    })
  } finally {
    clearTimeout(timer)
  }
}

export async function createDesignSystem(config, payload) {
  return requestJson(config, 'POST', '/api/v1/design-systems', {
    name: payload.name,
    category: payload.category || 'web-extracted',
    summary: payload.summary || '',
    source_kind: payload.source_kind || 'url',
    design_md: payload.design_md || '',
    tokens: payload.tokens || undefined,
  })
}

/**
 * Pure-JS data URL to Blob conversion (no extra fetch needed in MV3 service worker).
 */
export function dataUrlToBlob(dataUrl) {
  const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(String(dataUrl || ''))
  if (!match) throw new Error('Invalid data URL')
  const mime = match[1] || 'application/octet-stream'
  const isBase64 = Boolean(match[2])
  const payload = match[3] || ''
  if (!isBase64) {
    return new Blob([decodeURIComponent(payload)], { type: mime })
  }
  const binary = atob(payload)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new Blob([bytes], { type: mime })
}
