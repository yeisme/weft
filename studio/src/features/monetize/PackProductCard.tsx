import { useQuery } from '@tanstack/react-query'
import { Copy, Download, Ellipsis, Eye, FileText, Globe, PackageOpen, PenLine } from 'lucide-react'
import { getProjectPackAudit } from '../../api/endpoints/projects'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { Tooltip } from '../../components/ui/Tooltip'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import '../share/delivery.css'
import { fileSize } from '../vault/FileCover'
import { evaluatePackReadiness, projectItemCount, type PackReadinessCheckId } from './monetizeCopy'

const MISSING: Record<PackReadinessCheckId, [string, string]> = {
  cover: ['封面', 'a cover'],
  summary: ['摘要', 'a summary'],
  blueprint: ['正文', 'the text'],
  assets: ['能带上的素材', 'an asset to take along'],
}

interface PackProductCardProps {
  project: CreatorProjectDTO
  /** How often it went out, as a pack or as a share. */
  exports: number
  downloading: boolean
  onExport: () => void
  onPreviewStorefront: () => void
  onCopyListing: () => void
  onDownloadPack: () => void
  onFooter: () => void
  onQuickDeploy: () => void
  onOpenBuild: () => void
}

/** One work in the index: its cover, what it is, what it still needs, and what can be done with it. */
export function PackProductCard({ project, exports, downloading, onExport, onPreviewStorefront, onCopyListing, onDownloadPack, onFooter, onQuickDeploy, onOpenBuild }: PackProductCardProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const menu = useContextMenu()
  const coverSrc = project.cover_url || (project.cover_asset_id ? resolveAssetMediaUrl(project.cover_asset_id, 'preview1024') : '')
  const check = useQuery({ queryKey: queryKeys.projectPackAudit(project.id), queryFn: ({ signal }) => getProjectPackAudit(project.id, signal), staleTime: 30_000, retry: false })
  const audit = check.data
  const assets = audit?.eligible_count ?? projectItemCount(project)
  // Nothing is called missing before the daemon has looked.
  const missing = !audit ? [] : evaluatePackReadiness(project, audit).filter((item) => !item.passed)
  // Older versions also marked brand-new empty works as shipped. Keep real delivery history intact.
  const empty = !exports && !project.sales_count && !project.showcase_url?.trim() && !project.markdown_doc?.trim() && assets === 0
  const status = !empty ? t(`stage.${project.stage}` as const)
    : check.isPending ? (zh ? '正在检查' : 'Checking')
      : !audit ? (zh ? '待核实' : 'Not checked') : (zh ? '待补内容' : 'Needs content')
  const more = `${zh ? '更多' : 'More'} · ${project.title}`
  const items = [
    { id: 'open', label: zh ? '打开正文' : 'Open the document', icon: <FileText size={16} />, onSelect: onOpenBuild },
    { id: 'copy', label: t('monetize.copyListingMd'), icon: <Copy size={16} />, onSelect: onCopyListing },
    { id: 'pack', label: zh ? '下载作品包' : 'Download the pack', icon: <PackageOpen size={16} />, disabled: downloading, onSelect: onDownloadPack },
    { id: 'footer', label: zh ? '署名和页脚…' : 'Credit and footer…', icon: <PenLine size={16} />, onSelect: onFooter },
    { id: 'line', divider: true },
    { id: 'deploy', label: zh ? '发布到网站…' : 'Publish to a website…', icon: <Globe size={16} />, onSelect: onQuickDeploy },
  ]

  return (
    <article className="weft-work" data-testid={`monetize-row-${project.id}`} onContextMenu={(e) => menu.openMenu(e)}>
      <div className="weft-work-cover" data-none={coverSrc ? undefined : ''}>
        {coverSrc ? <img src={coverSrc} alt={project.title} loading="lazy" /> : <span aria-hidden="true">{Array.from(project.title.trim())[0]?.toUpperCase()}</span>}
      </div>
      <div className="weft-work-words">
        <h2 className="weft-work-title">
          <button type="button" onClick={onOpenBuild}>{project.title}</button>
          <small data-testid={`work-status-${project.id}`}>{status}</small>
        </h2>
        {project.summary && <p className="weft-work-summary">{project.summary}</p>}
        <p className="weft-work-facts">
          <span data-testid={`pack-audit-badge-${project.id}`}>
            {zh ? `${assets} 件素材` : `${assets} ${assets === 1 ? 'asset' : 'assets'}`}{audit && audit.total_bytes > 0 ? ` · ${fileSize(audit.total_bytes)}` : ''}
          </span>
          {audit && audit.skipped_private_count > 0 && <span>{zh ? `${audit.skipped_private_count} 件私密的不带` : `${audit.skipped_private_count} private left out`}</span>}
          {exports > 0 && <span>{zh ? `导出过 ${exports} 次` : `exported ${exports === 1 ? 'once' : `${exports} times`}`}</span>}
          {project.license_tier === 'private' && <span>{t('monetize.licensePrivate')}</span>}
          {(project.tags ?? []).slice(0, 3).map((tag) => <span key={tag}>#{tag}</span>)}
        </p>
        {check.isError && !audit && (
          <button type="button" className="weft-more" onClick={() => void check.refetch()}>
            {zh ? '没能检查作品，再试一次' : 'Could not check this work. Try again'}
          </button>
        )}
        {missing.length > 0 && (
          <p className="weft-work-missing" data-testid={`work-missing-${project.id}`}>
            {zh ? '还差：' : 'Still needs: '}
            {missing.map((check, index) => (
              <span key={check.id}>
                {index > 0 && <span className="max-md:hidden">{zh ? '、' : ', '}</span>}
                <button type="button" data-testid={`pack-audit-fix-${check.id}-${project.id}`} onClick={onOpenBuild}>{MISSING[check.id][zh ? 0 : 1]}</button>
              </span>
            ))}
          </p>
        )}
        <div className="weft-work-acts">
          <Button data-testid={`monetize-export-${project.id}`} onClick={onExport}><Download size={14} />{t('common.export')}</Button>
          <div className="weft-work-quiet" data-on={menu.menu.open || undefined}>
            <button type="button" className="weft-tool" data-testid={`monetize-preview-${project.id}`} onClick={onPreviewStorefront}><Eye size={15} strokeWidth={1.8} /><span>{t('monetize.storefrontPreview')}</span></button>
            <Tooltip label={more}>
              <button type="button" className="weft-icon-btn" data-testid={`monetize-more-${project.id}`} aria-haspopup="menu" aria-expanded={menu.menu.open} aria-label={more}
                onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); menu.openAt(box.left, box.bottom + 4) }}><Ellipsis size={16} /></button>
            </Tooltip>
          </div>
        </div>
      </div>
      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} items={items} ariaLabel={project.title} testId={`monetize-menu-${project.id}`} />
    </article>
  )
}
