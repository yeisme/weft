import { CustomSelect } from '../../components/ui/CustomSelect'
import { useTemplates, type TemplateKind, type WorkspaceTemplate } from '../../api/endpoints/templates'
import { useI18n } from '../../i18n'
export function TemplatePicker({
  kind,
  value,
  onPick,
}: {
  kind: TemplateKind
  value?: WorkspaceTemplate
  onPick: (t?: WorkspaceTemplate) => void
}) {
  const { data } = useTemplates(kind)
  const zh = useI18n().locale === 'zh-CN'
  const label = zh ? '从模板开始' : 'Start from a template'
  if (!data?.items?.length) return null
  return (
    <div className="grid min-w-0 w-full gap-1">
      <CustomSelect
        ariaLabel={label}
        className="w-full"
        value={value?.id ?? ''}
        onChange={(id) => onPick(data.items.find((t) => t.id === id))}
        options={[
          { value: '', label: label + ' · ' + (zh ? '默认' : 'Default') },
          ...data.items.map((t) => ({ value: t.id, label: t.title })),
        ]}
      />
      {value && <small className="text-[var(--ink-3)]">{value.summary}</small>}
    </div>
  )
}
