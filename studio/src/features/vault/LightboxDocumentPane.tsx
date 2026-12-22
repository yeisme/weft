import { useQuery } from '@tanstack/react-query'
import { AlertTriangle } from 'lucide-react'
import {
  listTranslations,
  translationQueryKeys,
  type TranslationLocale,
} from '../../api/endpoints/translate'
import type { AssetDTO } from '../../api/types.gen'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { BilingualBar, type BilingualViewMode } from '../../components/translation/BilingualBar'
import { useCraftT } from '../../i18n/craftCopy'
import { useCraftT as useM18CraftT } from '../../i18n/m18CraftCopy'
import { useI18n } from '../../i18n'
import { useElementWidth } from '../../components/ui/useElementWidth'

/**
 * Source and translation sit side by side once the grid is this wide (two panes of ~378px). The
 * grid is measured with a ResizeObserver rather than made a CSS container: `WeftMarkdown` renders
 * `position: fixed` popovers (live block gutter, asset preview), and a container could become their
 * containing block in some engines. The lightbox pane also sits beside the right drawer, so the
 * window width says nothing about the room the grid has.
 */
export const BILINGUAL_SPLIT_MIN_WIDTH = 768

interface LightboxDocumentPaneProps {
  asset: AssetDTO
  readOnly: boolean
  bilingualView: BilingualViewMode
  onViewChange: (next: BilingualViewMode) => void
  onSelectAssetId?: (assetId: string) => void
}

/** Source / translated markdown panes for document assets, with the bilingual switcher. */
export function LightboxDocumentPane({
  asset,
  readOnly,
  bilingualView,
  onViewChange,
  onSelectAssetId,
}: LightboxDocumentPaneProps) {
  const { locale } = useI18n()
  const { ct } = useCraftT()
  const m18t = useM18CraftT()
  const [gridRef, gridWidth] = useElementWidth<HTMLDivElement>()
  const translationsQuery = useQuery({
    queryKey: translationQueryKeys.entity('asset', asset.id),
    queryFn: ({ signal }) => listTranslations('asset', asset.id, signal),
    retry: false,
    staleTime: 20_000,
  })
  const translations = translationsQuery.data?.items ?? []
  const targetLocale: TranslationLocale =
    bilingualView === 'zh-CN' || bilingualView === 'en'
      ? bilingualView
      : locale === 'zh-CN'
        ? 'en'
        : 'zh-CN'
  const activeTr = translations.find((tr) => tr.locale === targetLocale)
  const translatedMarkdown = activeTr
    ? [
        activeTr.title ? `# ${activeTr.title}` : '',
        activeTr.summary ? `> ${activeTr.summary}` : '',
        activeTr.markdown_doc || activeTr.note || '',
      ]
        .filter(Boolean)
        .join('\n\n')
    : ''
  const sourceMarkdown = [
    asset.title ? `# ${asset.title}` : '',
    asset.summary ? `> ${asset.summary}` : '',
    asset.note || asset.excerpt || '',
  ]
    .filter(Boolean)
    .join('\n\n')
  const targetLabel = targetLocale === 'zh-CN' ? '中文' : 'English'
  const splitPanes = bilingualView === 'bilingual' && gridWidth >= BILINGUAL_SPLIT_MIN_WIDTH
  const paneClass =
    'flex min-h-0 flex-col overflow-hidden rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)]'
  const headClass =
    'flex items-center justify-between border-b border-[var(--line)] bg-[var(--bg-rail)] px-3 py-1.5 text-[10px] font-medium text-[var(--ink-2)]'

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] px-6 pb-[max(4rem,var(--lightbox-bottom-clear,0px))] pt-16 max-md:px-3 max-md:pt-14">
      <div className="weft-glass absolute left-1/2 top-3 z-10 w-max max-w-[calc(100%-260px)] -translate-x-1/2 rounded-[8px] px-2 py-1 max-md:left-3 max-md:top-[52px] max-md:max-w-[calc(100%-24px)] max-md:translate-x-0">
        <BilingualBar
          entityType="asset"
          entityId={asset.id}
          activeView={bilingualView}
          onChangeView={onViewChange}
          translations={translations}
          bilingualTarget={targetLocale}
          readOnly={readOnly}
          compact
          allowBilingualSplit
        />
      </div>

      <div
        ref={gridRef}
        data-testid="lightbox-document-grid"
        className={`mx-auto grid min-h-0 w-full max-w-5xl flex-1 gap-3 overflow-hidden ${
          splitPanes ? 'grid-cols-2' : 'grid-cols-1'
        }`}
      >
        {bilingualView === 'bilingual' && (
          <div className={paneClass}>
            <div className={headClass}>{ct('bilingual.leftSource')}</div>
            <div className="min-h-0 flex-1 overflow-auto p-4">
              <WeftMarkdown
                content={sourceMarkdown}
                showToolbar={false}
                onAssetClick={onSelectAssetId}
              />
            </div>
          </div>
        )}
        <div className={paneClass}>
          <div className={headClass}>
            <span>{targetLabel}</span>
            {activeTr?.stale && <span className="text-[var(--star)]">{ct('bilingual.stale')}</span>}
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-4">
            {translatedMarkdown ? (
              <WeftMarkdown
                content={translatedMarkdown}
                showToolbar={bilingualView !== 'bilingual'}
                onAssetClick={onSelectAssetId}
              />
            ) : (
              <div className="flex h-full items-center justify-center p-6 text-center text-xs text-[var(--ink-3)]">
                {translationsQuery.isError ? (
                  <span
                    className="inline-flex items-center gap-2 text-[var(--danger)]"
                    role="alert"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {m18t('errorBody')}
                    <button
                      type="button"
                      className="font-medium underline underline-offset-2 cursor-pointer"
                      onClick={() => void translationsQuery.refetch()}
                    >
                      {m18t('retry')}
                    </button>
                  </span>
                ) : (
                  ct('bilingual.emptyHint', { locale: targetLabel })
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
