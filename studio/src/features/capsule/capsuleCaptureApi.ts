import { getSessionToken } from '../../api/client'
import type { ClipboardInspection, DeepLinkCapturePayload } from '../../host'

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
  onPasteBinary: () => Promise<void>,
): Promise<string> {
  if (info.kind === 'image' || info.kind === 'files') {
    await onPasteBinary()
    return 'Saved clipboard media'
  }
  if (info.kind === 'url' && info.url) {
    await postUrlCapture(info.url)
    return 'Saved URL'
  }
  if (info.kind === 'color') {
    const label = info.colorRaw || info.colorHex || info.preview || ''
    await postThoughtCapture(label, {
      title: `Color ${info.colorHex || label}`,
      tags: ['color', 'swatch'],
    })
    return 'Saved Swatch'
  }
  if (info.kind === 'code') {
    await postSnippetCapture(info.content || info.preview || '', info.language || 'text')
    return 'Saved Snippet'
  }
  if (info.content || info.preview) {
    await postThoughtCapture(info.content || info.preview || '')
    return 'Saved Spark'
  }
  return 'Nothing to save'
}

export async function confirmDeepLinkCapture(payload: DeepLinkCapturePayload): Promise<string> {
  if (payload.kind === 'url' && payload.url) {
    await postUrlCapture(payload.url, {
      title: payload.title,
      tags: payload.tags,
      collectionId: payload.collectionId,
    })
    return 'Saved deep-link URL'
  }
  if (payload.text) {
    await postThoughtCapture(payload.text, {
      title: payload.title,
      tags: payload.tags,
      collectionId: payload.collectionId,
    })
    return 'Saved Spark'
  }
  return 'Nothing to save'
}
