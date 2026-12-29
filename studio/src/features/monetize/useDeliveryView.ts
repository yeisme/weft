import { useSearchParams } from 'react-router-dom'
import { useI18nStore } from '../../i18n'

export type DeliveryView = 'works' | 'sent' | 'publish'

/** The directory, the tabs and links into Deliver all describe the same place. */
export function useDeliveryView() {
  const [params, setParams] = useSearchParams()
  const zh = useI18nStore((s) => s.locale === 'zh-CN')
  const tab = params.get('tab')
  const view: DeliveryView = tab === 'sent' || tab === 'publish' ? tab : 'works'
  const setView = (next: DeliveryView, replace = true) => {
    const now = new URLSearchParams(params)
    if (next === 'works') now.delete('tab')
    else now.set('tab', next)
    setParams(now, { replace })
  }
  const names = {
    works: zh ? '作品' : 'Works',
    sent: zh ? '发出去的' : 'Sent',
    publish: zh ? '发布到网站' : 'Publish',
  }
  return { view, setView, names }
}
