import type { DesignSystemDTO, TweakFieldDTO } from '../../api/endpoints/prototypes'
import { SetRow } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Input } from '../../components/ui/Input'
import { Switch } from '../../components/ui/Switch'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'

/** The names the starter screens give to what can be tweaked. Any other name is somebody's own and stays as it is. */
const NAMES: Record<string, string> = {
  'corner radius': '圆角', 'card radius': '卡片圆角', 'accent color': '强调色', accent: '强调色', 'highlight color': '强调色', 'signal color': '强调色', headline: '标题',
}
const nameOf = (label: string, zh: boolean) => (zh ? NAMES[label.trim().toLowerCase()] ?? label : label)

export interface TweaksTabProps {
  fields: readonly TweakFieldDTO[]
  values: Record<string, unknown>
  systems: readonly DesignSystemDTO[]
  systemId: string
  /** Something was moved and not saved. */
  changed: boolean
  saving: boolean
  readOnly: boolean
  onSystem: (id: string) => void
  onTweak: (key: string, value: unknown) => void
  onSave: () => void
  onUndo: () => void
}

/** What can be turned without words: the whole design system, and the few things this screen leaves open. One sees it at once. */
export function TweaksTab({ fields, values, systems, systemId, changed, saving, readOnly, onSystem, onTweak, onSave, onUndo }: TweaksTabProps) {
  const t = useProtoPlaybookT()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  return (
    <>
      {systems.length > 0 && (
        <SetRow name={t('proto.fieldDesignSystem')}>
          <CustomSelect dataTestId="proto-workbench-ds-select" ariaLabel={t('proto.fieldDesignSystem')} size="sm" className="w-[164px]" disabled={readOnly} value={systemId} onChange={onSystem} options={systems.map((ds) => ({ value: ds.id, label: ds.name, dotColor: ds.tokens?.colors?.accent ?? ds.tokens?.colors?.primary }))} />
        </SetRow>
      )}
      {fields.map((field) => <Tweak key={field.key} field={field} value={values[field.key] ?? field.default ?? ''} onTweak={onTweak} />)}
      {!fields.length && <p className="weft-part-none">{t('proto.noTweaks')}</p>}
      {changed && (
        <div className="weft-bench-save">
          <p className="weft-bench-fine">{zh ? '还没保存' : 'Not saved yet'}</p>
          <Button variant="ghost" onClick={onUndo}>{zh ? '撤掉' : 'Undo'}</Button>
          {!readOnly && <Button data-testid="proto-save-tweaks-btn" loading={saving} onClick={onSave}>{t('proto.saveTweaks')}</Button>}
        </div>
      )}
    </>
  )
}

function Tweak({ field, value, onTweak }: { field: TweakFieldDTO; value: unknown; onTweak: (key: string, value: unknown) => void }) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const name = nameOf(field.label, zh)
  const set = (next: unknown) => onTweak(field.key, next)
  const words = String(value)
  return (
    <SetRow name={name} testId={`proto-tweak-${field.key}`}>
      {field.kind === 'range' ? (
        <span className="weft-bench-slide">
          <input type="range" aria-label={name} min={field.min ?? 0} max={field.max ?? 100} step={field.step ?? 1} value={Number(value) || 0} onChange={(e) => set(Number(e.target.value))} />
          <output>{words}{field.unit}</output>
        </span>
      ) : field.kind === 'color' ? (
        <label className="weft-bench-color"><input type="color" aria-label={name} value={/^#[0-9a-f]{6}$/i.test(words) ? words : '#18181b'} onChange={(e) => set(e.target.value)} />{words}</label>
      ) : field.kind === 'toggle' ? (
        <Switch checked={value === true || value === 'true'} onCheckedChange={set} ariaLabel={name} />
      ) : field.kind === 'select' && field.options?.length ? (
        <CustomSelect ariaLabel={name} size="sm" className="w-[164px]" value={words} onChange={set} options={field.options.map((option) => ({ value: option, label: option }))} />
      ) : (
        <Input aria-label={name} className="!w-[164px]" value={words} onChange={(e) => set(e.target.value)} />
      )}
    </SetRow>
  )
}
