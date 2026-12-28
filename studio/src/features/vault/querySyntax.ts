export interface QueryToken {
  raw: string
  field: string
  value: string
  negated: boolean
  isPredicate: boolean
}

const KNOWN_FIELDS = new Set([
  'tag', 'stage', 'type', 'format', 'source', 'folder', 'project',
  'rating', 'qa', 'color', 'aspect', 'shape', 'size', 'added', 'has',
  'title', 'note', 'url', 'lang',
])

const TOKEN_RE = /(-?(?:[a-z]+:(?:"[^"]*"|\S+)|#\S+)|"[^"]*"|\S+)/gi

export function parseQueryTokens(query: string): QueryToken[] {
  const trimmed = query.trim()
  if (!trimmed) return []
  const tokens: QueryToken[] = []
  TOKEN_RE.lastIndex = 0
  let match: RegExpExecArray | null = TOKEN_RE.exec(trimmed)
  while (match !== null) {
    const raw = match[0]
    const negated = raw.startsWith('-') && raw.length > 1
    const body = negated ? raw.slice(1) : raw
    if (body.startsWith('#') && body.length > 1) {
      tokens.push({ raw, field: 'tag', value: body.slice(1), negated, isPredicate: true })
    } else {
      const colonIdx = body.indexOf(':')
      if (colonIdx > 0) {
        const field = body.slice(0, colonIdx).toLowerCase()
        const value = body.slice(colonIdx + 1)
        if (KNOWN_FIELDS.has(field) && value.length > 0) {
          tokens.push({ raw, field, value, negated, isPredicate: true })
          match = TOKEN_RE.exec(trimmed)
          continue
        }
      }
      tokens.push({ raw, field: 'text', value: body, negated, isPredicate: false })
    }
    match = TOKEN_RE.exec(trimmed)
  }
  return tokens
}

export function extractPredicateTokens(query: string): QueryToken[] {
  return parseQueryTokens(query).filter((t) => t.isPredicate)
}

export function removeQueryToken(query: string, rawToRemove: string): string {
  const tokens = parseQueryTokens(query)
  let removed = false
  const next = tokens
    .filter((tok) => {
      if (!removed && tok.raw === rawToRemove) {
        removed = true
        return false
      }
      return true
    })
    .map((tok) => tok.raw)
  return next.join(' ').trim()
}

export function toggleQueryPredicate(query: string, field: string, value: string): string {
  const targetRaw = `${field}:${value}`
  const tokens = parseQueryTokens(query)
  const exists = tokens.some(
    (t) => t.isPredicate && !t.negated && t.field === field && t.value.toLowerCase() === value.toLowerCase(),
  )
  if (exists) {
    return tokens
      .filter(
        (t) =>
          !(t.isPredicate && !t.negated && t.field === field && t.value.toLowerCase() === value.toLowerCase()),
      )
      .map((t) => t.raw)
      .join(' ')
      .trim()
  }
  const withoutSameField =
    field === 'stage' || field === 'type' || field === 'source' || field === 'color' || field === 'rating'
      ? tokens.filter((t) => !(t.isPredicate && !t.negated && t.field === field))
      : tokens
  return [...withoutSameField.map((t) => t.raw), targetRaw].join(' ').trim()
}

export function hasQueryPredicate(query: string, field: string, value: string): boolean {
  return parseQueryTokens(query).some(
    (t) => t.isPredicate && !t.negated && t.field === field && t.value.toLowerCase() === value.toLowerCase(),
  )
}

/** What can be written into the search field besides words, by what it finds. One that ends in a colon still needs a word. */
export const SYNTAX_EXAMPLES: ReadonlyArray<{ expr: string; descEn: string; descZh: string }> = [
  { expr: 'tag:', descEn: 'With this tag', descZh: '带这个标签的' },
  { expr: '-has:tag', descEn: 'Without any tag', descZh: '还没有标签的' },
  { expr: 'stage:spark', descEn: 'Not looked through yet', descZh: '还在收集箱里的' },
  { expr: 'rating:>=4', descEn: 'Four stars or more', descZh: '四星以上的' },
  { expr: 'type:image,video', descEn: 'Pictures and films', descZh: '图片和视频' },
  { expr: 'source:web', descEn: 'Saved from the web', descZh: '从网页存下来的' },
  { expr: 'source:ai_chat', descEn: 'Saved from a talk with an Agent', descZh: '从和 Agent 的对话里存下来的' },
  { expr: 'color:#6AA68D', descEn: 'Close to this colour', descZh: '接近这个颜色的' },
  { expr: 'added:7d', descEn: 'Taken in during the last seven days', descZh: '最近七天收进来的' },
]
