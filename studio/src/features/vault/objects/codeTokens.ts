import { PAPER_SWATCHES } from '../../../design/swatches'

export type CodeToken = [text: string, kind?: 'k' | 's' | 'n' | 'c' | 'f']

const TOKEN =
  /(\/\/.*|#(?![0-9a-f]{3,8}\b|\w+\s*\().*|--\s.*|\/\*.*?(?:\*\/|$))|("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`(?:[^`\\]|\\.)*`?)|\b(\d[\w.]*)\b|\b([A-Za-z_$][\w$]*)(?=\s*\()|\b([A-Za-z_$][\w$]*)\b/g
const WORDS = new Set(
  ('abstract as async await bool break case catch char class const continue def default defer do else enum export extends extern false final float fn for from func function go if implements import in int interface let long match mod mut new nil none null package pass private public pub return self select short static string struct super switch this throw trait true try type uniform use var varying vec2 vec3 vec4 mat3 mat4 void while with yield').split(' '),
)

/** Colours for one line of code. Enough for a card: it knows words, not grammar. */
export function codeTokens(line: string): CodeToken[] {
  const out: CodeToken[] = []
  let at = 0
  for (const m of line.matchAll(TOKEN)) {
    if (m.index > at) out.push([line.slice(at, m.index)])
    const word = m[4] ?? m[5]
    if (m[1]) out.push([m[0], 'c'])
    else if (m[2]) out.push([m[0], 's'])
    else if (m[3]) out.push([m[0], 'n'])
    else out.push(WORDS.has(word) ? [word, 'k'] : m[4] ? [word, 'f'] : [word])
    at = m.index + m[0].length
  }
  if (at < line.length) out.push([line.slice(at)])
  return out
}

/** Every language keeps its colour, whatever else is on the wall. */
export function languageSwatchHex(language: string): string {
  let hash = 0
  for (const ch of language.toLowerCase()) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return PAPER_SWATCHES[hash % PAPER_SWATCHES.length].hex
}
