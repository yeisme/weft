export type AudioEqPreset = 'flat' | 'warm_paper' | 'vocal' | 'late_night' | 'studio'

export interface EqPresetSpec {
  id: AudioEqPreset
  /** [lowShelf 120Hz dB, peaking 1kHz dB, highShelf 6kHz dB] */
  gains: readonly [number, number, number]
}

export const AUDIO_EQ_PRESETS: readonly EqPresetSpec[] = [
  { id: 'flat', gains: [0, 0, 0] },
  { id: 'warm_paper', gains: [3, -1, -2] },
  { id: 'vocal', gains: [-2, 4, 2] },
  { id: 'late_night', gains: [5, -1.5, -3] },
  { id: 'studio', gains: [1.5, 0.5, 2] },
] as const

const EQ_STORAGE_KEY = 'weft-audio-eq-preset'

export function loadSavedEqPreset(): AudioEqPreset {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(EQ_STORAGE_KEY)
      if (AUDIO_EQ_PRESETS.some((p) => p.id === raw)) {
        return raw as AudioEqPreset
      }
    }
  } catch {
    // Ignore storage failures.
  }
  return 'flat'
}

export function saveEqPreset(preset: AudioEqPreset): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(EQ_STORAGE_KEY, preset)
    }
  } catch {
    // Ignore storage failures.
  }
}

interface FilterChain {
  ctx: AudioContext
  low: BiquadFilterNode
  mid: BiquadFilterNode
  high: BiquadFilterNode
}

const chains = new WeakMap<HTMLAudioElement, FilterChain>()
let activePreset: AudioEqPreset = loadSavedEqPreset()

function getAudioContextCtor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as {
    AudioContext?: new () => AudioContext
    webkitAudioContext?: new () => AudioContext
  }
  return w.AudioContext ?? w.webkitAudioContext ?? null
}

function applyGains(chain: FilterChain, preset: AudioEqPreset): void {
  const spec = AUDIO_EQ_PRESETS.find((p) => p.id === preset) ?? AUDIO_EQ_PRESETS[0]
  const [lowGain, midGain, highGain] = spec.gains
  chain.low.gain.value = lowGain
  chain.mid.gain.value = midGain
  chain.high.gain.value = highGain
}

/**
 * Attaches a 3-band WebAudio BiquadFilter chain to an `<audio>` element when supported.
 * Falls back silently in environments without AudioContext (e.g. jsdom).
 *
 * `flat` is a true bypass: no AudioContext is created, so the default listener never pays for a
 * Web Audio graph — and, because `createMediaElementSource` may only be called once per element,
 * the spectrum `AnalyserNode` can still attach to the same element.
 */
export function attachAudioEq(el: HTMLAudioElement | null, preset: AudioEqPreset): boolean {
  activePreset = preset
  if (!el) return false

  let chain = chains.get(el)
  if (!chain) {
    if (preset === 'flat') return true
    const Ctor = getAudioContextCtor()
    if (!Ctor) return false
    try {
      const ctx = new Ctor()
      const source = ctx.createMediaElementSource(el)
      const low = ctx.createBiquadFilter()
      low.type = 'lowshelf'
      low.frequency.value = 120

      const mid = ctx.createBiquadFilter()
      mid.type = 'peaking'
      mid.frequency.value = 1000
      mid.Q.value = 1.0

      const high = ctx.createBiquadFilter()
      high.type = 'highshelf'
      high.frequency.value = 6000

      source.connect(low)
      low.connect(mid)
      mid.connect(high)
      high.connect(ctx.destination)

      chain = { ctx, low, mid, high }
      chains.set(el, chain)
    } catch {
      return false
    }
  }

  try {
    if (chain.ctx.state === 'suspended' && typeof chain.ctx.resume === 'function') {
      void chain.ctx.resume().catch(() => {})
    }
    applyGains(chain, preset)
    return true
  } catch {
    return false
  }
}

export function getActiveEqPreset(): AudioEqPreset {
  return activePreset
}
