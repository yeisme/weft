import type { SkillProposalDTO } from '../../api/types.gen'
import type { DiffRow } from '../../components/page/DiffRows'
import type { TranslationKey } from '../../i18n'
import { agentPromptLabel } from './agentPromptLabel'

type Translate = (key: TranslationKey) => string

export interface ProposalSaid {
  /** What it is about, in one sentence. */
  say: string
  note?: string
  rows: DiffRow[]
  /** Arguments and rules are set as code, everything else as words. */
  code?: boolean
  /** Before and after of one paragraph, so the changed words can be marked in it. */
  words?: { before: string; after: string }
  /** The document it rewrites, when only the new text came with it. */
  doc?: { id: string; next: string }
  /** It does something new and does not change what is there, so it is not asked as a change. */
  act?: boolean
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.map(text).filter(Boolean) : [])
// A link to an asset inside a document's text is read by its name, not by its address.
const added = (value: string): DiffRow => ({ kind: 'add', text: agentPromptLabel(value) })
const removed = (value: string): DiffRow => ({ kind: 'del', text: agentPromptLabel(value) })
const lines = (value: string): string[] => value.split('\n').map((line) => line.trimEnd()).filter(Boolean)

const STAGES: Partial<Record<string, TranslationKey>> = { spark: 'stage.spark', curated: 'stage.curated', building: 'stage.building' }
const PRIORITIES: Partial<Record<string, TranslationKey>> = {
  p0: 'tasks.priorityP0', urgent: 'tasks.priorityP0', critical: 'tasks.priorityP0', p1: 'tasks.priorityP1', high: 'tasks.priorityP1',
  p2: 'tasks.priorityP2', medium: 'tasks.priorityP2', normal: 'tasks.priorityP2', p3: 'tasks.priorityP3', low: 'tasks.priorityP3',
}
const LICENSES: Partial<Record<string, TranslationKey>> = { private: 'monetize.licensePrivate', free: 'monetize.licenseFree', paid: 'monetize.licensePaid', commercial: 'monetize.licenseCommercial' }

/** Stand-ins the daemon writes where it has no text of the thing as it was. */
const NO_TEXT = /^\((new task|new folder|untagged)\)$|^（未打标）$|^(current tags|current screen|existing document|markdown checklist)$/

/** Before and after as rows, when there is nothing better to show. */
function changed(before: string, after: string): DiffRow[] {
  const was = NO_TEXT.test(before) ? [] : lines(before)
  return [...was.map(removed), ...lines(after).map(added)]
}

/**
 * The daemon writes some titles in English whatever the language is, and lists what it cannot know as "(new task)" or
 * "current tags". So the sentence and the rows are made from what was actually asked for.
 */
