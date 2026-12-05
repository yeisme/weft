import type {
  AuthoringCommandDTO,
  InputSensitivity,
  InputSpecDTO,
  InputType,
} from '../../api/types.gen'

export const LEGAL_INPUT_TYPES: readonly InputType[] = [
  'string',
  'integer',
  'number',
  'boolean',
  'enum',
] as const

export interface ContractInputDraft {
  name: string
  type: InputType
  required: boolean
  sensitivity: InputSensitivity
  defaultText: string
  examplesText: string
  enumText: string
  regex: string
  min: string
  max: string
  minLength: string
  maxLength: string
  labelEn: string
  labelZh: string
  descriptionEn: string
  descriptionZh: string
}

export function isLegalInputType(value: string): value is InputType {
  return (LEGAL_INPUT_TYPES as readonly string[]).includes(value)
}

export function isSensitiveSpec(spec: InputSpecDTO): boolean {
  return Boolean(spec.sensitive) || spec.sensitivity === 'sensitive'
}

export function toInputDraft(spec: InputSpecDTO): ContractInputDraft {
  const sensitive = isSensitiveSpec(spec)
  return {
    name: spec.name,
    type: isLegalInputType(spec.type) ? spec.type : 'string',
    required: Boolean(spec.required),
    sensitivity: sensitive ? 'sensitive' : 'public',
    defaultText:
      !sensitive && spec.default !== undefined && spec.default !== null
        ? String(spec.default)
        : '',
    examplesText: !sensitive && spec.examples ? spec.examples.map(String).join(', ') : '',
    enumText: !sensitive && spec.enum ? spec.enum.map(String).join(', ') : '',
    regex: spec.regex ?? '',
    min: spec.min !== undefined ? String(spec.min) : '',
    max: spec.max !== undefined ? String(spec.max) : '',
    minLength: spec.min_length !== undefined ? String(spec.min_length) : '',
    maxLength: spec.max_length !== undefined ? String(spec.max_length) : '',
    labelEn: spec.labels?.en ?? '',
    labelZh: spec.labels?.['zh-CN'] ?? '',
    descriptionEn: spec.descriptions?.en ?? '',
    descriptionZh: spec.descriptions?.['zh-CN'] ?? '',
  }
}

export function createEmptyInputDraft(name = ''): ContractInputDraft {
  return {
    name,
    type: 'string',
    required: true,
    sensitivity: 'public',
    defaultText: '',
    examplesText: '',
    enumText: '',
    regex: '',
    min: '',
    max: '',
    minLength: '',
    maxLength: '',
    labelEn: '',
    labelZh: '',
    descriptionEn: '',
    descriptionZh: '',
  }
}

export function parseCSVList(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

export interface InputValidationResult {
  valid: boolean
  errors: string[]
}

const INPUT_NAME_RE = /^[A-Za-z_][A-Za-z0-9_.-]*$/

export function validateInputDraft(draft: ContractInputDraft): InputValidationResult {
  const errors: string[] = []
  const trimmedName = draft.name.trim()

  if (!trimmedName) {
    errors.push('Input name is required.')
  } else if (!INPUT_NAME_RE.test(trimmedName)) {
    errors.push('Input name must start with a letter or underscore and use ASCII identifier characters.')
  }

  if (!isLegalInputType(draft.type)) {
    errors.push(
      `Illegal type "${draft.type}". Only string, integer, number, boolean, and enum are permitted.`,
    )
  }

  // Strict authoring.md:40 policy guard: sensitive inputs cannot declare default, examples, or enum.
  if (draft.sensitivity === 'sensitive') {
    if (draft.defaultText.trim()) {
      errors.push('Sensitive inputs must not declare a default value.')
    }
    if (parseCSVList(draft.examplesText).length > 0) {
      errors.push('Sensitive inputs must not declare examples.')
    }
    if (parseCSVList(draft.enumText).length > 0 || draft.type === 'enum') {
      errors.push('Sensitive inputs must not declare enum values.')
    }
  } else if (draft.type === 'enum' && parseCSVList(draft.enumText).length === 0) {
    errors.push('Enum inputs require at least one allowed enum value.')
  }

  if (draft.min.trim() && Number.isNaN(Number(draft.min))) {
    errors.push('Min constraint must be a valid number.')
  }
  if (draft.max.trim() && Number.isNaN(Number(draft.max))) {
    errors.push('Max constraint must be a valid number.')
  }
  if (draft.minLength.trim() && !Number.isInteger(Number(draft.minLength))) {
    errors.push('Min length must be an integer.')
  }
  if (draft.maxLength.trim() && !Number.isInteger(Number(draft.maxLength))) {
    errors.push('Max length must be an integer.')
  }

  return { valid: errors.length === 0, errors }
}

/**
 * Normalizes a draft when toggling sensitivity to "sensitive": clears default, examples, enum,
 * and downgrades enum type to string so sensitive values can never leak into contract JSON.
 */
export function applySensitivityPolicy(
  draft: ContractInputDraft,
  sensitivity: InputSensitivity,
): ContractInputDraft {
  if (sensitivity === 'sensitive') {
    return {
      ...draft,
      sensitivity: 'sensitive',
      type: draft.type === 'enum' ? 'string' : draft.type,
      defaultText: '',
      examplesText: '',
      enumText: '',
    }
  }
  return { ...draft, sensitivity: 'public' }
}

export function buildContractInputSetCommand(
  role: string,
  locale: string,
  draft: ContractInputDraft,
): AuthoringCommandDTO {
  const args: Record<string, unknown> = {
    role,
    locale,
    name: draft.name.trim(),
    type: draft.type,
    required: draft.required,
    sensitivity: draft.sensitivity,
  }

  if (draft.sensitivity !== 'sensitive') {
    if (draft.defaultText.trim()) args.default = draft.defaultText.trim()
    const examples = parseCSVList(draft.examplesText)
    if (examples.length > 0) args.examples = examples
    const enums = parseCSVList(draft.enumText)
    if (enums.length > 0) args.enum = enums
  }

  if (draft.regex.trim()) args.regex = draft.regex.trim()
  if (draft.min.trim()) args.min = Number(draft.min)
  if (draft.max.trim()) args.max = Number(draft.max)
  if (draft.minLength.trim()) args.min_length = Number(draft.minLength)
  if (draft.maxLength.trim()) args.max_length = Number(draft.maxLength)
  if (draft.labelEn.trim()) args.label_en = draft.labelEn.trim()
  if (draft.labelZh.trim()) args.label_zh_cn = draft.labelZh.trim()
  if (draft.descriptionEn.trim()) args.description_en = draft.descriptionEn.trim()
  if (draft.descriptionZh.trim()) args.description_zh_cn = draft.descriptionZh.trim()

  return { op: 'contract.input.set', args }
}

export function buildContractInputRemoveCommand(
  role: string,
  locale: string,
  name: string,
): AuthoringCommandDTO {
  return {
    op: 'contract.input.remove',
    args: { role, locale, name },
  }
}

export function buildContractRefreshCommand(role: string, locale: string): AuthoringCommandDTO {
  return {
    op: 'contract.refresh',
    args: { role, locale },
  }
}
