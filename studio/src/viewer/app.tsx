import { useCallback, useEffect, useRef, useState } from 'react'
import JSZip from 'jszip'
import { readPack, saveFile, ShareError, type PackView } from './pack'
import { Reader, THEMES, type Locale, type Theme } from './reader'
import { fetchShareResource, MAX_SHARE_CONTENT_BYTES, MAX_SHARE_METADATA_BYTES } from './resources'
import { parseShareSiteEnvelope, type ShareSiteEnvelope } from './siteEnvelope'
import { decryptSealedArchive, parseShareCode } from './viewerCrypto'

/** Why there is nothing to read yet. */
type Problem = 'site' | 'broken' | 'too-large'
type Refusal = '' | 'code' | 'unread' | 'broken'

const stored = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** Sandboxed and file origins may refuse storage; the choice then lasts as long as the page. */
function keep(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Nothing to do: the choice still holds for this visit.
  }
}

/** What the visitor chose here, or in a Studio of the same address, or else what their computer says. Exports carry no setting of the sender. */
const chosenTheme = () => [stored('weft-share-theme'), stored('weft-studio-theme')].find((saved) => THEMES.includes(saved as Theme)) as Theme | undefined
const dark = () => window.matchMedia?.('(prefers-color-scheme: dark)')
export const firstTheme = (): Theme => chosenTheme() ?? (dark()?.matches ? 'dark' : 'light')

function firstLocale(): Locale {
  const saved = stored('weft-share-locale') ?? stored('weft-studio-locale')
  if (saved === 'zh-CN' || saved === 'en') return saved
  return navigator.language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}

function useLooks() {
  const [theme, setTheme] = useState<Theme>(firstTheme)
  const [locale, setLocale] = useState<Locale>(firstLocale)
  useEffect(() => { document.documentElement.dataset.theme = theme }, [theme])
  useEffect(() => { document.documentElement.lang = locale }, [locale])
  useEffect(() => {
    const query = dark()
    if (!query) return
    const follow = () => { if (!chosenTheme()) setTheme(query.matches ? 'dark' : 'light') }
    query.addEventListener('change', follow)
    return () => query.removeEventListener('change', follow)
  }, [])
  return {
    theme, locale,
    chooseTheme: (next: Theme) => { keep('weft-share-theme', next); setTheme(next) },
    chooseLocale: (next: Locale) => { keep('weft-share-locale', next); setLocale(next) },
  }
}

/** A code that came with the link is read once and then taken out of the address, and out of the history. */
export function codeFromAddress() {
  const value = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('c') ?? ''
  if (value) window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
  return value
}

const words = (site: ShareSiteEnvelope | null, locale: Locale, key: 'title' | 'summary') => {
  const teaser = site?.teaser?.[key]
  return (locale === 'en' ? teaser?.en || teaser?.['zh-CN'] : teaser?.['zh-CN'] || teaser?.en) ?? ''
}

