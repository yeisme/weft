import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { fetchPublicShare, type PublicShareViewResponse } from '../../api/endpoints/shares'
import { useWindowTitle } from '../../app/windowTitle'
import { Button } from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/Skeleton'
import { useI18nStore, type StudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { SharedReader } from './SharedReader'
import './reading.css'

interface Answer {
  attempt: number
  status: number
  /** The code that was sent along. */
  sent: string
  data: PublicShareViewResponse | null
}

const chosen = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** The code of this link, for as long as the tab lives. */
function keepCode(token: string, code: string | null) {
  try {
    if (code === null) sessionStorage.removeItem(`weft-share-code:${token}`)
    else sessionStorage.setItem(`weft-share-code:${token}`, code)
  } catch {
    // Without storage the code is asked for again.
  }
}

function keptCode(token: string) {
  try {
    return sessionStorage.getItem(`weft-share-code:${token}`) ?? ''
  } catch {
    return ''
  }
}

/**
 * Somebody who has never used Weft is spoken to in the language of the share, or else of their browser, and reads in the dark
 * if their computer is dark. Whoever has chosen one of the two in Weft keeps what they chose.
 */
function useVisitorLooks(asked: string | undefined) {
  useEffect(() => {
    if (chosen('weft-studio-locale')) return
    const wanted: StudioLocale = asked === 'zh-CN' || asked === 'en' ? asked : navigator.language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
    const before = useI18nStore.getState().locale
    useI18nStore.setState({ locale: wanted })
    return () => useI18nStore.setState({ locale: before })
  }, [asked])
  useEffect(() => {
    if (chosen('weft-studio-theme') || !window.matchMedia?.('(prefers-color-scheme: dark)').matches) return
    const before = useUIStore.getState().theme
    useUIStore.setState({ theme: 'dark' })
    return () => {
      if (!chosen('weft-studio-theme')) useUIStore.setState({ theme: before })
    }
  }, [])
}

/** Why there is nothing to read, and what can be done about it. */
function reason(status: number, zh: boolean): [string, string] {
  if (status === 410) return zh ? ['这个链接已经失效', '它被收回了，或者已经到期。请向发给你链接的人要一个新的。'] : ['This link no longer works', 'It was taken back or it has run out. Ask whoever sent it for a new one.']
  if (status === 404) return zh ? ['找不到这篇文档', '链接可能少了一截。回到收到它的地方，把整条链接再复制一次。'] : ['There is nothing at this link', 'Part of the address may be missing. Copy the whole link again from where you got it.']
  if (status === 429) return zh ? ['试得太多了', '过一会儿再打开这个链接。'] : ['Too many tries', 'Wait a little, then open the link again.']
  return zh ? ['暂时打不开', '网络或者服务器没有回应。过一会儿再试。'] : ['This cannot be opened just now', 'The network or the server did not answer. Try again in a moment.']
}

export function SharedDocumentPage() {
  const { token = '' } = useParams<{ token: string }>()
  // Another link begins anew: what was typed or kept for one is never sent to the next.
  return <Shared key={token} token={token} />
}

function Shared({ token }: { token: string }) {
  const [code, setCode] = useState(() => keptCode(token))
  const [attempt, setAttempt] = useState(0)
  const [typed, setTyped] = useState('')
  const [answer, setAnswer] = useState<Answer | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const tell = (status: number, data: PublicShareViewResponse | null) => {
      if (!controller.signal.aborted) setAnswer({ attempt, status, sent: code, data })
    }
    void fetchPublicShare(token, code || undefined, controller.signal)
      .then((res) => tell(res.status, res.data ?? null))
      .catch(() => tell(0, null))
    return () => controller.abort()
  }, [attempt, code, token])

  const waiting = answer?.attempt !== attempt
  const data = answer?.data ?? null
  const locked = answer?.status === 401 || Boolean(data?.passcode_required)
  const refused = locked && !waiting && Boolean(answer?.sent)

  useVisitorLooks(data?.share.locale)
  useWindowTitle(locked ? data?.title || undefined : undefined, 2)
  // A code that does not open it is not kept for the next time.
  useEffect(() => {
    if (waiting) return
    if (refused || answer?.status === 404 || answer?.status === 410) keepCode(token, null)
    else if (answer?.status === 200 && answer.sent && !locked) keepCode(token, answer.sent)
  }, [answer, locked, refused, token, waiting])
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'

  if (locked) {
    return (
      <form
        className="weft-door"
        data-testid="share-passcode-gate"
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault()
        }}
        onSubmit={(e) => {
          e.preventDefault()
          const next = typed.trim()
          if (!next || waiting) return
          setCode(next)
          setAttempt((n) => n + 1)
        }}
      >
        <h1>{data?.title || (zh ? '一篇分享的文档' : 'A shared document')}</h1>
        <p>{zh ? '这篇文档要用口令打开。' : 'This document opens with a passcode.'}</p>
        <input type="password" autoFocus autoComplete="off" className="weft-field weft-door-field" data-testid="share-unlock-input"
          maxLength={32} aria-label={zh ? '访问口令' : 'Passcode'} placeholder={zh ? '访问口令' : 'Passcode'} value={typed} onChange={(e) => setTyped(e.target.value)} />
        {refused && <p role="alert">{zh ? '口令不对。看看有没有打错，或者向发给你链接的人确认。' : 'That passcode is not right. Check it for a typo, or ask whoever sent you the link.'}</p>}
        <Button type="submit" variant="primary" size="touch" loading={waiting} data-testid="share-unlock-submit">{zh ? '打开' : 'Open'}</Button>
      </form>
    )
  }

  if (waiting) return <div className="weft-door" role="status"><Skeleton lines={5} /></div>

  if (answer?.status !== 200 || !data) {
    const [title, help] = reason(answer?.status ?? 0, zh)
    return (
      <div className="weft-door" data-testid="share-unavailable-state">
        <h1>{title}</h1>
        <p>{help}</p>
        {![404, 410].includes(answer?.status ?? 0) && <Button variant="primary" size="touch" onClick={() => setAttempt((n) => n + 1)}>{zh ? '再试一次' : 'Try again'}</Button>}
      </div>
    )
  }

  return <SharedReader token={token} data={data} code={answer.sent} />
}
