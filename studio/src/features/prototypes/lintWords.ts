import type { CritiqueIssueDTO } from '../../api/endpoints/prototypes'
import type { DesignLintIssueDTO } from '../../api/endpoints/v3Interop'

/**
 * What is wrong, in one plain sentence, and what would help. The daemon answers with the name of a rule and a sentence in
 * English for developers; the numbers in it come along separately, and here they are put into words. A rule that is not known
 * here speaks with the daemon's own sentence.
 */
export interface FindingWords {
  title: string
  help?: string
}

type Pair = readonly [zh: string, en: string]
type Facts = Record<string, unknown>
const n = (facts: Facts, key: string) => (typeof facts[key] === 'number' ? (facts[key] as number) : undefined)
const s = (facts: Facts, key: string) => (typeof facts[key] === 'string' ? (facts[key] as string) : undefined)
const list = (facts: Facts, key: string) => (Array.isArray(facts[key]) ? (facts[key] as unknown[]).map(String) : [])
const plural = (count: number | undefined, one: string, many: string) => (count === 1 ? `One ${one}` : `${count ?? 'Some'} ${many}`)

const RULES: Record<string, (facts: Facts) => readonly [title: Pair, help?: Pair]> = {
  'antislop.purple_glow': () => [['有紫色的渐变或发光', 'A purple gradient or glow'], ['一眼就像模板。换成设计系统里的底色', 'It looks like a template. Use a ground of the design system']],
  'antislop.rounded_card_wall': (f) => [[`${n(f, 'card_count') ?? '很多'} 张大圆角卡片挤在一起`, `${n(f, 'card_count') ?? 'Many'} rounded cards, all alike`], ['有些改成列表，或者只留一个重点', 'Turn some into a list, or keep one in focus']],
  'antislop.three_card_row': () => [['三张一样的卡片并排', 'Three equal cards side by side'], ['让其中一张更大，或者换个排法', 'Make one of them larger, or lay them out another way']],
  'antislop.lorem_placeholder': (f) => [[`还留着占位文字${s(f, 'match') ? `「${s(f, 'match')}」` : ''}`, `Placeholder text is still there${s(f, 'match') ? `: “${s(f, 'match')}”` : ''}`], ['写上真的内容', 'Write the real words']],
  'antislop.emoji_chrome': (f) => [[`按钮或标题里有表情 ${s(f, 'emoji') ?? ''}`.trim(), `An emoji in a button or a heading ${s(f, 'emoji') ?? ''}`.trim()], ['去掉，或者换成图标', 'Leave it out, or use an icon']],
  'a11y.wcag_contrast': (f) => [[`文字和底色太接近${n(f, 'ratio') ? `，只有 ${n(f, 'ratio')!.toFixed(1)}:1` : ''}`, `Text is too close to its ground${n(f, 'ratio') ? `: ${n(f, 'ratio')!.toFixed(1)}:1` : ''}`], ['看得清要 4.5:1 以上', 'To be read it needs 4.5:1']],
  'a11y.unlabeled_control': (f) => [[`${n(f, 'count') ?? '有些'} 个按钮没有名字`, plural(n(f, 'count'), 'button without a name', 'buttons without a name')], ['读屏软件念不出它是做什么的', 'A screen reader cannot say what they do']],
  'a11y.missing_alt': (f) => [[`${n(f, 'count') ?? '有些'} 张图没有说明`, plural(n(f, 'count'), 'picture without a description', 'pictures without a description')], ['看不见图的人不知道那是什么', 'Whoever cannot see them does not know what they show']],
  'a11y.small_touch_target': (f) => [[`有按钮只有 ${n(f, 'px') ?? '几'}px，手指点不准`, `A button of only ${n(f, 'px') ?? 'a few'}px, hard to hit with a finger`], ['至少做到 36px', 'Make it 36px at least']],
  'a11y.missing_viewport': () => [['手机上打开会缩得很小', 'Phones will show it tiny'], ['head 里少了一行 viewport', 'The viewport line is missing in the head']],
  'typography.cjk_orphan_punctuation': () => [['有标点落在行首', 'A line begins with punctuation'], ['去掉它前面的换行', 'Remove the break before it']],
  'typography.font_fallback': (f) => [['有字体没写后备', 'A font has nothing to fall back on'], s(f, 'font_family') ? [`没装 ${s(f, 'font_family')} 的电脑上会变成别的字`, `Without ${s(f, 'font_family')} a computer picks any other`] : undefined],
  'typography.tiny_body_text': (f) => [[`有 ${n(f, 'font_size_px') ?? '很小'}px 的小字`, `Text of ${n(f, 'font_size_px') ?? 'a few'}px`], ['12px 以下很难读', 'Below 12px it is hard to read']],
  'layout.horizontal_overflow': (f) => [['内容比屏幕宽，会左右滚动', 'It is wider than the screen'], n(f, 'scroll_width') ? [`内容 ${n(f, 'scroll_width')}px，屏幕 ${n(f, 'viewport_width')}px`, `${n(f, 'scroll_width')}px on a screen of ${n(f, 'viewport_width')}px`] : undefined],
  'layout.excessive_nesting': (f) => [[`一层套一层，套了 ${n(f, 'max_depth') ?? '很多'} 层`, `Nested ${n(f, 'max_depth') ?? 'many'} levels deep`], ['超过 12 层，以后不好改', 'Beyond 12 it is hard to change later']],
  'layout.mixed_sibling_radius': (f) => [[`圆角有 ${list(f, 'distinct_radii_px').length || '好几'} 种大小`, `${list(f, 'distinct_radii_px').length || 'Several'} different corners`], [`${list(f, 'distinct_radii_px').join('、')}${list(f, 'distinct_radii_px').length ? 'px，' : ''}统一成设计系统里的`, `${list(f, 'distinct_radii_px').join(', ')}${list(f, 'distinct_radii_px').length ? 'px. ' : ''}Use the one of the design system`]],
  'brand.off_palette_hex': (f) => [[`${list(f, 'off_palette_hex').length || '有些'} 个颜色不在设计系统里`, plural(list(f, 'off_palette_hex').length || undefined, 'colour outside the design system', 'colours outside the design system')]],
  'states.missing_empty_error': (f) => {
    const missing = list(f, 'missing_states')
    const zh = missing.map((state) => ({ empty: '空的', error: '出错' })[state] ?? state).join('和') || '空的和出错'
    return [[`没有做${zh}时的样子`, `Nothing shows when it is ${missing.map((state) => ({ empty: 'empty', error: 'failing' })[state] ?? state).join(' or ') || 'empty or failing'}`], ['在上面切到那个状态，会看到和平常一样的页面', 'Switch to that state above and the page looks as always']]
  },
}

