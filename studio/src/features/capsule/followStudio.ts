import { loadInitialLocale, useI18nStore } from '../../i18n'
import { STUDIO_THEMES, useUIStore, type FontPairing, type StudioTheme } from '../../state/ui'

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/**
 * The capsule is a window of its own that lives as long as the app. It takes up the theme, the type and the
 * language chosen in the other window, both when they change and when it is looked at again.
 */
export function followStudio(): () => void {
  const take = () => {
    const ui = useUIStore.getState()
    const theme = stored('weft-studio-theme') as StudioTheme | null
    if (theme && STUDIO_THEMES.includes(theme) && theme !== ui.theme) ui.setTheme(theme)
    const pairing = stored('weft-font-pairing') as FontPairing | null
    if (pairing && (pairing === 'sans' || pairing === 'serif' || pairing === 'system') && pairing !== ui.fontPairing) ui.setFontPairing(pairing)
    const still = stored('weft-reduced-motion')
    if (still !== null && (still === 'true') !== ui.reducedMotion) ui.setReducedMotion(still === 'true')
    const locale = loadInitialLocale()
    if (locale !== useI18nStore.getState().locale) useI18nStore.getState().setLocale(locale)
    document.documentElement.lang = locale
  }
  take()
  window.addEventListener('storage', take)
  window.addEventListener('focus', take)
  document.addEventListener('visibilitychange', take)
  return () => {
    window.removeEventListener('storage', take)
    window.removeEventListener('focus', take)
    document.removeEventListener('visibilitychange', take)
  }
}
