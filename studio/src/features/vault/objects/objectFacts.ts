import type { AssetDTO } from '../../../api/types.gen'
import { labelFor } from '../../../formats/registry'
import { extractDomain } from '../domain'
import { formatDurationMs, isLottieJsonAsset } from '../media/mediaKind'
import { isLink, speaksForItself, type ObjectKind } from './objectKind'

export type Fact = [value: string, label: string]

const extension = (asset: AssetDTO) => /\.([a-z0-9]{1,6})$/i.exec(asset.original_name ?? '')?.[1]?.toUpperCase()
/** Some formats stand for many kinds of file. There the name of the file says more. */
const BROAD = new Set(['other', 'code'])
export const formatName = (asset: AssetDTO) => (isLottieJsonAsset(asset) && 'Lottie') || (BROAD.has(asset.blob?.format ?? '') && extension(asset)) || labelFor(asset.blob?.format)

/** What it is, in the words people use: a saved page is a page, whatever file holds it. */
export const kindName = (asset: AssetDTO, zh: boolean) => (isLink(asset) ? (zh ? '网页' : 'Web page') : formatName(asset))

/** Up to four numbers that say most about this kind of file: exposure for a photograph, length and codec for a film. */
export function headFacts(asset: AssetDTO, zh: boolean): Fact[] {
  const b = asset.blob
  const f = b?.facts
  const n = (value: number | undefined) => (value ? value.toLocaleString() : '')
  const all: Record<string, [string | undefined, string, string][]> = {
    photo: [[f?.shutter && (/s$/.test(f.shutter) ? f.shutter : `${f.shutter} s`), '快门', 'Shutter'], [f?.aperture ? `f/${f.aperture}` : '', '光圈', 'Aperture'], [f?.iso ? String(f.iso) : '', '感光度', 'ISO'], [f?.focal_mm ? `${f.focal_mm} mm` : '', '焦距', 'Focal length']],
    video: [[b?.duration_ms ? formatDurationMs(b.duration_ms) : '', '时长', 'Length'], [f?.video_codec, '编码', 'Codec'], [f?.fps ? String(Math.round(f.fps * 100) / 100) : '', '帧率', 'Frames/s']],
    audio: [[b?.duration_ms ? formatDurationMs(b.duration_ms) : '', '时长', 'Length'], [f?.audio_codec || labelFor(b?.format), '编码', 'Codec']],
    font: [[n(f?.faces), '款', 'Styles'], [n(f?.glyphs), '字形', 'Glyphs'], [f?.axes?.length ? String(f.axes.length) : '', '可变轴', 'Axes']],
    model: [[n(f?.triangles), '面', 'Triangles'], [n(f?.vertices), '顶点', 'Vertices'], [n(f?.materials), '材质', 'Materials'], [n(f?.animations), '动画', 'Animations']],
    design: [[f?.layers?.length ? String(f.layers.length) : '', '图层', 'Layers']],
    book: [[n(f?.pages), '页', 'Pages']],
    slides: [[n(f?.slides), '张', 'Slides']],
    sheet: [[f?.sheets?.length ? String(f.sheets.length) : '', '工作表', 'Sheets'], [n(f?.sheets?.[0]?.rows), '行', 'Rows'], [n(f?.sheets?.[0]?.cols), '列', 'Columns']],
    doc: [[n(f?.words), '字', 'Words']],
    archive: [[n(f?.entries), '个文件', 'Files']],
  }
  const family = b?.family === 'raw' ? 'photo' : (b?.family ?? '')
  return (all[family] ?? []).flatMap(([value, cn, en]) => (value ? [[value, zh ? cn : en] as Fact] : []))
}

/** The day it was added. The year only when it is not this one. */
export function addedOn(asset: AssetDTO, zh: boolean): string {
  const day = new Date(asset.created_at)
  if (Number.isNaN(day.getTime())) return ''
  const year = day.getFullYear() === new Date().getFullYear() ? undefined : 'numeric'
  return day.toLocaleDateString(zh ? 'zh-CN' : 'en-US', { year, month: zh ? 'long' : 'short', day: 'numeric' })
}

/** One line under a tile: the camera or the format, then the same numbers. A page says where it is from, writing the day it was added. */
export function labelFacts(asset: AssetDTO, zh: boolean, kind?: ObjectKind): string {
  if (kind && kind !== 'link' && speaksForItself(kind)) return addedOn(asset, zh)
  if (asset.source_url) return extractDomain(asset.source_url, asset.source_label)
  const b = asset.blob
  const head = headFacts(asset, zh)
  if (b?.facts?.shutter) return [b.facts.camera, ...head.slice(0, 2).map(([v]) => v), b.facts.iso && `ISO ${b.facts.iso}`].filter(Boolean).join(' · ')
  const counted = b?.family === 'video' || b?.family === 'audio' ? head.slice(0, 1).map(([v]) => v) : head.slice(0, 1).map(([v, l]) => (zh ? `${v} ${l}` : `${v} ${l.toLowerCase()}`))
  const size = b?.width && b.height ? `${b.width} × ${b.height}` : ''
  return [formatName(asset), ...counted, size].filter(Boolean).join(' · ')
}
