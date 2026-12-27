import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronRight, FolderInput, Layers, Loader2, PackageOpen, Plus, Upload, type LucideIcon } from 'lucide-react'
import { formatActionError } from '../../api/errorMessage'
import { importPack } from '../../api/endpoints/projects'
import { seedStarterWorkspace } from '../../api/endpoints/vault'
import { Button } from '../../components/ui/Button'
import { PAPER_SWATCHES } from '../../design/swatches'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ImportWizardModal } from './ImportWizardModal'
import '../../components/page/page.css'
import './welcome.css'

interface LibraryWelcomeCanvasProps {
  readOnly: boolean
  onCaptureSpark: () => void
  onPickFiles: () => void
}

// Four bundles of thread that cross: the one drawing on the first page.
const swatchHex = (id: string) => PAPER_SWATCHES.find((swatch) => swatch.id === id)?.hex ?? PAPER_SWATCHES[0].hex
const THREAD_COLORS = [swatchHex('plum'), swatchHex('azurite'), swatchHex('ochre'), swatchHex('sage')]

function WovenRibbon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 568 118" className="block w-full" fill="none">
      {THREAD_COLORS.map((color, bundle) => (
        <g key={color} stroke={color} strokeWidth=".8" opacity=".83">
          {Array.from({ length: 11 }, (_, strand) => {
            const k = bundle * 11 + strand
            return <path key={k} d={`M -4 ${108 - k * 1.65}
              C 120 ${110 - k * 2.6}, 148 ${-44 + k * 3.9}, 274 ${54 + k * .94}
              S 460 ${90 - k * 3.9}, 572 ${18 + k * 1.75}`} />
          })}
        </g>
      ))}
    </svg>
  )
}

function Way({ testId, Icon, name, about, busy = false, onGo }: { testId: string; Icon: LucideIcon; name: string; about: string; busy?: boolean; onGo: () => void }) {
  return (
    <div className="weft-line" data-tall="">
      <span className="weft-line-sign">{busy ? <Loader2 size={18} className="motion-safe:animate-spin" /> : <Icon size={18} strokeWidth={1.7} aria-hidden="true" />}</span>
      <div className="weft-line-words"><button type="button" className="weft-line-reach" data-testid={testId} disabled={busy} onClick={onGo}>{name}</button><small data-wrap="">{about}</small></div>
      <ChevronRight size={16} strokeWidth={1.8} className="flex-none text-[var(--ink-3)]" aria-hidden="true" />
    </div>
  )
}

/** The first page of an empty library: what to do first, and the other ways to begin. */
export function LibraryWelcomeCanvas({ readOnly, onCaptureSpark, onPickFiles }: LibraryWelcomeCanvasProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const packInputRef = useRef<HTMLInputElement>(null)
  const [seeding, setSeeding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [importWizardOpen, setImportWizardOpen] = useState(false)

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.tags })
    void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.insights })
  }

  const handleSeedStarter = async () => {
    if (readOnly || seeding) return
    setSeeding(true)
    try {
      const res = await seedStarterWorkspace()
      invalidateAll()
      pushToast({
        tone: 'success',
        title: t('library.welcomeSeededToast', {
          assets: res.asset_count,
          projects: res.project_count,
        }),
      })
    } catch (error) {
      pushToast({ tone: 'error', ...formatActionError(error, t('common.actionFailed')) })
    } finally {
      setSeeding(false)
    }
  }

  const handleImportPack = async (file: File) => {
    if (readOnly || importing) return
    setImporting(true)
    try {
      const res = await importPack(file, false)
      invalidateAll()
      pushToast({
        tone: 'success',
        title: t('monetize.importedToast', {
          assets: res.imported ?? 0,
          projects: res.projects_imported ?? 0,
        }),
      })
    } catch (error) {
      pushToast({ tone: 'error', ...formatActionError(error, t('common.actionFailed')) })
    } finally {
      setImporting(false)
    }
  }

  return (
    <div data-testid="library-welcome-canvas" className="weft-welcome">
      <input ref={packInputRef} type="file" accept=".weftpack,.zip" className="hidden" onChange={(e) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (file) void handleImportPack(file)
      }} />
      <section>
        <WovenRibbon />
        <h2>{readOnly ? (zh ? '这个素材库还没有内容' : 'This library is empty') : t('library.welcomeTitle')}</h2>
        {!readOnly && (
          <>
            <p>{t('library.welcomeDesc')}</p>
            <div className="weft-welcome-go">
              <Button size="md" variant="primary" data-testid="welcome-capture-btn" onClick={onCaptureSpark}><Plus size={15} />{t('library.welcomeCaptureSpark')}</Button>
              <Button size="md" variant="secondary" data-testid="welcome-files-btn" onClick={onPickFiles}><Upload size={15} />{t('capture.pickFiles')}</Button>
            </div>
            <div className="weft-welcome-ways">
              <Way testId="welcome-migrate-import-btn" Icon={FolderInput} name={zh ? '从别处迁入' : 'Move in from elsewhere'} onGo={() => setImportWizardOpen(true)}
                about={zh ? 'Eagle、Obsidian、浏览器书签，或电脑上的一个文件夹' : 'Eagle, Obsidian, browser bookmarks, or a folder on this computer'} />
              <Way testId="welcome-import-pack-btn" Icon={PackageOpen} name={zh ? '打开素材包' : 'Open a pack'} busy={importing} onGo={() => packInputRef.current?.click()}
                about={zh ? '别人用 Weft 导出、发给你的 .weftpack' : 'A .weftpack somebody exported from Weft and sent you'} />
              <Way testId="welcome-seed-btn" Icon={Layers} name={zh ? '先放一套示例' : 'Start with examples'} busy={seeding} onGo={() => void handleSeedStarter()}
                about={zh ? '几份素材和文档，看看这里能做什么，不想要了可以删掉' : 'A few assets and documents to look around with. Delete them whenever you like.'} />
            </div>
          </>
        )}
      </section>
      {importWizardOpen && <ImportWizardModal open onClose={() => setImportWizardOpen(false)} onImported={invalidateAll} />}
    </div>
  )
}
