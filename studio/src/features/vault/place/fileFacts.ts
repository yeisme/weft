import type { AssetDTO } from '../../../api/types.gen'
import { stamp } from '../../../i18n/ago'
import { factRows } from '../../../i18n/formatCopy'
import { formatDurationMs } from '../media/mediaKind'
import { isLink } from '../objects/objectKind'

type Row = readonly [label: string, value: string]

/** What the file says about itself, in the order somebody would ask: when, how it was made, what is in it, what it was called. */
export function fileFacts(asset: AssetDTO, locale: string): Row[] {
  const zh = locale === 'zh-CN'
  const b = asset.blob
  const f = b?.facts
  const exposure = [
    f?.shutter && (/s$/.test(f.shutter) ? f.shutter : `${f.shutter} s`), f?.aperture && `f/${f.aperture}`, f?.iso && `ISO ${f.iso}`, f?.focal_mm && `${f.focal_mm} mm`,
  ].filter(Boolean).join(' · ')
  const told = new Set(['shutter', 'aperture', 'iso', 'focal_mm', 'grid', ...(f?.title === asset.title ? ['title'] : [])])
  const rows: Row[] = [
    [zh ? '收入时间' : 'Added', stamp(asset.created_at)],
    [zh ? '修改时间' : 'Changed', asset.updated_at === asset.created_at ? '' : stamp(asset.updated_at)],
    [zh ? '上次使用' : 'Last used', stamp(asset.last_used_at)],
    [zh ? '时长' : 'Length', b?.duration_ms ? formatDurationMs(b.duration_ms) : ''],
    [zh ? '曝光' : 'Exposure', exposure],
    ...factRows(f, locale).filter(({ key, text }) => !told.has(key) && !text.includes('\n')).map(({ label, text }): Row => [label, text]),
    [zh ? '原文件名' : 'File name', asset.original_name && asset.original_name !== asset.title && !isLink(asset) ? asset.original_name : ''],
  ]
  return rows.filter(([, value]) => value)
}
