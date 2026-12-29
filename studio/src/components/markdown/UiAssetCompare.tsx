import { useContext, useState, type CSSProperties, type ReactNode } from 'react'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import { ArrowUpRight, Copy, Download, Ellipsis, Star } from 'lucide-react'
import { Link, useInRouterContext } from 'react-router-dom'
import { getAsset } from '../../api/endpoints/vault'
import { buildLibraryUrl } from '../../app/router'
import { downloadTextFile } from '../../features/insights/insightsExport'
import { pictureUrl } from '../../features/vault/media/mediaKind'
import { ObjectLook } from '../../features/vault/objects/ObjectLook'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { host } from '../../host'
import { useUIStore } from '../../state/ui'
import { ToolMenu } from '../page/PageTools'
import { Checkbox } from '../ui/Checkbox'
import { CustomSelect } from '../ui/CustomSelect'
import { useElementWidth } from '../ui/useElementWidth'
import { useUiChoice } from './uiChoiceContext'
import { chosenPair } from './uiDocument'
import type { UiCompareAsset, UiSpec } from './generativeUiSpec'
import { UiFigure, UiSwatches } from './UiFigures'
import './UiAssetCompare.css'

const copy = {
  'zh-CN': {
    export: '导出 CSV', copy: '复制 CSV', title: '标题', field: '属性', more: '更多',
    asset: '素材', open: '打开素材', diff: '仅看差异', equal: '已提供的属性相同', gone: '这个素材已经不在了',
    media: '类型', stage: '阶段', rating: '评分', size: '文件大小', dimensions: '尺寸',
    palette: '色板', shared: '共同标签', unique: '独有标签', unrated: '未评分',
  },
  en: {
    export: 'Export CSV', copy: 'Copy CSV', title: 'Title', field: 'Field', more: 'More',
    asset: 'Asset', open: 'Open asset', diff: 'Differences only', equal: 'All supplied attributes match', gone: 'This asset is no longer there',
    media: 'Type', stage: 'Stage', rating: 'Rating', size: 'File size', dimensions: 'Dimensions',
    palette: 'Palette', shared: 'Shared tags', unique: 'Unique tags', unrated: 'Unrated',
  },
}

function OpenAsset({ item, label }: { item: UiCompareAsset; label: string }) {
  const inRouter = useInRouterContext()
  const url = buildLibraryUrl({ asset: item.id })
  const props = {
    className: 'weft-icon-btn asset-compare-open',
    'aria-label': `${label} · ${item.title}`,
    title: label,
    children: <ArrowUpRight size={15} aria-hidden="true" />,
  }
  return inRouter ? <Link to={url} {...props} /> : <a href={url} {...props} />
}

const FALLBACK_QUERY_CLIENT = new QueryClient()

/**
 * The thing itself, as the library has it. Only the identifier of the block is used to ask for it: whatever links or addresses
 * the block carried were dropped when it was read.
 */
function Picture({ item, gone }: { item: UiCompareAsset; gone: string }) {
  const client = useContext(QueryClientContext)
  const query = useQuery({
    queryKey: queryKeys.vaultAsset(item.id),
    queryFn: ({ signal }) => getAsset(item.id, signal),
    enabled: Boolean(client), staleTime: 60_000, retry: false,
  }, client ?? FALLBACK_QUERY_CLIENT)
  const [ratio, setRatio] = useState(item.width && item.height ? item.width / item.height : 4 / 3)
  const [failed, setFailed] = useState('')
  const [frame, room] = useElementWidth<HTMLDivElement>()
  const asset = query.data
  const url = pictureUrl(asset, 'preview1024')
  return (
    <div ref={frame} className="asset-compare-picture">
      {url && url !== failed ? (
        <img src={url} alt={item.title} style={{ '--ratio': ratio } as CSSProperties} onError={() => setFailed(url)}
          onLoad={({ currentTarget: img }) => { if (img.naturalWidth && img.naturalHeight) setRatio(img.naturalWidth / img.naturalHeight) }} />
      ) : asset && !url ? <ObjectLook asset={asset} room={room} tallest={260} />
        : <span className="asset-compare-none" aria-hidden={query.isError ? undefined : true}>{query.isError && gone}</span>}
    </div>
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
    ? <span className="asset-compare-rating"><Star size={13} fill="currentColor" aria-hidden="true" />{n} / 5</span>
    : labels.unrated
  const rows: ReactNode[] = []
  const csv = [[labels.field, 'A', 'B'], [labels.title, a.title, b.title], ['ID', a.id, b.id]]
  function row(label: string, left: string | undefined, right: string | undefined, leftView?: ReactNode, rightView?: ReactNode) {
    if ((diff && left === right) || (!left && !right)) return
    csv.push([label, left ?? '', right ?? ''])
    rows.push(
      <div className="asset-compare-row" data-same={left === right || undefined} key={label}>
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
  row(labels.palette, a.colors?.join(', '), b.colors?.join(', '), a.colors && <UiSwatches colors={a.colors} />, b.colors && <UiSwatches colors={b.colors} />)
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
    <UiFigure className="asset-compare" data-testid="weft-ui-asset-compare" title={spec.title} onClick={(event) => event.stopPropagation()}
      tools={
        <>
          <Checkbox checked={diff} label={labels.diff} onCheckedChange={value => update(pair, value)} />
          <ToolMenu name="asset-compare" label={labels.more} icon={<Ellipsis size={16} />}
            items={[{ id: 'csv', label: native ? labels.copy : labels.export, icon: native ? <Copy size={14} /> : <Download size={14} />, onSelect: () => void exportCsv() }]} />
        </>
      }>
      <div className="asset-compare-row asset-compare-things">
        {[a, b].map((item, side) => (
          <div key={side} className="asset-compare-side">
            <Picture key={item.id} item={item} gone={labels.gone} />
            <div className="asset-compare-name" title={names[pair[side]]}>
              <CustomSelect
                variant="compact"
                className="asset-compare-choose"
                menuClassName="asset-compare-menu"
                align={side ? 'right' : 'left'}
                ariaLabel={`${labels.asset} ${side ? 'B' : 'A'}`}
                value={String(pair[side])}
                options={names.map((label, i) => ({ label, value: String(i) }))}
                onChange={(value) => select(side, Number(value))}
              />
              <OpenAsset item={item} label={labels.open} />
            </div>
          </div>
        ))}
      </div>
      <div aria-live="polite">
        {rows.length ? rows : <div className="asset-compare-equal">{labels.equal}</div>}
        {!diff && shared.length > 0 && (
          <div className="asset-compare-row" data-same="">
            <span className="asset-compare-label">{labels.shared}</span>
            <div className="asset-compare-both">{tags(shared)}</div>
          </div>
        )}
      </div>
    </UiFigure>
  )
}
