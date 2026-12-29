import { getSessionToken } from '../../api/client'
import type { ClipboardInspection, DeepLinkCapturePayload } from '../../host'
import type { Kept } from './capsuleWords'

export function capsuleAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) }
  const token = getSessionToken()
  if (token) headers['X-Weft-Token'] = token
  return headers
}

export async function postThoughtCapture(
  content: string,
  extra?: { title?: string; tags?: string[]; collectionId?: string },
): Promise<void> {
  const res = await fetch('/api/v1/capture/thought', {
    method: 'POST',
    credentials: 'same-origin',
    headers: capsuleAuthHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify({
      content,
      title: extra?.title,
      tags: extra?.tags,
      collection_id: extra?.collectionId,
      kind: 'thought',
      source_type: 'ai_chat',
      auto_tag: true,
    }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
}

export async function postUrlCapture(
  url: string,
  extra?: { title?: string; tags?: string[]; collectionId?: string },
): Promise<void> {
  const res = await fetch('/api/v1/capture/url', {
    method: 'POST',
    credentials: 'same-origin',
    headers: capsuleAuthHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify({
      url,
      title: extra?.title,
      tags: extra?.tags,
      collection_id: extra?.collectionId,
      auto_tag: true,
    }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
}

export async function postSnippetCapture(
  content: string,
  language = 'text',
  title?: string,
): Promise<void> {
  const res = await fetch('/api/v1/capture/snippet', {
    method: 'POST',
    credentials: 'same-origin',
    headers: capsuleAuthHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify({
      title: title || `${language} snippet`,
      content,
      language,
      auto_tag: true,
    }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
}

export async function saveSmartClipboardItem(
  info: ClipboardInspection,
  onPasteBinary: () => Promise<boolean>,
): Promise<Kept | null> {
  if (info.kind === 'image' || info.kind === 'files') {
    return (await onPasteBinary()) ? 'media' : null
  }
  if (info.kind === 'url' && info.url) {
    await postUrlCapture(info.url)
    return 'url'
  }
  if (info.kind === 'color') {
    const label = info.colorRaw || info.colorHex || info.preview || ''
    await postThoughtCapture(label, {
      title: `Color ${info.colorHex || label}`,
      tags: ['color', 'swatch'],
    })
    return 'swatch'
  }
  if (info.kind === 'code') {
    await postSnippetCapture(info.content || info.preview || '', info.language || 'text')
    return 'snippet'
  }
  if (info.content || info.preview) {
    await postThoughtCapture(info.content || info.preview || '')
    return 'thought'
  }
  return 'nothing'
}

export async function confirmDeepLinkCapture(payload: DeepLinkCapturePayload): Promise<Kept> {
  if (payload.kind === 'url' && payload.url) {
    await postUrlCapture(payload.url, {
      title: payload.title,
      tags: payload.tags,
      collectionId: payload.collectionId,
    })
    return 'url'
  }
  if (payload.text) {
    await postThoughtCapture(payload.text, {
      title: payload.title,
      tags: payload.tags,
      collectionId: payload.collectionId,
    })
    return 'thought'
  }
  return 'nothing'
}
