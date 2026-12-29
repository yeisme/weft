import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { issueScreenPreviewCap, type DesignSystemDTO, type PrototypeScreenDTO, type ScreenObservationDTO } from '../../api/endpoints/prototypes'
import type { Device } from './workbenchLayout'

export type PreviewState = 'default' | 'loading' | 'empty' | 'error'

/** An element of the screen that was pressed while notes are written. Where it was pressed is in percent of what is seen. */
export interface PressedElement {
  selector: string
  label: string
  xPct: number
  yPct: number
  outerHTML?: string
  styles?: Record<string, string>
}

interface FrameOptions {
  prototypeId: string
  screen: PrototypeScreenDTO
  system?: DesignSystemDTO
  device: Device
  state: PreviewState
  notes: boolean
  tweaks: Record<string, unknown>
  /** An element to be shown. The number goes up when the same one is asked for again. */
  spot?: { selector: string; seq: number } | null
  onNavigate: (slug: string) => void
  onPress: (element: PressedElement) => void
  /** What the page looks like now that it runs. */
  onSeen: (seen: ScreenObservationDTO) => void
}

function tokenVars(system?: DesignSystemDTO): Record<string, string> {
  const vars: Record<string, string> = {}
  const put = (group: Record<string, string> | undefined, name: (key: string) => string) => {
    for (const [key, value] of Object.entries(group ?? {})) if (value) vars[name(key.replace(/_/g, '-'))] = value
  }
  put(system?.tokens?.colors, (key) => `--ds-${key}`)
  put(system?.tokens?.typography, (key) => `--ds-font-${key.replace(/-font$/, '')}`)
  put(system?.tokens?.shape, (key) => `--ds-${key}`)
  put(system?.tokens?.spacing, (key) => `--ds-space-${key}`)
  return vars
}

/** What was seen, as one line: only something new is worth telling the server. */
const signature = (version: string, o: ScreenObservationDTO) => [
  version, o.device, o.preview_state, o.viewport_width, o.viewport_height, o.scroll_width, o.horizontal_overflow,
  o.runtime_errors?.length ?? 0, o.broken_images?.length ?? 0, o.unlabeled_controls?.length ?? 0, o.contrast_samples?.filter((c) => !c.passes_aa).length ?? 0,
].join('|')

/**
 * The page inside the frame. It runs in a sandbox of its own origin, so everything that is said between the two goes through
 * messages, and both sides show the word they were given for this visit.
 */
export function usePreviewFrame({ prototypeId, screen, system, device, state, notes, tweaks, spot, onNavigate, onPress, onSeen }: FrameOptions) {
  const frame = useRef<HTMLIFrameElement>(null)
  const version = screen.html_blob_sha256 || String(screen.revision)
  // An address is good for one visit, so it is asked for again when the screen has changed. Until it is there the old picture stays.
  const cap = useQuery({
    queryKey: ['prototypes', 'frame', prototypeId, screen.id, version],
    queryFn: () => issueScreenPreviewCap(prototypeId, screen.id),
    placeholderData: (last, query) => (query?.queryKey[3] === screen.id ? last : undefined),
    staleTime: Infinity, gcTime: 0, retry: false,
  })
  const word = cap.data?.bridge_nonce
  const [running, setRunning] = useState('')
  const ready = Boolean(word) && running === word

  const say = useCallback((message: Record<string, unknown>) => {
    if (word) frame.current?.contentWindow?.postMessage({ ...message, nonce: word }, '*')
  }, [word])

  // The colours of the design system come first, then what was tweaked, because both may speak of the same thing.
  const vars = useMemo(() => tokenVars(system), [system])
  const colorMode = system?.tokens?.color_mode || 'light'
  useEffect(() => {
    if (!ready) return
    if (Object.keys(vars).length) say({ type: 'weft:host:apply-tokens', vars, colorMode })
    for (const field of screen.tweaks_schema ?? []) {
      const value = tweaks[field.key] ?? field.default
      if (value !== undefined) say({ type: 'weft:host:set-tweak', key: field.key, value: field.unit ? `${value}${field.unit}` : value, cssVar: field.css_var })
    }
  }, [colorMode, ready, say, screen.tweaks_schema, tweaks, vars])
  useEffect(() => { if (ready) say({ type: 'weft:host:set-state', state }) }, [ready, say, state])
  useEffect(() => { if (ready) say({ type: 'weft:host:inspect', enabled: notes }) }, [notes, ready, say])
  useEffect(() => { if (ready && spot?.selector) say({ type: 'weft:host:highlight-selector', selector: spot.selector }) }, [ready, say, spot])
  useEffect(() => {
    if (!ready) return
    const timer = window.setTimeout(() => say({ type: 'weft:host:observe' }), 240)
    return () => window.clearTimeout(timer)
  }, [device, ready, say])

  // Whoever listens may be a new function with every drawing. The frame is listened to once.
  const hear = useRef({ onNavigate, onPress, onSeen })
  useLayoutEffect(() => { hear.current = { onNavigate, onPress, onSeen } })
  const told = useRef('')
  const again = useRef(0)
  useEffect(() => { again.current = 0 }, [word])
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as Record<string, unknown> | null
      if (!word || !data || event.source !== frame.current?.contentWindow || data.nonce !== word) return
      if (data.type === 'weft:proto:ready') setRunning(word)
      else if (data.type === 'weft:proto:navigate' && typeof data.targetSlug === 'string') hear.current.onNavigate(data.targetSlug)
      else if (data.type === 'weft:proto:observation' && data.observation && typeof data.observation === 'object') {
        const raw = data.observation as ScreenObservationDTO
        if (raw.viewport_width <= 0 || raw.viewport_height <= 0) {
          // Asked before it had a size. It is asked again, twice at most.
          if (again.current++ < 2) window.setTimeout(() => say({ type: 'weft:host:observe' }), 220)
          return
        }
        const seen = { ...raw, device, preview_state: raw.preview_state || state }
        const now = signature(version, seen)
        if (now === told.current) return
        told.current = now
        hear.current.onSeen(seen)
      } else if (data.type === 'weft:proto:pin' && typeof data.selector === 'string') {
        hear.current.onPress({
          selector: data.selector,
          label: typeof data.label === 'string' ? data.label : data.selector,
          xPct: typeof data.xPct === 'number' ? data.xPct : 50,
          yPct: typeof data.yPct === 'number' ? data.yPct : 50,
          outerHTML: typeof data.outerHTML === 'string' ? data.outerHTML : undefined,
          styles: data.styles && typeof data.styles === 'object' ? (data.styles as Record<string, string>) : undefined,
        })
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [device, say, state, version, word])

  return { frame, cap }
}
