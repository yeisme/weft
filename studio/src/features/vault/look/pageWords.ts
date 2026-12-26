/** A saved page begins with its name and its address, for whoever opens the file somewhere else. Here both stand above it already. */
export function pageWords(text: string, title: string): string {
  const named = /^\s*#[ \t]+(.+?)[ \t]*(?:\r?\n|$)/.exec(text)
  const rest = named ? text.slice(named[0].length) : text
  const source = /^\s*(?:Source|来源)[ \t]*[:：][ \t]*\S+[ \t]*(?:\r?\n|$)/.exec(rest)
  if (source) return rest.slice(source[0].length).trim()
  return (named && named[1].trim().toLowerCase() === title.trim().toLowerCase() ? rest : text).trim()
}

/** An address as people say it. */
export function shortAddress(raw: string): string {
  try {
    const url = new URL(raw)
    const path = decodeURI(url.pathname).replace(/\/$/, '')
    return url.hostname.replace(/^www\./, '') + path
  } catch {
    return raw
  }
}
