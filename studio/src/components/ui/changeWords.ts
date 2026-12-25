/**
 * The server writes its log in English, in a fixed set of sentences. A name is everything between the fixed words: it may hold
 * spaces, quotes or the word "folder". What is not in this list was written by somebody (a suggestion, an Agent) and stays.
 */
const SENTENCES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^Moved smart folder (.*) to the trash$/s, '把智能文件夹「$1」移到回收站'],
  [/^Moved folder (.*) to the trash$/s, '把文件夹「$1」移到回收站'],
  [/^Moved (\d+) folders? to the trash$/, '把 $1 个文件夹移到回收站'],
  [/^Moved (\d+) assets? to the trash$/, '把 $1 个素材移到回收站'],
  [/^Moved (\d+) things? to the trash$/, '把 $1 项移到回收站'],
  [/^Deleted (\d+) assets?$/, '把 $1 个素材移到回收站'],
  [/^Deleted smart folder (.*)$/s, '删除智能文件夹「$1」'],
  [/^Deleted folder (.*)$/s, '删除文件夹「$1」'],
  [/^Deleted (\d+) folders?$/, '删除 $1 个文件夹'],
  [/^Deleted (\d+) things?$/, '删除 $1 项'],
  [/^Put back (\d+) assets? and (\d+) folders?$/, '放回 $1 个素材和 $2 个文件夹'],
  [/^Put back (\d+) assets?$/, '放回 $1 个素材'],
  [/^Put back (\d+) folders?$/, '放回 $1 个文件夹'],
  [/^Moved (\d+) smart folders?$/, '调整 $1 个智能文件夹的位置'],
  [/^Moved (\d+) folders?$/, '移动 $1 个文件夹'],
  [/^Pinned (\d+) folders?$/, '置顶 $1 个文件夹'],
  [/^Unpinned (\d+) folders?$/, '取消置顶 $1 个文件夹'],
  [/^Updated (\d+) assets?$/, '修改 $1 个素材'],
  [/^Tagged (\d+) assets?$/, '给 $1 个素材加标签'],
  [/^Renamed (#.+) to (#.+) \((\d+) assets?\)$/s, '把标签 $1 改名为 $2 · $3 个素材'],
  [/^Merged (\d+) tags? into (#.+) \((\d+) assets?\)$/s, '把 $1 个标签合并为 $2 · $3 个素材'],
  [/^Deleted (#.+) from (\d+) assets?$/s, '从 $2 个素材去掉标签 $1'],
  [/^Updated region (.*)$/s, '修改标注「$1」'],
  [/^Deleted region (.*)$/s, '删除标注「$1」'],
]

/** "Moved 1 assets" is how the server counts. */
const ONE = /^((?:Moved|Deleted|Updated|Tagged|Pinned|Unpinned|Put back) 1 (?:smart )?(?:asset|folder|thing))s\b/

export function sayChange(summary: string, zh: boolean): string {
  const text = summary.trim()
  if (!zh) return text.replace(ONE, '$1')
  for (const [sentence, words] of SENTENCES) if (sentence.test(text)) return text.replace(sentence, words)
  return text
}

const ACTORS: Record<string, readonly [string, string]> = {
  user: ['你', 'You'], cli: ['命令行', 'Command line'], mcp: ['外部 Agent', 'An outside agent'], agent: ['Agent', 'Agent'],
}

/** Who made a change. A rule or a skill carries its own name behind a colon. */
export function sayActor(actor: string, zh: boolean): string {
  const [kind, ...rest] = actor.trim().split(':')
  const name = rest.join(':')
  if (kind === 'engine' || kind === 'rule' || kind === 'automation') return zh ? '自动规则' : 'A rule'
  if (kind === 'skill') return name ? `Skill · ${name}` : 'Skill'
  return ACTORS[kind]?.[zh ? 0 : 1] ?? actor
}