export function sayProposal(p: SkillProposalDTO, zh: boolean, t: Translate): ProposalSaid {
  const kind: string = p.kind
  const args = p.patch_payload ?? {}
  const before = p.before_text ?? ''
  const after = p.after_text ?? ''
  /** Made by the gate that stops an Agent before it writes. Its own title and summary are not for people. */
  const gate = /^(Proposed by Agent|External MCP write action)/.test(p.summary ?? '')
  /** By the sentence itself: a name in it, or a tag, can be in either language. */
  const inLanguage = (value: string) => Boolean(value) && /\p{Script=Han}/u.test(value.replace(/“[^”]*”|"[^"]*"|「[^」]*」|#\S+/g, '')) === zh
  /** A skill writes its own title and summary in the language it was run in. */
  const theirs = (mine: string) => (!gate && inLanguage(p.title) ? p.title : mine)
  const note = !gate && inLanguage(p.summary) && p.summary !== p.title ? p.summary : undefined
  const sep = zh ? '：' : ': '
  const named = (name: string) => (zh ? `「${name}」` : ` “${name}”`)

  switch (kind) {
    case 'tag_batch': {
      const ids = texts(args.asset_ids)
      const from = text(args.rename_from)
      const to = text(args.rename_to)
      const stage = STAGES[text(args.stage)]
      const add = texts(args.add_tags)
      const drop = texts(args.remove_tags)
      const rows = [
        ...(from ? [removed(`#${from}`)] : []), ...(to ? [added(`#${to}`)] : []),
        ...drop.map((tag) => removed(`#${tag}`)), ...add.map((tag) => added(`#${tag}`)),
        ...(stage ? [...(/spark|灵感/.test(before) ? [removed(`${zh ? '阶段' : 'Stage'}${sep}${t('stage.spark')}`)] : []), added(`${zh ? '阶段' : 'Stage'}${sep}${t(stage)}`)] : []),
      ]
      const what = stage && !add.length && !drop.length ? (zh ? '阶段' : 'stage') : stage ? (zh ? '标签和阶段' : 'tags and stage') : (zh ? '标签' : 'tags')
      const say = from && to ? (zh ? `把标签 #${from} 改名为 #${to}` : `Rename the tag #${from} to #${to}`)
        : ids.length ? (zh ? `改 ${ids.length} 份素材的${what}` : `Change the ${what} of ${ids.length} ${ids.length === 1 ? 'asset' : 'assets'}`)
          : (zh ? `改一批素材的${what}` : `Change the ${what} of a set of assets`)
      // The rows say all there is; a skill's own summary only says it again.
      return { say: theirs(say), rows: rows.length ? rows : changed(before, after) }
    }
    case 'task_create': {
      const priority = PRIORITIES[text(args.priority).toLowerCase()]
      const rows = [
        added(text(args.title) || after),
        ...lines(text(args.description_md)).slice(0, 6).map(added),
        ...(priority ? [added(`${zh ? '优先级' : 'Priority'}${sep}${t(priority)}`)] : []),
      ]
      return { say: zh ? '新建一个任务' : 'Create a task', rows, act: true }
    }
    case 'collection_create': {
      const name = text(args.name) || after
      const rule = text(args.query_expr)
      return {
        say: (rule ? (zh ? '新建智能文件夹' : 'Make a smart folder') : (zh ? '新建文件夹' : 'Make a folder')) + named(name),
        rows: rule ? [added(`${zh ? '自动收进' : 'Collects'}${sep}${rule}`)] : [], act: true,
      }
    }
    case 'smart_folder_create': {
      const rule = text(args.query_expr) || after
      return {
        say: theirs((zh ? '新建智能文件夹' : 'Make a smart folder') + named(text(args.name) || rule)), note,
        rows: rule ? [added(`${zh ? '自动收进' : 'Collects'}${sep}${rule}`)] : [], act: true,
      }
    }
    case 'project_doc_patch': {
      const id = text(args.project_id)
      const append = typeof args.append_md === 'string' ? args.append_md : ''
      const next = typeof args.markdown_doc === 'string' ? args.markdown_doc : ''
      if (gate) {
        const say = append && !next ? (zh ? '在文档末尾加一段' : 'Add to the end of a document') : (zh ? '改文档正文' : 'Change the text of a document')
        const rows = lines(append || next).map(added)
        return { say, rows, doc: id ? { id, next } : undefined }
      }
      const title = text(args.title)
      const say = id && id !== 'new_project' ? (zh ? '改文档正文' : 'Change the text of a document') : (zh ? '新建一篇文档' : 'Make a new document') + (title ? named(title) : '')
      return { say: theirs(say), note, rows: [], words: { before: NO_TEXT.test(before) ? '' : before, after: next || after }, act: !id }
    }
    case 'asset_summary':
    case 'pack_metadata': {
      const pack = kind === 'pack_metadata'
      const next = text(args.summary) || after
      const price = typeof args.price_cents === 'number' && args.price_cents > 0 ? args.price_cents / 100 : null
      const license = LICENSES[text(args.license_tier)]
      const rows = [
        ...(price !== null ? [added(`${zh ? '价格' : 'Price'}${sep}$${Number.isInteger(price) ? price : price.toFixed(2)}`)] : []),
        ...(license ? [added(`${t('monetize.licenseTier')}${sep}${t(license)}`)] : []),
      ]
      return { say: theirs(pack ? (zh ? '改作品包的简介和价格' : 'Change the words and price of a pack') : (zh ? '改素材的摘要' : 'Change the summary of an asset')), note, rows, words: { before, after: next } }
    }
    case 'external_mcp_call': {
      const given = args.arguments && typeof args.arguments === 'object' ? Object.entries(args.arguments as Record<string, unknown>) : []
      const rows: DiffRow[] = given.map(([key, value]) => ({ kind: 'same', text: `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}` }))
      const server = text(args.server_id)
      const tool = text(args.tool_name)
      return {
        say: server && tool ? (zh ? `用「${server}」的 ${tool}` : `Run ${tool} from ${server}`) : (zh ? '用一个外部工具' : 'Run an outside tool'),
        note: zh ? '这一步在 Weft 之外进行，先看看它会带上什么。' : 'This happens outside Weft. Look at what it sends first.',
        rows: rows.length ? rows : lines(after).map((line): DiffRow => ({ kind: 'same', text: line })), code: true, act: true,
      }
    }
    case 'project_sync_checklist': {
      const count = /^(\d+) markdown checklist/.exec(before)?.[1]
      const doc = p.target_ref && !p.target_ref.startsWith('prj_') ? p.target_ref : ''
      const say = zh
        ? `把${doc ? `「${doc}」里的` : '文档里的'}${count ? ` ${count} 条` : ''}清单变成任务`
        : `Turn ${count ? `${count} checklist ${count === '1' ? 'item' : 'items'}` : 'the checklist'} of ${doc ? `“${doc}”` : 'a document'} into tasks`
      return { say, rows: [], act: true }
    }
    case 'project_to_prototype': {
      const doc = p.target_ref && !p.target_ref.startsWith('prj_') ? p.target_ref : ''
      return { say: zh ? `照${doc ? `「${doc}」` : '文档'}做一个能点的原型` : `Make a clickable prototype from ${doc ? `“${doc}”` : 'a document'}`, rows: [], act: true }
    }
    case 'canvas_auto_layout': {
      const over = Number(/^(\d+) overlaps/.exec(before)?.[1] ?? 0)
      return {
        say: zh ? '把画布上的卡片摆整齐' : 'Tidy the cards on the canvas', rows: [],
        note: over > 0 ? (zh ? `现在有 ${over} 处叠在一起。` : `${over} ${over === 1 ? 'pair of cards overlaps' : 'pairs of cards overlap'} now.`) : undefined,
      }
    }
    case 'canvas_export_project': {
      const title = text(args.title)
      const cards = /^(\d+) spatial cards/.exec(before)?.[1]
      return {
        say: (zh ? '把画布写成一篇新文档' : 'Write the canvas into a new document') + (title ? named(title) : ''), rows: [], act: true,
        note: cards ? (zh ? `画布上有 ${cards} 张卡片。` : `${cards} ${cards === '1' ? 'card is' : 'cards are'} on the canvas.`) : undefined,
      }
    }
    case 'prototype_autofix': {
      // The built-in Agent says which screen and how much is wrong with it.
      const found = /· (\d+) issues$/.exec(before)?.[1]
      const screen = found ? (p.target_ref ?? '') : ''
      return {
        say: screen
          ? (zh ? `修好「${screen}」里查出的 ${found} 处问题` : `Mend ${found} ${found === '1' ? 'thing' : 'things'} found wrong in “${screen}”`)
          : (zh ? '修好原型画面里查出的问题' : 'Mend what was found wrong in a prototype screen'),
        note: screen ? (zh ? '改完是一个新版本，旧的留着。' : 'The result is a new version. The old one is kept.') : undefined,
        rows: [],
      }
    }
    case 'prototype_edit': {
      const edits = Array.isArray(args.edits) ? (args.edits as Array<Record<string, unknown>>) : []
      const rows = edits.flatMap((edit) => [...lines(text(edit.search)).map(removed), ...lines(text(edit.replace)).map(added)])
      return { say: zh ? '改原型的一个画面' : 'Change a screen of a prototype', rows, code: true }
    }
    default:
      return { say: p.title, note: p.summary && p.summary !== p.title ? p.summary : undefined, rows: changed(before, after) }
  }
}
