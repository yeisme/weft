import type { AgentProviderKind } from '../../api/types.gen'
import type { TranslationKey } from '../../i18n'

export const PROVIDER_KINDS: readonly { value: AgentProviderKind; key: TranslationKey }[] = [
  { value: 'openai', key: 'ai.providerKindOpenai' },
  { value: 'anthropic', key: 'ai.providerKindAnthropic' },
  { value: 'gemini', key: 'ai.providerKindGemini' },
  { value: 'openai_compatible', key: 'ai.providerKindCompat' },
]
