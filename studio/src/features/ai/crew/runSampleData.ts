import type { BranchState, RunBranch, RunStep, RunTree } from './runTree'

/** How long the sample takes from start to finish, in milliseconds. */
export const SAMPLE_LENGTH = 19000
const START = 1100
const MERGE = 13200

interface Script {
  title: [string, string]
  agent: string
  ends: number
  steps: [at: number, kind: RunStep['kind'], cn: string, en: string, assets?: number][]
  trouble?: { from: number; to: number }
  result: [string, string]
}

const SCRIPT: Script[] = [
  {
    title: ['看库里的暖色和剪影', 'Warm colours and silhouettes in the library'], agent: 'Claude', ends: 8300,
    steps: [
      [1100, 'search', '在素材库搜索“暖色 剪影”', 'Searched the library for “warm silhouette”'],
      [3000, 'look', '看了 4 张图', 'Looked at 4 pictures', 4],
      [5900, 'think', '比较天空的留白', 'Compared the empty sky'],
    ],
    result: ['“海岸孤松”最合适：剪影清楚，天空放得下标题。', '“Coastal pine” fits best: a clear outline, and a sky with room for a title.'],
  },
  {
    title: ['查近三年的秋季放映海报', 'Autumn screening posters of the last three years'], agent: 'Codex', ends: 13200,
    steps: [
      [1100, 'search', '在网上搜索“秋季放映 海报”', 'Searched the web for “autumn screening poster”'],
      [7600, 'read', '读了 6 个网页', 'Read 6 pages'],
      [10800, 'think', '归纳标题的位置', 'Noted where the titles sit'],
    ],
    trouble: { from: 3900, to: 7200 },
    result: ['多用一个剪影加大片留白，片名放在上方三分之一。', 'Most use one silhouette and a lot of space, with the title in the top third.'],
  },
  {
    title: ['挑一款适合竖排标题的字体', 'A typeface for a vertical title'], agent: 'Gemini', ends: 10700,
    steps: [
      [1100, 'look', '看了库里的 4 款字体', 'Looked at 4 typefaces in the library'],
      [4600, 'read', '读了“字体杂志”那篇剪报', 'Read the clipping from “Type journal”'],
      [8000, 'think', '比较大字号下的细笔', 'Compared the thin strokes at large sizes'],
    ],
    result: ['New York 在 72 号以上最稳，Didot 的细笔会断。', 'New York holds up best above 72 pt. The thin strokes of Didot break.'],
  },
]

const ANSWER: [string, string, number?][] = [
  ['主图用“海岸孤松”的剪影，整片天空留白。', 'Use the outline of “Coastal pine” and leave the whole sky empty. ', 1],
  ['片名竖排，放在右上三分之一。', 'Set the title vertically in the upper right third. ', 2],
  ['标题用 New York，粗一档，不小于 72 号；', 'Use New York one weight up, no smaller than 72 pt, ', 3],
  ['场次和地址压成底部一行。', 'and keep the date and place to one line at the foot.'],
]

/** The sample at one moment. The same time always gives the same picture, so it can be stopped, replayed and tested. */
export function sampleRun(at: number, zh: boolean, pictures: readonly string[] = [], stopped = false): RunTree {
  const pick = (pair: readonly [string, string, ...unknown[]]) => pair[zh ? 0 : 1]
  const branches = SCRIPT.map((script, i): RunBranch => {
    const limited = script.trouble && at >= script.trouble.from && at < script.trouble.to
    const recovered = script.trouble && at >= script.trouble.to
    const done = at >= script.ends
    const state: BranchState = done ? 'done' : stopped ? 'stopped' : at < START ? 'waiting' : limited ? 'retrying' : 'running'
    return {
      id: String(i + 1), title: pick(script.title), agent: script.agent, state,
      spent: Math.max(0, Math.min(at, script.ends) - START),
      steps: script.steps.filter(([when]) => at >= when).map(([, kind, cn, en, n]) => ({ kind, text: zh ? cn : en, assets: n ? pictures.slice(0, n) : undefined })),
      note: limited
        ? (zh ? `被限流，${Math.ceil((script.trouble!.to - at) / 1000)} 秒后重试` : `Rate limited, trying again in ${Math.ceil((script.trouble!.to - at) / 1000)} s`)
        : recovered ? (zh ? '限流后已重试' : 'Retried after a rate limit') : undefined,
      result: done ? pick(script.result) : undefined,
    }
  })
  const full = ANSWER.map((part) => pick(part))
  let left = Math.max(0, Math.floor(((at - MERGE - 500) / (SAMPLE_LENGTH - MERGE - 900)) * full.join('').length))
  const answer = ANSWER.flatMap((part, i) => {
    const text = full[i].slice(0, left)
    const whole = left >= full[i].length
    left = Math.max(0, left - full[i].length)
    return text ? [{ text, ref: whole ? part[2] : undefined }] : []
  })
  return {
    question: zh ? '给秋分放映定一版主视觉方向' : 'Set a key visual for the autumn screening',
    phase: stopped ? 'stopped' : at >= SAMPLE_LENGTH ? 'done' : at >= MERGE ? 'merging' : at >= START ? 'running' : 'splitting',
    spent: Math.min(at, SAMPLE_LENGTH), branches, answer,
    sources: branches.reduce((n, b, i) => n + (b.state === 'done' ? [4, 6, 5][i] : 0), 0),
    tokens: at < START ? undefined : Math.round(Math.min(at, SAMPLE_LENGTH) * 2.19 / 100) * 100,
  }
}
