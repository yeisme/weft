import type { ReactNode } from 'react'
import { ArrowUpRight, Copy, Download, Star } from 'lucide-react'
import { Link, useInRouterContext } from 'react-router-dom'
import { buildLibraryUrl } from '../../app/router'
import { downloadTextFile } from '../../features/insights/insightsExport'
import { Checkbox } from '../ui/Checkbox'
import { CustomSelect } from '../ui/CustomSelect'
import { host } from '../../host'
import { useUIStore } from '../../state/ui'
import { useUiChoice } from './uiChoiceContext'
import { chosenPair } from './uiDocument'
import { useI18n } from '../../i18n'
import type { UiCompareAsset, UiSpec } from './generativeUiSpec'
import './UiAssetCompare.css'

const copy = {
  'zh-CN': {
    export: '导出 CSV', title: '标题', field: '属性',
    asset: '素材', open: '打开素材', diff: '仅看差异', equal: '已提供的属性相同',
    media: '类型', stage: '阶段', rating: '评分', size: '文件大小', dimensions: '尺寸',
    palette: '色板', shared: '共同标签', unique: '独有标签', unrated: '未评分',
  },
  en: {
    export: 'Export CSV', title: 'Title', field: 'Field',
    asset: 'Asset', open: 'Open asset', diff: 'Differences only', equal: 'All supplied attributes match',
    media: 'Type', stage: 'Stage', rating: 'Rating', size: 'File size', dimensions: 'Dimensions',
    palette: 'Palette', shared: 'Shared tags', unique: 'Unique tags', unrated: 'Unrated',
  },
}

function OpenAsset({ item, label }: { item: UiCompareAsset; label: string }) {
  const inRouter = useInRouterContext()
  const url = buildLibraryUrl({ asset: item.id })
  const props = {
    'aria-label': `${label} · ${item.title}`,
    title: `${item.title} · ${item.id}`,
    children: <>{label}<ArrowUpRight size={13} aria-hidden="true" /></>,
  }
  return inRouter ? <Link to={url} {...props} /> : <a href={url} {...props} />
}

function palette(colors?: string[]) {
  return colors && (
    <span className="asset-compare-palette" role="img" aria-label={colors.join(', ')}>
      {colors.map((color, i) => <span key={i} title={color} style={{ backgroundColor: color }} />)}
    </span>
  )
}

function tags(values: string[]) {
  return values.length ? (
    <span className="asset-compare-tags">
      {values.map((tag) => <span key={tag}>{tag}</span>)}
    </span>
  ) : null
}

function fileSize(bytes?: number) {
  if (bytes === undefined) return
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB']
  const i = Math.max(0, Math.floor(Math.log2(bytes) / 10))
  return <span title={`${bytes} B`}>{Number((bytes / (1024 ** i)).toFixed(2))} {units[i]}</span>
}

function dimensions({ width, height }: UiCompareAsset) {
  return width || height ? `${width ?? '—'} × ${height ?? '—'}` : undefined
}

function csvCell(value: string) {
  // CSV quoting alone doesn't stop a spreadsheet from evaluating a formula.
  const text = value.replace(/\r\n?|\n/g, '\r\n')
  const safe = /^[\s\p{Cc}\p{Cf}]*[=+@＝＋＠－-]/u.test(text) ? "'" + text : text
  return `"${safe.replaceAll('"', '""')}"`
}

type CompareProps = { spec: Extract<UiSpec, { kind: 'asset-compare' }> }

export function UiAssetCompare({ spec }: CompareProps) {
  return <Comparison key={spec.items.map((item) => item.id).join(':')} spec={spec} />
}

