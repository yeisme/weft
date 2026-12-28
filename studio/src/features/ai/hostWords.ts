/** What a tool can show and how a check of it went, in words, and what a service is called. */

/** Every preset is an MCP server, so the " MCP" at the end of its name says nothing. */
export const serviceName = (name: string) => name.replace(/\s+MCP$/, '')

export function hostShows(ui: string, zh: boolean): string {
  if (ui === 'native') return zh ? '能直接显示小应用' : 'Shows apps'
  if (ui === 'bridge') return zh ? '转接后显示小应用' : 'Shows apps through a bridge'
  return zh ? '只显示文字和缩略图' : 'Text and thumbnails'
}

export type HostStateTone = 'plain' | 'warn' | 'bad'
/** Only what is not as it should be has a colour. */
export const STATE_CLASS: Record<HostStateTone, string> = { plain: 'text-[var(--ink-2)]', warn: 'text-[var(--star)]', bad: 'text-[var(--danger)]' }

export function hostState(status: string | undefined, zh: boolean): { word: string; tone: HostStateTone } | undefined {
  if (!status) return undefined
  if (status === 'ready') return { word: zh ? '可以接' : 'Ready', tone: 'plain' }
  if (status === 'manual_setup_required') return { word: zh ? '要手动填' : 'Set up by hand', tone: 'warn' }
  if (status === 'invalid_endpoint') return { word: zh ? '地址不对' : 'Address refused', tone: 'bad' }
  if (status === 'unsupported_host') return { word: zh ? '不支持' : 'Not supported', tone: 'bad' }
  return { word: zh ? '有问题' : 'Problem', tone: 'bad' }
}
