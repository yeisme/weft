import { agentPromptLabel } from './agentPromptLabel'

type Words = readonly [zh: string, en: string]
type ByAction = Partial<Record<string, Words>> & { '': Words }

/** What the built-in tools do, in the words of the person. Some say more with the action they were asked for. */
const TOOLS: Partial<Record<string, Words | ByAction>> = {
  weft_search: ['在库里搜', 'Search the library'],
  weft_find: ['按条件找素材', 'Find assets'],
  weft_asset_get: ['看一份素材', 'Look at an asset'],
  weft_asset_compare: ['对比素材', 'Compare assets'],
  weft_capture: ['收进素材库', 'Save to the library'],
  weft_tag_list: ['看标签', 'Look at the tags'],
  weft_tag_mutate: ['改标签', 'Change tags'],
  weft_collection_manage: { '': ['整理文件夹', 'Arrange folders'], create: ['新建文件夹', 'New folder'], delete: ['删文件夹', 'Delete a folder'] },
  weft_project_get: ['看文档', 'Read a document'],
  weft_project_manage: {
    '': ['处理文档', 'Work on a document'], list: ['看有哪些文档', 'List the documents'], get: ['看文档', 'Read a document'], create: ['新建文档', 'New document'],
    update: ['改文档', 'Change a document'], patch_doc: ['改文档正文', 'Change the text'], sync_checklist: ['把清单变成任务', 'Turn the list into tasks'],
  },
  weft_task_manage: { '': ['处理任务', 'Work on tasks'], list: ['看任务', 'Look at the tasks'], get: ['看任务', 'Look at a task'], create: ['新建任务', 'New task'], update: ['改任务', 'Change a task'], delete: ['删任务', 'Delete a task'] },
  weft_topic_manage: { '': ['处理话题', 'Work on topics'], list: ['看话题', 'Look at the topics'], get: ['看话题', 'Look at a topic'], create: ['新建话题', 'New topic'], update: ['改话题', 'Change a topic'] },
  weft_canvas_manage: { '': ['处理画布', 'Work on the canvas'], list_boards: ['看画布', 'Look at the canvas'], get_board: ['看画布', 'Look at the canvas'], auto_layout: ['整理画布', 'Tidy the canvas'], export_project: ['把画布写成文档', 'Canvas into a document'] },
  weft_prototype_manage: { '': ['处理原型', 'Work on a prototype'], list: ['看原型', 'Look at the prototypes'], get: ['看原型', 'Look at a prototype'], observe: ['看原型跑起来的样子', 'Watch the prototype run'], create: ['新建原型', 'New prototype'], autofix: ['修原型', 'Mend the prototype'] },
  weft_design_system: ['看设计规范', 'Design system'],
  weft_skill_run: ['运行技能', 'Run a skill'],
  weft_playbook_query: ['查沉淀库', 'Look in the Playbook'],
  weft_playbook_distill: ['写进沉淀库', 'Add to the Playbook'],
  weft_pack_export: ['导出作品包', 'Export a pack'],
  weft_insights: ['看统计', 'Look at the numbers'],
  weft_history_undo: ['看改动记录', 'Look at the history'],
  weft_workspace_snapshot: ['看一眼现在的情况', 'Look around'],
}

/** Steps the service names itself, in English whatever the language. */
const STEPS: Partial<Record<string, Words>> = {
  'Load context': ['读你给的内容', 'Read what you gave'],
  'Assemble context': ['读你给的内容', 'Read what you gave'],
  'Mount assets': ['带上素材', 'Bring in the assets'],
  'Invoke agent': ['请 Agent 回答', 'Ask the Agent'],
  'Running tools': ['用工具', 'Use the tools'],
  'Prepare proposals': ['整理要改的地方', 'Prepare the changes'],
  'Analyzing tool results': ['看查到的结果', 'Look at the results'],
  'Planning response': ['想怎么回答', 'Plan the answer'],
  'Synthesizing reply': ['写回答', 'Write the answer'],
}

export interface StepSaid {
  words: string
  /** What it was asked with, where the label carried it. */
  args?: string
  /** The tool's own name, kept for the details where the words say something else. */
  tool?: string
}

const isWords = (value: Words | ByAction): value is Words => Array.isArray(value)

/** A step in words. A label that is a sentence already stays; a bare tool name is said in ours. */
export function sayStep(label: string | undefined, tool: string | undefined, zh: boolean): StepSaid {
  const at = zh ? 0 : 1
  let name = (label || tool || '').trim()
  let args: string | undefined
  // A saved answer writes a call as tool(arguments).
  if (tool && name.startsWith(`${tool}(`) && name.endsWith(')')) {
    args = name.slice(tool.length + 1, -1)
    name = tool
  }
  const step = STEPS[name]
  if (step) return { words: step[at], args }
  if (!tool || (name !== tool && !name.startsWith(`${tool}:`))) return { words: agentPromptLabel(name), args, tool: tool === name ? undefined : tool }
  const known = TOOLS[tool]
  const words = known && (isWords(known) ? known : known[name.slice(tool.length + 1)] ?? known[''])
  if (words) return { words: words[at], args, tool }
  // A tool of a connected service: whose it is, and its own name.
  const outside = /^ext__(.+?)__(.+)$/.exec(tool)
  return outside ? { words: `${outside[1]} · ${outside[2]}`, args } : { words: agentPromptLabel(name), args }
}
