import type { DragEvent } from 'react'
import type { AssetDTO, MediaKind } from '../../api/types.gen'

export interface PaperDragSession {
  assets: readonly AssetDTO[]
  label: string
  startX: number
  startY: number
  overTarget: boolean
}

type SessionListener = (session: PaperDragSession | null) => void

let currentSession: PaperDragSession | null = null
let mountedOverlays = 0
const listeners = new Set<SessionListener>()

function emitSession(): void {
  for (const listener of listeners) listener(currentSession)
}

export function registerPaperDragOverlay(): () => void {
  mountedOverlays += 1
  return () => {
    mountedOverlays = Math.max(0, mountedOverlays - 1)
  }
}

export function subscribePaperDragSession(listener: SessionListener): () => void {
  listeners.add(listener)
  listener(currentSession)
  return () => {
    listeners.delete(listener)
  }
}

export function setPaperDragTargetActive(active: boolean): void {
  if (!currentSession || currentSession.overTarget === active) return
  currentSession = { ...currentSession, overTarget: active }
  emitSession()
}

export function endPaperDragSession(): void {
  if (!currentSession) return
  currentSession = null
  emitSession()
}

/** Fan order back → front. The dragged asset is always the upright card on top. */
function rotationsFor(count: number): number[] {
  if (count >= 3) return [-4, 4, 0]
  if (count === 2) return [-4, 0]
  return [0]
}
const MAX_STACK = 3
const SANS_STACK =
  '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "PingFang SC", "Noto Sans SC", sans-serif'
const KIND_LABEL: Record<MediaKind, string> = {
  image: 'IMG', video: 'VID', audio: 'AUD', document: 'DOC', interactive: 'HTML',
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  styles: Partial<CSSStyleDeclaration>,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  Object.assign(node.style, styles)
  return node
}

function text(tag: 'span', styles: Partial<CSSStyleDeclaration>, value: string): HTMLElement {
  const node = el(tag, styles)
  node.textContent = value
  return node
}

/** Reuses the already-decoded tile thumbnail so the snapshot is crisp, else a paper placeholder. */
function buildThumb(asset: AssetDTO, kind: MediaKind): HTMLElement {
  const source = document.querySelector(`[data-testid="asset-tile-${asset.id}"] img`)
  if (source instanceof HTMLImageElement && source.currentSrc) {
    const clone = source.cloneNode(false) as HTMLImageElement
    clone.removeAttribute('class')
    clone.removeAttribute('loading')
    Object.assign(clone.style, {
      width: '100%', height: '100%', objectFit: 'cover', display: 'block', transform: 'none',
    })
    return clone
  }
  const paper = el('div', {
    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
    gap: '4px', width: '100%', height: '100%', background: 'var(--bg-well)', fontFamily: SANS_STACK,
  })
  paper.appendChild(
    text('span', { fontSize: '16px', fontWeight: '600', lineHeight: '18px', color: 'var(--ink)' }, (asset.title || asset.id || '?').slice(0, 1).toUpperCase()),
  )
  paper.appendChild(
    text('span', { fontSize: '10px', fontWeight: '600', letterSpacing: '0.06em', color: 'var(--ink-2)' }, KIND_LABEL[kind] ?? 'DOC'),
  )
  return paper
}

function buildStack(assets: readonly AssetDTO[], count: number): HTMLElement {
  const stack = el('div', { position: 'absolute', inset: '0' })
  const shown = assets.slice(0, MAX_STACK)
  const rotations = rotationsFor(shown.length)
  ;[...shown].reverse().forEach((asset, idx) => {
    const card = el('div', {
      position: 'absolute', left: '18px', top: '16px', width: '96px', height: '72px',
      borderRadius: '10px', overflow: 'hidden', background: 'var(--bg-surface)',
      border: '1px solid var(--line)', boxShadow: 'var(--shadow-float)',
      transformOrigin: '50% 90%', transform: `rotate(${rotations[idx] ?? 0}deg)`,
    })
    card.appendChild(buildThumb(asset, asset.blob?.media_kind ?? 'document'))
    stack.appendChild(card)
  })
  stack.appendChild(
    text(
      'span',
      {
        position: 'absolute', right: '8px', top: '2px', minWidth: '22px', height: '22px',
        padding: '0 6px', boxSizing: 'border-box', borderRadius: '9999px',
        background: 'var(--ink)', color: 'var(--accent-fg)', font: `600 11px/22px ${SANS_STACK}`,
        textAlign: 'center', fontVariantNumeric: 'tabular-nums', boxShadow: 'var(--shadow-card)',
      },
      String(count),
    ),
  )
  return stack
}

/**
 * Stacked paper drag ghost (#15 + Wave 4A Tactile Paper Stack).
 * Drives the spring-physics `PaperDragOverlay` when mounted (hiding the native OS snapshot via
 * opacity 0 while preserving the DOM stack for fallback engines & tests). Returns a disposer.
 */
export function attachDragStackGhost(
  event: DragEvent<HTMLElement>,
  assets: readonly AssetDTO[],
  label: string,
): () => void {
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.setAttribute('aria-label', label)
  Object.assign(host.style, {
    position: 'fixed', left: '-10000px', top: '-10000px', width: '132px', height: '104px',
    pointerEvents: 'none', opacity: mountedOverlays > 0 ? '0' : '1',
  })
  host.appendChild(buildStack(assets, assets.length))
  document.body.appendChild(host)

  if (event.dataTransfer && typeof event.dataTransfer.setDragImage === 'function') {
    try {
      event.dataTransfer.setDragImage(host, 26, 26)
    } catch {
      // Some engines reject off-screen nodes; the native ghost or overlay takes over.
    }
  }

  currentSession = {
    assets: [...assets],
    label,
    startX: event.clientX || 0,
    startY: event.clientY || 0,
    overTarget: false,
  }
  emitSession()

  let disposed = false
  const dispose = () => {
    if (disposed) return
    disposed = true
    window.removeEventListener('dragend', dispose)
    window.removeEventListener('drop', dispose, true)
    window.clearTimeout(safetyTimer)
    host.remove()
    endPaperDragSession()
  }
  window.addEventListener('dragend', dispose)
  window.addEventListener('drop', dispose, true)
  const safetyTimer = window.setTimeout(dispose, 10_000)
  return dispose
}
