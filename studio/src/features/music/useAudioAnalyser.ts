import { useEffect, useState } from 'react'
import { useIsMobile } from '../../app/useIsMobile'

interface AnalyserBundle {
  ctx: AudioContext
  analyser: AnalyserNode
}

const attachedElements = new WeakMap<HTMLAudioElement, AnalyserBundle>()

let globalAudioEl: HTMLAudioElement | null = null

export function setGlobalAudioElement(el: HTMLAudioElement | null): void {
  globalAudioEl = el
}

export function getGlobalAudioElement(): HTMLAudioElement | null {
  return globalAudioEl
}

/**
 * Desktop-only, gesture-gated Web Audio analyser.
 * NEVER attaches createMediaElementSource on mobile/iOS so lockscreen & background audio never mutes.
 */
export function useAudioAnalyser(playing: boolean): {
  analyser: AnalyserNode | null
  isLive: boolean
} {
  const isMobile = useIsMobile()
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null)

  useEffect(() => {
    if (isMobile || !playing) return
    const el = globalAudioEl
    if (!el || typeof window === 'undefined') return
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return

    let bundle = attachedElements.get(el)
    if (!bundle) {
      try {
        const ctx = new AudioCtx()
        const source = ctx.createMediaElementSource(el)
        const node = ctx.createAnalyser()
        node.fftSize = 1024
        node.smoothingTimeConstant = 0.78
        source.connect(node)
        node.connect(ctx.destination)
        bundle = { ctx, analyser: node }
        attachedElements.set(el, bundle)
      } catch {
        return
      }
    }

    if (bundle.ctx.state === 'suspended') {
      void bundle.ctx.resume().catch(() => undefined)
    }
    const targetAnalyser = bundle.analyser
    queueMicrotask(() => setAnalyser(targetAnalyser))
  }, [isMobile, playing])

  if (isMobile) return { analyser: null, isLive: false }
  return { analyser, isLive: analyser !== null }
}
