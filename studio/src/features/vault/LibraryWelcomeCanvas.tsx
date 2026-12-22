import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { FolderInput, Layers, PackageOpen, Plus, Upload } from 'lucide-react'
import { formatActionError } from '../../api/errorMessage'
import { importPack } from '../../api/endpoints/projects'
import { seedStarterWorkspace } from '../../api/endpoints/vault'
import { Button } from '../../components/ui/Button'
import { PAPER_SWATCHES } from '../../design/swatches'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ImportWizardModal } from './ImportWizardModal'
import { useImportWizardT } from './importWizardCopy'
import { WelcomePinnedSpaces } from './WelcomePinnedSpaces'

interface LibraryWelcomeCanvasProps {
  readOnly: boolean
  onCaptureSpark: () => void
  onPickFiles: () => void
}

// A small engraving made of four bundles of thread, using the paper palette.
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

export function LibraryWelcomeCanvas({
  readOnly,
  onCaptureSpark,
  onPickFiles,
}: LibraryWelcomeCanvasProps) {
  const { t, locale } = useI18n()
  const wt = useImportWizardT()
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
    <div
      data-testid="library-welcome-canvas"
      className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 pt-6 pb-24"
    >
      <input
        ref={packInputRef}
        type="file"
        accept=".weftpack,.zip"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void handleImportPack(file)
        }}
      />

      <div className="my-auto w-full max-w-[568px] shrink-0">
        <section className="weft-stage overflow-hidden rounded-[18px] border border-[var(--line)] bg-[var(--bg-surface)]">
          <WovenRibbon />
          <div className="px-5 pt-3 pb-6 sm:px-7">
            <h2 className="text-[23px] font-semibold tracking-tight text-[var(--ink)]">
              {readOnly ? (locale === 'zh-CN' ? '这个素材库还没有内容' : 'This library is empty') : t('library.welcomeTitle')}
            </h2>
            {!readOnly && <>
              <p className="mt-2 text-[13px] leading-relaxed text-[var(--ink-2)]">{t('library.welcomeDesc')}</p>
              <div className="mt-5 flex flex-wrap gap-2">
                <Button size="md" variant="primary" data-testid="welcome-capture-btn" onClick={onCaptureSpark}>
                  <Plus size={14} />{t('library.welcomeCaptureSpark')}
                </Button>
                <Button size="md" data-testid="welcome-files-btn" onClick={onPickFiles}>
                  <Upload size={14} />{t('capture.pickFiles')}
                </Button>
              </div>
            </>}
          </div>
          {!readOnly && <div className="flex flex-wrap gap-1 border-t border-[var(--line)] bg-[var(--bg-well)]/50 px-3 py-2 sm:px-4">
            <Button variant="ghost" data-testid="welcome-seed-btn" loading={seeding} onClick={() => void handleSeedStarter()}>
              {!seeding && <Layers size={14} />}{seeding ? t('library.welcomeLoadingStarter') : t('library.welcomeLoadStarter')}
            </Button>
            <Button variant="ghost" data-testid="welcome-import-pack-btn" loading={importing} onClick={() => packInputRef.current?.click()}>
              {!importing && <PackageOpen size={14} />}{t('library.welcomeImportPack')}
            </Button>
            <Button variant="ghost" data-testid="welcome-migrate-import-btn" onClick={() => setImportWizardOpen(true)}>
              <FolderInput size={14} />{wt('trigger')}
            </Button>
          </div>}
        </section>
        <WelcomePinnedSpaces />
      </div>
      {importWizardOpen && (
        <ImportWizardModal
          open
          onClose={() => setImportWizardOpen(false)}
          onImported={invalidateAll}
        />
      )}
    </div>
  )
}
