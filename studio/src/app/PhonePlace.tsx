import { useLocation } from 'react-router-dom'
import { SlotHost } from '../components/page/Slots'
import { TrashTitle } from '../features/vault/trash/TrashTitle'
import { useI18n } from '../i18n'
import { PlaceTitle } from './PlaceTitle'
import { parseLibraryUrlParams } from './router'
import { useIsMobile } from './useIsMobile'

/** On a phone the top bar is for searching, so the name of a place has a line of its own, with the way back. */
export function PhonePlace() {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const phone = useIsMobile()
  const { pathname, search } = useLocation()
  if (!phone) return null
  if (pathname === '/trash') return <div className="weft-phone-place"><TrashTitle /></div>
  if (pathname !== '/' && pathname !== '/library') return <div className="weft-phone-place"><SlotHost name="name" /></div>
  const url = parseLibraryUrlParams(new URLSearchParams(search))
  const name = url.view === 'unsorted' ? (zh ? '未整理' : 'Unsorted') : url.q ? (zh ? '搜索结果' : 'Search') : url.sort === 'recent' ? t('nav.recent') : ''
  // The library itself is named by the tab bar.
  return url.folder || name ? <div className="weft-phone-place"><PlaceTitle url={url} fallback={name} /></div> : null
}
