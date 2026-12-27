import type { TranslatorFn } from '../../i18n'

/** How long something took. */
export function took(ms: number, zh: boolean): string {
  if (ms < 1000) return zh ? `${ms} 毫秒` : `${ms} ms`
  if (ms < 59_950) {
    const seconds = (ms / 1000).toFixed(1)
    return zh ? `${seconds} 秒` : `${seconds} s`
  }
  const total = Math.round(ms / 1000)
  const [minutes, rest] = [Math.floor(total / 60), total % 60]
  if (!rest) return zh ? `${minutes} 分钟` : `${minutes} min`
  return zh ? `${minutes} 分 ${rest} 秒` : `${minutes} min ${rest} s`
}

/** Which kind of model answered. Tools that run on this computer alone count as offline. */
export function modeWords(mode: string | undefined, t: TranslatorFn): string {
  if (mode?.startsWith('live_llm')) return t('ai.modeLive')
  return mode === 'offline_fallback' || mode === 'native_tools' ? t('ai.modeOffline') : ''
}