export function Viewer({ linked = '' }: { linked?: string }) {
  const { theme, locale, chooseTheme, chooseLocale } = useLooks()
  const zh = locale === 'zh-CN'
  const [site, setSite] = useState<ShareSiteEnvelope | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [opened, setOpened] = useState<{ view: PackView; pack: Blob } | null>(null)
  const [code, setCode] = useState(linked)
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState<Refusal>('')
  const [attempt, setAttempt] = useState(0)
  const tried = useRef(false)
  const sealed = site?.visibility === 'sealed'

  useEffect(() => {
    let live = true
    fetch('./weft/site.json', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('Share metadata unavailable'))))
      .then((value: unknown) => { if (live) setSite(parseShareSiteEnvelope(value)) })
      .catch(() => { if (live) setProblem('site') })
    return () => { live = false }
  }, [attempt])

  useEffect(() => {
    if (!site || sealed) return
    let live = true
    fetchShareResource('./weft/content.weftpack', MAX_SHARE_CONTENT_BYTES)
      .then(async (bytes) => {
        const pack = new Blob([bytes], { type: 'application/zip' })
        const view = await readPack(pack)
        if (live) setOpened({ view, pack })
        else view.release()
      })
      .catch((reason: unknown) => { if (live) setProblem(reason instanceof ShareError && reason.reason === 'too-large' ? 'too-large' : 'broken') })
    return () => { live = false }
  }, [attempt, sealed, site])

  useEffect(() => () => opened?.view.release(), [opened])

  const unlock = useCallback(async (value: string) => {
    if (!value.trim() || !site) return
    setBusy(true)
    setRefusal('')
    try {
      parseShareCode(value)
    } catch {
      setRefusal('code')
      setBusy(false)
      return
    }
    let fetched: ArrayBuffer[]
    try {
      fetched = await Promise.all([
        fetchShareResource('./weft/sealed/keys.json', MAX_SHARE_METADATA_BYTES),
        fetchShareResource('./weft/sealed/content.enc', MAX_SHARE_CONTENT_BYTES),
      ])
    } catch {
      // Not read is not the same as tampered with: the connection may simply have dropped.
      setRefusal('unread')
      setBusy(false)
      return
    }
    try {
      const [keys, content] = fetched
      const sealedZip = new JSZip()
      sealedZip.file('weft/site.json', JSON.stringify(site))
      sealedZip.file('weft/sealed/keys.json', new TextDecoder().decode(keys))
      sealedZip.file('weft/sealed/content.enc', content)
      const pack = await decryptSealedArchive(await sealedZip.generateAsync({ type: 'blob' }), value)
      const view = await readPack(pack)
      setOpened({ view, pack })
      // Whoever was given a code also gets what it opens, to keep and to import.
      saveFile('weft-decrypted.weftpack', pack)
    } catch (reason: unknown) {
      setRefusal(reason instanceof Error && /share code/i.test(reason.message) ? 'code' : 'broken')
    } finally {
      setBusy(false)
    }
  }, [site])

  const secure = window.isSecureContext && Boolean(globalThis.crypto?.subtle)

  // Only a code that came with the link opens it by itself: one that is being typed waits for the button.
  useEffect(() => {
    if (sealed && secure && linked && !tried.current) {
      tried.current = true
      void unlock(linked)
    }
  }, [linked, secure, sealed, unlock])

  // The link with the code may be put into the tab that already asks for it: only the end of the address changes, nothing loads.
  useEffect(() => {
    if (!sealed || !secure || opened) return
    const read = () => {
      const value = codeFromAddress()
      if (!value) return
      setCode(value)
      void unlock(value)
    }
    window.addEventListener('hashchange', read)
    return () => window.removeEventListener('hashchange', read)
  }, [opened, sealed, secure, unlock])

  if (opened && site) {
    return (
      <Reader view={opened.view} locale={locale} onLocale={chooseLocale} theme={theme} onTheme={chooseTheme} sealed={Boolean(sealed)}
        pack={opened.pack} packName={sealed ? 'weft-decrypted.weftpack' : 'weft-share.weftpack'} saved={Boolean(sealed)} />
    )
  }

  if (problem) {
    return (
      <div className="weft-door">
        <h1>{zh ? '打不开这份分享' : 'This share cannot be opened'}</h1>
        <p>
          {problem === 'too-large'
            ? (zh ? '内容超过了浏览器装得下的大小。请向发给你的人要一份小一些的。' : 'It is larger than a browser can hold. Ask whoever sent it for a smaller one.')
            : (zh ? '页面旁边的文件没有读到，可能没有传完整。请向发给你的人要一份新的。' : 'A file that belongs next to this page could not be read; the upload may be incomplete. Ask whoever sent it for a new copy.')}
        </p>
        <button type="button" className="at-ink weft-share-go" onClick={() => { setProblem(null); setAttempt((n) => n + 1) }}>{zh ? '再试一次' : 'Try again'}</button>
      </div>
    )
  }

  if (!site || !sealed) return <div className="weft-door" role="status"><p className="weft-door-wait">{zh ? '正在打开…' : 'Opening…'}</p></div>

  const why = !secure
    ? (zh ? '加密的分享要从 https 网址打开，或者放在本机（localhost）上打开。' : 'A sealed share opens only over https, or on your own computer (localhost).')
    : refusal === 'code'
      ? (zh ? '访问码不对，或者已经被收回了。看看有没有打错，或者向发给你的人确认。' : 'That code does not open it. It may be mistyped or taken back; ask whoever sent you this.')
      : refusal === 'unread'
        ? (zh ? '加密的内容没有读到。看看网络，过一会儿再试。' : 'The locked content could not be read. Check the connection and try again.')
        : refusal === 'broken'
          ? (zh ? '解不开：文件缺了一部分，或者被改过。请向发给你的人要一份新的。' : 'It cannot be unlocked: the files are incomplete or were changed. Ask for a new copy.')
          : ''

  return (
    <form className="weft-door" data-testid="share-passcode-gate" onSubmit={(e) => { e.preventDefault(); void unlock(code) }}>
      <h1>{words(site, locale, 'title') || (zh ? '一份加密的分享' : 'A sealed share')}</h1>
      <p>{words(site, locale, 'summary') || (zh ? '要用访问码打开。访问码只在这个浏览器里用，不会发到别处。' : 'It opens with an access code. The code stays in this browser.')}</p>
      <input autoFocus className="weft-share-field weft-door-field" data-testid="share-unlock-input" autoComplete="off" autoCapitalize="characters" spellCheck={false}
        aria-label={zh ? '访问码' : 'Access code'} placeholder={zh ? '访问码' : 'Access code'} value={code} onChange={(e) => setCode(e.target.value)} />
      {why && <p role="alert">{why}</p>}
      <button type="submit" className="at-ink weft-share-go" disabled={busy || !secure} data-testid="share-unlock-submit">{busy ? (zh ? '正在打开…' : 'Opening…') : (zh ? '打开' : 'Open')}</button>
    </form>
  )
}
