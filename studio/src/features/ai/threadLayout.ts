import type { threadMessages } from './agentStream'

type Row = ReturnType<typeof threadMessages>[number]
export interface ThreadPage {
  key: string
  rows: Array<Row & { key: string }>
}

/** Group only after stream reconciliation. Historical tool rows remain in their original order. */
export function threadPages(visible: Row[], session: string): ThreadPage[] {
  const pages: ThreadPage[] = []
  const runs = new Map<string, ThreadPage>()
  for (const row of visible) {
    const { msg, turn } = row
    const run = msg.run_id || turn?.runId
    let page = (run && runs.get(run)) || pages.at(-1)
    if (!page || msg.role === 'user') {
      page = { key: `${session}:${msg.role === 'user' ? msg.id : 'initial'}`, rows: [] }
      pages.push(page)
    }
    if (run) runs.set(run, page)
    // A live assistant message can acquire its permanent id while the user is interacting.
    const ordinal = page.rows.filter(r => r.msg.role === msg.role).length
    page.rows.push({ ...row, key: `${msg.role}-${ordinal}` })
  }
  return pages
}