function Comparison({ spec }: CompareProps) {
  const { locale, t } = useI18n()
  const labels = copy[locale]
  const names = spec.items.map((item) => spec.items.some((other) => item.id !== other.id && item.title === other.title)
    ? `${item.title} · ${item.id}` : item.title)
  const [choice, change] = useUiChoice()
  const pair = chosenPair(spec.items, choice)
  const diff = choice?.kind === 'asset-compare' ? choice.diff : Boolean(spec.differencesOnly)
  const update = (next: number[], differences: boolean) =>
    change({ kind: 'asset-compare', ids: next.map(i => spec.items[i].id), diff: differences })
  const [a, b] = pair.map((index) => spec.items[index])
  function select(side: number, index: number) {
    // Selecting the other side swaps the pair, including when only two assets are available.
    update(index === pair[1 - side] ? [pair[1], pair[0]] : pair.map((value, i) => side === i ? index : value), diff)
  }

  const rating = (n: number) => n
    ? <span className="inline-flex items-center gap-1"><Star size={12} fill="currentColor" className="text-[var(--star)]" aria-hidden="true" />{n} / 5</span>
    : labels.unrated
  const rows: ReactNode[] = []
  const csv = [[labels.field, 'A', 'B'], [labels.title, a.title, b.title], ['ID', a.id, b.id]]
  function row(label: string, left: string | undefined, right: string | undefined, leftView?: ReactNode, rightView?: ReactNode) {
    if ((diff && left === right) || (!left && !right)) return
    csv.push([label, left ?? '', right ?? ''])
    rows.push(
      <div className="asset-compare-row" key={label}>
        <span className="asset-compare-label">{label}</span>
        <div>{leftView ?? left ?? '—'}</div>
        <div>{rightView ?? right ?? '—'}</div>
      </div>,
    )
  }
  row(labels.media, a.media ? t(`media.${a.media}`) : undefined, b.media ? t(`media.${b.media}`) : undefined)
  row(labels.dimensions, dimensions(a), dimensions(b))
  row(labels.size, a.size?.toString(), b.size?.toString(), fileSize(a.size), fileSize(b.size))
  row(labels.rating, String(a.rating), String(b.rating), rating(a.rating), rating(b.rating))
  row(labels.stage, t(`stage.${a.stage}`), t(`stage.${b.stage}`))
  row(labels.palette, a.colors?.join(', '), b.colors?.join(', '), palette(a.colors), palette(b.colors))
  const onlyA = a.tags.filter((tag) => !b.tags.includes(tag))
  const onlyB = b.tags.filter((tag) => !a.tags.includes(tag))
  row(labels.unique, onlyA.join(', ') || undefined, onlyB.join(', ') || undefined, tags(onlyA), tags(onlyB))
  const shared = a.tags.filter((tag) => b.tags.includes(tag))
  if (!diff && shared.length) csv.push([labels.shared, shared.join(', '), shared.join(', ')])

  const native = host.kind === 'mygo'
  async function exportCsv() {
    const content = csv.map((values) => values.map(csvCell).join(',')).join('\r\n')
    // Embedded WebKit has no browser download manager. Use its clipboard bridge.
    if (native) {
      const { pushToast } = useUIStore.getState()
      try {
        await host.copyText(content)
        pushToast({ tone: 'success', title: locale === 'zh-CN' ? '已复制 CSV' : 'CSV copied' })
      } catch {
        pushToast({ tone: 'error', title: locale === 'zh-CN' ? '无法写入剪贴板' : 'Clipboard unavailable' })
      }
      return
    }
    downloadTextFile('weft-asset-compare.csv', `\uFEFF${content}\r\n`, 'text/csv;charset=utf-8')
  }

  return (
    <div className="asset-compare" data-testid="weft-ui-asset-compare" onClick={(event) => event.stopPropagation()}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="text-xs font-semibold">{spec.title}</span>
        <div className="flex flex-wrap items-center gap-x-3">
          <button type="button" className="asset-compare-export" onClick={exportCsv}>
            {native ? <><Copy size={13} aria-hidden="true" />{locale === 'zh-CN' ? '复制 CSV' : 'Copy CSV'}</>
              : <><Download size={13} aria-hidden="true" />{labels.export}</>}
          </button>
          <Checkbox tone="signal" checked={diff} label={labels.diff} onCheckedChange={value => update(pair, value)} />
        </div>
      </div>
      <div className="asset-compare-row asset-compare-pickers">
        {[a, b].map((item, side) => {
          const marker = side ? 'B' : 'A'
          return (
            <div key={side}>
              <div className="flex flex-wrap items-center justify-between gap-x-1">
                <span className="font-mono font-semibold text-[var(--ink-2)]">{marker}</span>
                <OpenAsset item={item} label={labels.open} />
              </div>
              <div title={names[pair[side]]}>
                <CustomSelect
                  variant="compact"
                  className="w-full max-w-full"
                  menuClassName="asset-compare-menu"
                  align={side ? 'right' : 'left'}
                  ariaLabel={`${labels.asset} ${marker}`}
                  value={String(pair[side])}
                  options={names.map((label, i) => ({ label, value: String(i) }))}
                  onChange={(value) => select(side, Number(value))}
                />
              </div>
            </div>
          )
        })}
      </div>
      <div aria-live="polite">
        {rows.length ? rows : <div className="py-3 text-center text-[var(--ink-2)]">{labels.equal}</div>}
        {!diff && shared.length > 0 && (
          <div className="asset-compare-row">
            <span className="asset-compare-label">{labels.shared}</span>
            <div className="col-span-2">{tags(shared)}</div>
          </div>
        )}
      </div>
    </div>
  )
}
