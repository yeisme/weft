import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Loader2, PackageOpen, Plus, Sparkles, Upload } from 'lucide-react'
import { importPack } from '../../api/endpoints/projects'
import { seedStarterWorkspace } from '../../api/endpoints/vault'
import { Button } from '../../components/ui/Button'
import { PAPER_SWATCHES } from '../../design/swatches'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { WelcomePinnedSpaces } from './WelcomePinnedSpaces'

interface LibraryWelcomeCanvasProps {
  readOnly: boolean
  onCaptureSpark: () => void
  onPickFiles: () => void
}

// Shared identity swatches (design system §2.7) colour the four creator-loop dots.
const swatchHex = (id: string) => PAPER_SWATCHES.find((swatch) => swatch.id === id)?.hex ?? PAPER_SWATCHES[0].hex
const LOOP_DOTS = [swatchHex('plum'), swatchHex('azurite'), swatchHex('ochre'), swatchHex('sage')]

const LOOP_STEPS = [
  { num: '01', dot: LOOP_DOTS[0], key: 'library.welcomeStep1' },
  { num: '02', dot: LOOP_DOTS[1], key: 'library.welcomeStep2' },
  { num: '03', dot: LOOP_DOTS[2], key: 'library.welcomeStep3' },
  { num: '04', dot: LOOP_DOTS[3], key: 'library.welcomeStep4' },
] as const

export function LibraryWelcomeCanvas({
  readOnly,
  onCaptureSpark,
  onPickFiles,
}: LibraryWelcomeCanvasProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const packInputRef = useRef<HTMLInputElement>(null)
  const [seeding, setSeeding] = useState(false)
  const [importing, setImporting] = useState(false)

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
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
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
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setImporting(false)
    }
  }

  return (
    <div
      data-testid="library-welcome-canvas"
      className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 pt-10 pb-24"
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

      <div className="weft-stage w-full max-w-[568px] overflow-hidden rounded-[18px] bg-[var(--bg-surface)]">
        {/* Top quiet hairline header */}
        <div className="flex items-center justify-between border-b border-[var(--line)] bg-[var(--bg-rail)]/65 px-5 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-5 w-5 items-center justify-center rounded-[6px] bg-[var(--accent)] font-mono text-[10px] font-bold text-[var(--accent-fg)]">
              W
            </span>
            <span className="font-mono text-[10.5px] font-medium tracking-wider text-[var(--ink-3)]">
              {t('library.welcomeEyebrow')}
            </span>
          </div>
          <div className="flex items-center gap-1.5" aria-hidden="true">
            {LOOP_STEPS.map((s) => (
              <span
                key={s.num}
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: s.dot }}
              />
            ))}
          </div>
        </div>

        {/* Center Editorial Copy + Actions */}
        <div className="px-6 py-7">
          <h2 className="text-[18px] font-semibold tracking-tight text-[var(--ink)]">
            {t('library.welcomeTitle')}
          </h2>
          <p className="mt-2 text-[13px] leading-relaxed text-[var(--ink-2)]">
            {t('library.welcomeDesc')}
          </p>

          {!readOnly && (
            <div className="mt-6 flex flex-wrap items-center gap-2">
              <Button
                size="md"
                variant="primary"
                data-testid="welcome-seed-btn"
                disabled={seeding}
                onClick={() => void handleSeedStarter()}
              >
                {seeding ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>
                  {seeding ? t('library.welcomeLoadingStarter') : t('library.welcomeLoadStarter')}
                </span>
              </Button>

              <Button
                size="md"
                variant="secondary"
                data-testid="welcome-capture-btn"
                onClick={onCaptureSpark}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('library.welcomeCaptureSpark')}</span>
              </Button>

              <Button
                size="md"
                variant="secondary"
                data-testid="welcome-import-pack-btn"
                disabled={importing}
                onClick={() => packInputRef.current?.click()}
              >
                {importing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <PackageOpen className="h-3.5 w-3.5" />
                )}
                <span>{t('library.welcomeImportPack')}</span>
              </Button>
            </div>
          )}

          {!readOnly && (
            <div className="mt-4 flex items-center gap-2 text-[11px] text-[var(--ink-3)]">
              <button
                type="button"
                onClick={onPickFiles}
                className="inline-flex items-center gap-1 text-[var(--ink-2)] underline decoration-[var(--line-strong)] underline-offset-2 hover:text-[var(--ink)] cursor-pointer"
              >
                <Upload className="h-3 w-3" />
                <span>{t('capture.pickFiles')}</span>
              </button>
              <span>·</span>
              <span className="truncate">{t('library.welcomeDropWhisper')}</span>
            </div>
          )}
        </div>

        {/* 4-Stage Creator Loop Footer */}
        <div className="grid grid-cols-2 divide-x divide-y divide-[var(--line)] border-t border-[var(--line)] bg-[var(--bg-canvas)]/75 sm:grid-cols-4 sm:divide-y-0">
          {LOOP_STEPS.map((step) => (
            <div key={step.num} className="flex items-center gap-2 px-3.5 py-2.5 text-[11px]">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: step.dot }}
              />
              <span className="font-mono text-[10px] text-[var(--ink-3)]">{step.num}</span>
              <span className="truncate font-medium text-[var(--ink-2)]">{t(step.key)}</span>
            </div>
          ))}
        </div>
      </div>

      <WelcomePinnedSpaces />

      {/* Keyboard Whisper Bar */}
      <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 font-mono text-[10.5px] text-[var(--ink-3)]">
        <span>⌘K {t('common.search')}</span>
        <span>⌘N {t('query.capture')}</span>
        <span>Space {t('shortcuts.quickLook')}</span>
        <span>1–5 {t('shortcuts.rate')}</span>
        <span>⌘Z {t('common.undo')}</span>
      </div>
    </div>
  )
}
