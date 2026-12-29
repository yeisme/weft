import type { ShareExportVisibility } from '../../api/endpoints/shareExports'
import type { TranslatorFn } from '../../i18n'

export const shareKeys = {
  series: ['shareSeries'] as const,
  versions: (seriesId: string) => ['shareVersions', seriesId] as const,
  codes: (seriesId: string) => ['shareCodes', seriesId] as const,
  audit: (projectId: string, visibility: ShareExportVisibility) => ['shareAudit', projectId, visibility] as const,
}

export const VISIBILITIES: readonly ShareExportVisibility[] = ['public', 'unlisted', 'sealed']

/** Who may see a share, in a word. */
export function visibilityName(t: TranslatorFn, visibility: string): string {
  return t(visibility === 'public' ? 'monetize.sharePublic' : visibility === 'sealed' ? 'monetize.shareSealed' : 'monetize.shareUnlisted')
}

/** What that really means. */
export function visibilityHelp(visibility: string, zh: boolean): string {
  if (visibility === 'public') return zh ? '搜索引擎也能找到' : 'Search engines can find it too'
  if (visibility === 'sealed') return zh ? '内容加密，每个人用自己的码打开' : 'Encrypted. Each person opens it with their own code'
  return zh ? '没有列出来，但链接传开了谁都能看，不是加密' : 'Not listed, but anyone the link reaches can read it. This is not encryption'
}

function nameIn(address: string) {
  try {
    const { protocol, hostname } = new URL(address)
    return ['http:', 'https:'].includes(protocol) ? hostname.toLowerCase().replace(/\.$/, '') : ''
  } catch {
    return ''
  }
}

/** A local-only or unusable address does not get a QR code. */
export const onlyHere = (address: string) => /^(?:|(?:.+\.)?localhost|127(?:\.\d+){3}|0\.0\.0\.0|\[::1?\]|\[::ffff:7f[0-9a-f]{2}:[0-9a-f]+\])$/.test(nameIn(address))

/** Whether it is known only inside one house or office. */
export const nearby = (address: string) => /^((10|192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))\..+|.+\.local|\[(?:f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):.+\])$/.test(nameIn(address))

export function shortDay(iso: string | undefined, zh: boolean): string {
  const day = new Date(iso || '')
  if (Number.isNaN(day.getTime())) return ''
  return day.toLocaleDateString(zh ? 'zh-CN' : 'en', { year: day.getFullYear() === new Date().getFullYear() ? undefined : 'numeric', month: 'short', day: 'numeric' })
}

/** The daemon warns in English. What it says about private files is told by the count instead. */
export function auditWords(warning: string, zh: boolean): string {
  if (warning === 'private or restricted assets will be excluded') return ''
  if (warning === 'at least one eligible asset is required') return zh ? '一件能带上的素材' : 'an asset that can go along'
  if (warning === 'a project summary is required') return zh ? '作品摘要' : 'a summary'
  return warning
}

/** The label the first code of a locked share is made with. */
export const recipientName = (label: string, zh: boolean) => (zh && label === 'Primary recipient' ? '第一位接收人' : label)

export interface ShareRecipientCode {
  id: string
  label: string
  created_at?: string
  revoked_at?: string
  /** Never written out: it holds the code. */
  link?: string
}

/** Who got a code, never the code or a link that holds it. */
export function buildShareCodesCsv(codes: readonly ShareRecipientCode[]): string {
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`
  return ['id,label,created_at,revoked_at', ...codes.map((code) => [code.id, code.label, code.created_at ?? '', code.revoked_at ?? ''].map(escape).join(','))].join('\n') + '\n'
}

export function downloadShareCodes(codes: readonly ShareRecipientCode[]): void {
  const url = URL.createObjectURL(new Blob([buildShareCodesCsv(codes)], { type: 'text/csv;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'weft-share-recipients.csv'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}