export function lintWords(issue: DesignLintIssueDTO, zh: boolean): FindingWords {
  const known = RULES[issue.rule_id]?.(issue.evidence ?? {})
  if (!known || issue.channel === 'advisory') return { title: issue.message, help: issue.autofix?.summary }
  const at = zh ? 0 : 1
  return { title: known[0][at], help: known[1]?.[at] }
}

/** The colours a finding is about, to be shown beside it. */
export const lintColors = (issue: DesignLintIssueDTO) => [...list(issue.evidence ?? {}, 'off_palette_hex'), ...['fg', 'bg'].map((key) => s(issue.evidence ?? {}, key) ?? '')].filter((color) => /^(?:#[0-9a-f]{3,8}|rgba?\([\d\s.,%/]+\))$/i.test(color)).slice(0, 6)

/** What the page itself showed while it ran. These sentences carry their facts inside. */
const SEEN: readonly [RegExp, (m: RegExpExecArray) => readonly [Pair, Pair?]][] = [
  [/^Live runtime [\w-]+: ([\s\S]*?) \(line (\d+)\)$/, (m) => [['脚本出错了', 'A script failed'], [m[1], m[1]]]],
  [/^Broken image rendered \((.*?)\):/, (m) => [['有张图显示不出来', 'A picture does not show'], [m[1], m[1]]]],
  [/^Interactive navigation target "(.*?)" does not match/, (m) => [['有个按钮点了去不了', 'A button leads nowhere'], [`它要去「${m[1]}」，但没有这个界面`, `It leads to “${m[1]}”, and there is no such screen`]]],
  [/^(\d+) external <script/, () => [['用到了别的网站的脚本，已经拦下', 'It uses scripts from other sites, and they were stopped'], ['写进页面里才能跑', 'Only what is written into the page runs']]],
  [/^(\d+) external stylesheet/, () => [['用到了别的网站的样式，已经拦下', 'It uses styles from other sites, and they were stopped'], ['换成设计系统里的颜色和圆角', 'Use the colours and corners of the design system']]],
  [/^Screen does not reference any --ds-\*/, () => [['没有用到设计系统', 'It does not use the design system'], ['换一套设计时它不会跟着变', 'It stays the same when you switch to another one']]],
  [/^Missing top-level <h1>/, () => [['没有大标题', 'There is no main heading'], ['读屏软件不知道这页叫什么', 'A screen reader does not know what the page is called']]],
]

export function seenWords(issue: CritiqueIssueDTO, zh: boolean): FindingWords {
  const at = zh ? 0 : 1
  for (const [pattern, words] of SEEN) {
    const found = pattern.exec(issue.message)
    if (found) { const [title, help] = words(found); return { title: title[at], help: help?.[at] } }
  }
  return { title: issue.message, help: issue.suggestion }
}
