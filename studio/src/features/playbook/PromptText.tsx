import type { PromptRecipeDTO, PromptVariableDTO } from '../../api/endpoints/playbook'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { fieldValue, parseTemplate, templateFields, type Values } from './promptTemplate'
import './readingDesk.css'

export function PromptField({
  field,
  value,
  change,
}: {
  field: PromptVariableDTO
  value: string
  change: (text: string) => void
}) {
  const hint = field.default || field.label || field.name
  if (field.options?.length)
    return (
      <span className="pb-choice">
        <CustomSelect
          variant="compact"
          ariaLabel={field.name}
          value={value || field.default || ''}
          placeholder={hint}
          onChange={change}
          options={field.options.map((option) => ({ value: option, label: option }))}
        />
      </span>
    )
  return (
    <label className="pb-blank" data-text={value || hint}>
      <textarea
        rows={1}
        data-testid={'pb-var-input-' + field.name}
        aria-label={field.name}
        placeholder={hint}
        value={value}
        onChange={(e) => change(e.currentTarget.value)}
      />
    </label>
  )
}

/** The prompt as it is written, with every variable as a field in its place. */
export function PromptText({
  card,
  values,
  onChange,
}: {
  card: PromptRecipeDTO
  values: Values
  onChange: (v: Values) => void
}) {
  const fields = templateFields(card.template_body, card.variables)
  return (
    <div className="pb-text min-w-0 whitespace-pre-wrap text-[15px]">
      {parseTemplate(card.template_body).map((p, i) =>
        typeof p === 'string' ? (
          p
        ) : (
          <PromptField
            key={i}
            field={fields.find((f) => f.name === p.name)!}
            value={fieldValue(values, p.name)}
            change={(text) => onChange({ ...values, [p.name]: text })}
          />
        ),
      )}
    </div>
  )
}
