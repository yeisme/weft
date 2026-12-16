export const MAX_SHARE_CONTENT_BYTES = 128 * 1024 * 1024
export const MAX_SHARE_METADATA_BYTES = 1024 * 1024

export async function fetchShareResource(path: string, maxBytes: number, signal?: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetch(path, { cache: 'no-store', redirect: 'error', signal })
  if (!response.ok) throw new Error('Share content unavailable')
  const declaredLength = Number(response.headers.get('content-length') ?? 0)
  if (declaredLength > maxBytes) throw new Error('Share content is too large')
  const bytes = await response.arrayBuffer()
  if (bytes.byteLength > maxBytes) throw new Error('Share content is too large')
  return bytes
}
