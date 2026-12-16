export function buildShareRecipientLink(siteUrl: string, code: string): string {
  if (!siteUrl.trim() || !code.trim()) return ''
  try {
    const url = new URL(siteUrl.trim())
    const localhost = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]'
    if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && localhost)) || url.username || url.password) return ''
    url.hash = `c=${encodeURIComponent(code)}`
    return url.toString()
  } catch {
    return ''
  }
}

export function rebaseShareRecipientLink(siteUrl: string, existingLink: string): string {
  try {
    const previous = new URL(existingLink)
    const code = new URLSearchParams(previous.hash.slice(1)).get('c')
    return code ? buildShareRecipientLink(siteUrl, code) : ''
  } catch {
    return ''
  }
}
