import { useQuery } from '@tanstack/react-query'
import { FileText, Plus, Trash2 } from 'lucide-react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { listProjects } from '../../api/endpoints/projects'
import type { CreatorProjectDTO, ProjectStage } from '../../api/types.gen'
import { WeftIconDisplay } from '../../components/icons/IconPicker'
import { DocsIcon } from '../../components/icons/places'
import { readDocFrontmatter } from '../../components/markdown/docPresentation'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { useDocSheets } from '../../features/build/docSheets'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { buildBuildUrl } from '../router'
import { RailRow } from './RailRow'

/** What is being written first, what is only an idea last. */
const STAGES: readonly ProjectStage[] = ['building', 'realized', 'monetized', 'idea']

/** Every document by name, under how far it is. */
export function DocsRail() {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const asked = useSearchParams()[0].get('project')
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const { data } = useQuery({ queryKey: queryKeys.projectsAll, queryFn: ({ signal }) => listProjects(undefined, signal) })
  const menu = useContextMenu<CreatorProjectDTO>()
  const docs = data?.items ?? []
  // Without a name in the address the page shows the first one.
  const here = decodeURIComponent(pathname.split('/')[2] ?? '') || asked || docs[0]?.id
  const chosen = menu.menu.data
  const make = () => useDocSheets.setState({ making: true })
  const open = (doc: CreatorProjectDTO) => navigate(buildBuildUrl(doc.id))
  return (
    <>
      {STAGES.map((stage) => {
        const mine = docs.filter((doc) => doc.stage === stage)
        return mine.length > 0 && (
          <div key={stage} className="weft-rail-group" data-testid={`docs-rail-${stage}`}>
            <div className="weft-rail-heading"><span>{t(`stage.${stage}`)}</span></div>
            {mine.map((doc) => (
              <RailRow key={doc.id} testId={`docs-rail-${doc.id}`} label={doc.title} active={doc.id === here} onClick={() => open(doc)} onContextMenu={(e) => menu.openMenu(e, doc)}
                icon={<WeftIconDisplay icon={readDocFrontmatter(doc.markdown_doc ?? '').icon} fallback={<DocsIcon />} iconClassName="h-[18px] w-[18px]" emojiClassName="w-[18px] text-center text-[14px] leading-none" />} />
            ))}
          </div>
        )
      })}
      {!readOnly && data && (
        <div className="weft-rail-group">
          <button type="button" className="weft-rail-row weft-rail-extra" data-testid="docs-rail-new" onClick={make}><Plus size={16} strokeWidth={1.9} aria-hidden="true" /><span className="weft-rail-name">{docs.length ? t('build.newProject') : zh ? '还没有文档，点这里新建' : 'No documents yet. Start one.'}</span></button>
        </div>
      )}
      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={chosen?.title} testId="docs-rail-menu" items={chosen ? [
        { id: 'open', label: zh ? '打开' : 'Open', icon: <FileText size={16} />, onSelect: () => open(chosen) },
        ...(readOnly ? [] : [{ id: 'line', divider: true }, { id: 'delete', label: t('common.delete'), icon: <Trash2 size={16} />, danger: true, onSelect: () => useDocSheets.setState({ deleting: chosen }) }]),
      ] : []} />
    </>
  )
}
