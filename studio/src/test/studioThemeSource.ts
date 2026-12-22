import { readFileSync } from 'node:fs'

/** Resolve the shared plain-CSS import in place so existing token and cascade contracts stay strict. */
export function studioThemeSource(): string {
  return readFileSync('src/index.css', 'utf8').replace('@import "./styles/paperTokens.css";',
    () => readFileSync('src/styles/paperTokens.css', 'utf8'))
}
