import type { CreateTasteKind } from './RuleModal'

/** The three sorts of rules, in the order in which TASTE.md has them. */
export const TASTE_KINDS: readonly { id: CreateTasteKind; zh: string; en: string; noteZh: string; noteEn: string }[] = [
  { id: 'prefer', zh: '偏好', en: 'Prefer', noteZh: '有得选的时候，选这个。', noteEn: 'Where there is a choice, choose this.' },
  { id: 'avoid', zh: '避免', en: 'Avoid', noteZh: '哪儿都不要出现。', noteEn: 'Not to be seen anywhere.' },
  { id: 'craft', zh: '制作规范', en: 'Craft', noteZh: '每次都照着做。', noteEn: 'Done every time.' },
]
