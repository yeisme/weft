/** Where a page is from, without the part nobody says. */
export function extractDomain(url?: string, fallback?: string): string {
  if (url) {
    try {
      return new URL(url).hostname.replace(/^www\./, '')
    } catch {
      // fall through
    }
  }
  return fallback || 'web'
}
