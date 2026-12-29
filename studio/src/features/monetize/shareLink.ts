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
