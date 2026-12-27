import { NEW_THINGS, type NewThingId } from '../components/page/newThings'
import { stepThrough } from '../components/page/useArrowFocus'
import { useI18n } from '../i18n'
import { formatShortcutCombo, usePlatformInfo } from './platform'
import '../components/ui/picker.css'

/** Everything that can be made, one to a line, with the keys that lead straight there. */
export function QuickCreateMenu({ onChoose }: { onChoose: (id: NewThingId) => void }) {
  const zh = useI18n().locale === 'zh-CN'
  const { platform } = usePlatformInfo()
  return (
    <div role="group" aria-label={zh ? '新建' : 'New'} className="weft-picker-free" onKeyDown={stepThrough}>
      {NEW_THINGS.map(({ id, name, about, Icon, keys }, i) => (
        <button key={id} type="button" autoFocus={i === 0} className="weft-picker-row" data-testid={`quick-create-action-${id}`} onClick={() => onChoose(id)}>
          <Icon size={17} strokeWidth={1.8} />
          <span><b>{zh ? name.zh : name.en}</b><small>{zh ? about.zh : about.en}</small></span>
          {keys && <i>{formatShortcutCombo(keys, platform)}</i>}
        </button>
      ))}
    </div>
  )
}
