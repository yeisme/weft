import type { PrototypeRevisionDTO } from '../../api/endpoints/prototypes'

/** The daemon notes what made a version in a few fixed phrases. They are said in the words of the interface; what a person asked for stays as it is. */
const PHRASES: readonly [RegExp, (found: RegExpExecArray) => readonly [string, string]][] = [
  [/^Initial starter screen$/, () => ['最初的样子', 'How it began']],
  [/^Created screen$/, () => ['新建的界面', 'A new screen']],
  [/^Manual HTML edit$/, () => ['手动改了源码', 'Source edited by hand']],
  [/^Restored from v(\d+)$/, (m) => [`回到第 ${m[1]} 版`, `Back to version ${m[1]}`]],
  [/^Promoted variant\b/, () => ['换成了另一版', 'Another version took its place']],
  [/^Auto-fixed (\d+) issue/, (m) => [`自动改好 ${m[1]} 处`, m[1] === '1' ? 'One thing repaired' : `${m[1]} things repaired`]],
]

export function versionWords(version: Pick<PrototypeRevisionDTO, 'diff_summary' | 'prompt'>, zh: boolean): string {
  const asked = version.prompt?.trim() ?? ''
  const noted = version.diff_summary?.trim() ?? ''
  // "Applied 1 surgical HTML patch(es)" says less than what was asked for.
  const said = (/^Applied \d+ surgical\b/.test(noted) ? asked : noted) || asked
  for (const [pattern, words] of PHRASES) {
    const found = pattern.exec(said)
    if (found) return words(found)[zh ? 0 : 1]
  }
  return said || (zh ? '改过一次' : 'A change')
}
