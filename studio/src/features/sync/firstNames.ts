/** A new library names its owner and its first workspace before anybody has chosen a language. */
const FIRST: Record<string, string> = { 本地创作者: 'Local creator', 默认工作区: 'First workspace' }

/** Those two names in the language of the page. A name somebody gave stays as it was given. */
export function sayName(name: string | undefined, zh: boolean): string {
  return (!zh && name && FIRST[name]) || name || ''
}
