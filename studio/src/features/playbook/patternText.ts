import type { PatternCardDTO } from '../../api/endpoints/playbook'
import { useI18nStore } from '../../i18n'
import type { useDeskCopy } from '../../i18n/playbookDeskCopy'
const states = ['default', 'empty', 'loading', 'error']

/** The four states everything has, by their names. Others are called what somebody called them. */
export function useStateNames() {
  const zh = useI18nStore((s) => s.locale === 'zh-CN')
  return (key: string) => (zh ? ['默认', '空白', '加载中', '出错'] : ['Default', 'Empty', 'Loading', 'Error'])[states.indexOf(key)] ?? key
}

export function ordered(matrix: Record<string, string>) {
  const rank = (k: string) => (states.includes(k) ? states.indexOf(k) : states.length)
  return Object.keys(matrix).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}

export function patternText(c: PatternCardDTO, t: ReturnType<typeof useDeskCopy>) {
  const matrix = c.states_matrix ?? {}
  const keys = ordered(matrix)
  return [
    '## ' + c.title,
    c.summary,
    c.user_flow?.length && ['### ' + t('steps'), ...c.user_flow.map((v, i) => i + 1 + '. ' + v)].join('\n'),
    keys.length && ['### ' + t('states'), ...keys.map((k) => '- ' + k + ': ' + matrix[k])].join('\n'),
    c.layout_notes_md,
    c.acceptance?.length && ['### ' + t('checks'), ...c.acceptance.map((v) => '- [ ] ' + v)].join('\n'),
    c.tags?.map((tag) => '#' + tag).join(' '),
  ]
    .filter(Boolean)
    .join('\n\n')
}
