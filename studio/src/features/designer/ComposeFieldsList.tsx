import type { InputSpecDTO } from '../../api/types.gen'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import {
  getInputDisplayLabel,
  getInputPlaceholder,
  shouldUseTextarea,
} from './composeHelpers'

interface ComposeFieldsListProps {
  visibleFields: string[]
  inputByName: ReadonlyMap<string, InputSpecDTO>
  savedVars: Record<string, string>
  onChangeVar: (name: string, value: string) => void
}

export function ComposeFieldsList({
  visibleFields,
  inputByName,
  savedVars,
  onChangeVar,
}: ComposeFieldsListProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'

  if (visibleFields.length === 0) {
    return (
      <p className="rounded-2xl bg-[var(--bg-panel)] p-4 text-xs text-[var(--text-secondary)]">
        {t('compose.noInputsHint')}
      </p>
    )
  }

  return (
    <div className="space-y-4">
      {visibleFields.map((name) => {
        const spec = inputByName.get(name)
        const current = savedVars[name] ?? ''
        const label = getInputDisplayLabel(name, spec, locale)
        const missingRequired = Boolean(spec?.required && !current.trim())
        const placeholder = getInputPlaceholder(name, spec, t('compose.enterField'))

        if (spec?.type === 'enum' && spec.enum && spec.enum.length > 0 && spec.enum.length <= 5) {
          return (
            <div key={name} className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                {label}
                {missingRequired && <span className="h-1.5 w-1.5 rounded-full bg-[var(--amber)]" />}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {spec.enum.map((opt) => {
                  const val = String(opt)
                  const active = current === val
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => onChangeVar(name, val)}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                        active
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {val}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        }

        if (spec?.type === 'enum' && spec.enum && spec.enum.length > 5) {
          const opts: CustomSelectOption[] = spec.enum.map((opt) => ({
            value: String(opt),
            label: String(opt),
          }))
          return (
            <div key={name} className="space-y-1.5">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                {label}
                {missingRequired && <span className="h-1.5 w-1.5 rounded-full bg-[var(--amber)]" />}
              </span>
              <CustomSelect
                variant="well"
                value={current}
                options={opts}
                placeholder={t('compose.selectOption')}
                ariaLabel={label}
                onChange={(val) => onChangeVar(name, val)}
                className="w-full"
              />
            </div>
          )
        }

        if (spec?.type === 'boolean') {
          return (
            <div key={name} className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--text-secondary)]">{label}</span>
              <div className="flex items-center gap-1.5">
                {(
                  [
                    ['true', isZh ? '开启' : 'True'],
                    ['false', isZh ? '关闭' : 'False'],
                  ] as const
                ).map(([val, text]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => onChangeVar(name, val)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      current === val
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {text}
                  </button>
                ))}
              </div>
            </div>
          )
        }

        const useTextarea = shouldUseTextarea(name, spec)
        return (
          <div key={name} className="space-y-1.5">
            <label
              htmlFor={`compose-field-${name}`}
              className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]"
            >
              <span>{label}</span>
              {missingRequired && (
                <span
                  title={isZh ? '必填参数' : 'Required'}
                  className="h-1.5 w-1.5 rounded-full bg-[var(--amber)]"
                />
              )}
            </label>
            {useTextarea ? (
              <textarea
                id={`compose-field-${name}`}
                rows={3}
                value={current}
                onChange={(e) => onChangeVar(name, e.target.value)}
                placeholder={placeholder}
                className="weft-well w-full resize-none rounded-2xl px-4 py-3 text-[13px] leading-relaxed placeholder:text-[var(--text-muted)]"
              />
            ) : (
              <input
                id={`compose-field-${name}`}
                type={spec?.type === 'integer' || spec?.type === 'number' ? 'number' : 'text'}
                value={current}
                onChange={(e) => onChangeVar(name, e.target.value)}
                placeholder={placeholder}
                className="weft-well h-11 w-full rounded-2xl px-4 text-[13px] placeholder:text-[var(--text-muted)]"
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
