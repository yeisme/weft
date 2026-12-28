import type { PromptVariableDTO } from '../../api/endpoints/playbook'
import { parseTemplate, templateFields } from './promptTemplate'
import './readingDesk.css'

/** The words of a prompt with its gaps, as somebody would read it out. */
export function Template({ body, variables }: { body: string; variables?: PromptVariableDTO[] }) {
  const names = new Map(templateFields(body, variables).map((field) => [field.name, field.label || field.name]))
  return <p className="weft-record-words pb-template">{parseTemplate(body).map((part, i) => (typeof part === 'string' ? part : <mark key={i}>{names.get(part.name)}</mark>))}</p>
}
