import { useState, type CSSProperties } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { FileJson2, Globe, Sparkles } from 'lucide-react'
import { prototypeQueryKeys, type DesignSystemDTO } from '../../api/endpoints/prototypes'
import {
  extractDesignSystemBrand,
  importDesignSystemDtcg,
  type DesignSystemCreatedDTO,
} from '../../api/endpoints/v3Interop'
import { formatActionError } from '../../api/errorMessage'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useV3InteropT, type V3InteropT } from '../../i18n/v3InteropCopy'
import { useUIStore } from '../../state/ui'
import '../ai/v3InteropCraft.css'
import { previewDtcgTokens, sniffHtmlColors } from '../ai/v3SpecimenModel'
import { designSystemSwatches, DTCG_SAMPLE_TEXT, parseJsonDraft } from './dtcgSample'

type DtcgMode = 'import' | 'extract'
type DesignSystemList = { items: DesignSystemDTO[]; total: number }

const FIELD = 'weft-field at-well w-full rounded-[var(--radius-control)] text-xs text-[var(--ink)] outline-none placeholder:text-[var(--ink-3)]'

export interface DtcgBrandModalProps {
  open: boolean
  onClose: () => void
  /** Called with the new system right after it is created, so the studio can select it at once. */
  onCreated: (ds: DesignSystemDTO) => void
}

/**
 * Two ways to bring tokens in: import a W3C DTCG `tokens.json`, or extract a BrandKit from a page
 * URL or pasted HTML. While typing, a live readout shows what will come in (tokens by type and the
 * resolved colours, or the colours found in the HTML). Both create a new design system; it is put into
 * the list cache straight away (the specimen swaps with no refetch wait), then the list is revalidated.
 */
export function DtcgBrandModal({ open, onClose, onCreated }: DtcgBrandModalProps) {
  const t = useV3InteropT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [mode, setMode] = useState<DtcgMode>('import')
  const [name, setName] = useState('')
  const [tokensText, setTokensText] = useState('')
  const [url, setUrl] = useState('')
  const [html, setHtml] = useState('')
  const [created, setCreated] = useState<DesignSystemCreatedDTO | null>(null)
  const draft = parseJsonDraft(tokensText)
  const jsonInvalid = tokensText.trim() !== '' && !draft.ok
  const canSubmit = mode === 'import' ? draft.ok : Boolean(url.trim() || html.trim())

  const createMut = useMutation({
    mutationFn: (): Promise<DesignSystemCreatedDTO> =>
      mode === 'import'
        ? importDesignSystemDtcg({ name: name.trim(), tokens_json: draft.ok ? draft.value : null })
        : extractDesignSystemBrand({
            name: name.trim() || undefined,
            url: url.trim() || undefined,
            html: html.trim() || undefined,
          }),
    onSuccess: (res) => {
      const ds = res.design_system
      qc.setQueryData<DesignSystemList>(prototypeQueryKeys.designSystems, (prev) =>
        prev ? { items: [ds, ...prev.items.filter((d) => d.id !== ds.id)], total: prev.total + 1 } : prev,
      )
      void qc.invalidateQueries({ queryKey: prototypeQueryKeys.designSystems })
      onCreated(ds)
      setCreated(res)
      pushToast({ tone: 'success', title: t('dtcg.created', { name: ds.name }) })
    },
    onError: (err) => pushToast({ tone: 'error', ...formatActionError(err, t('dtcg.failed')) }),
  })

  const close = () => {
    setCreated(null)
    createMut.reset()
    onClose()
  }

  return (
    <Modal open={open} onClose={close} title={t('dtcg.modalTitle')} subtitle={t('dtcg.modalSubtitle')} widthClass="max-w-xl">
      <div data-testid="dtcg-brand-modal" className="space-y-3.5">
        {created ? (
          <CreatedSummary result={created} onDone={close} />
        ) : (
          <>
            <SegmentedPill
              size="xs"
              value={mode}
              onChange={setMode}
              ariaLabel={t('dtcg.button')}
              options={[
                { value: 'import', label: t('dtcg.modeImport'), icon: <FileJson2 className="h-3 w-3" />, testId: 'dtcg-mode-import' },
                { value: 'extract', label: t('dtcg.modeExtract'), icon: <Globe className="h-3 w-3" />, testId: 'dtcg-mode-extract' },
              ]}
            />
            <label className="block space-y-1">
              <span className="at-kicker block">{t('dtcg.name')}</span>
              <input
                type="text"
                value={name}
                data-testid="dtcg-name-input"
                placeholder={t('dtcg.namePlaceholder')}
                onChange={(e) => setName(e.target.value)}
                className={`${FIELD} h-8 px-3`}
              />
            </label>

            {mode === 'import' ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="at-kicker">{t('dtcg.json')}</span>
                  <Button size="xs" variant="ghost" data-testid="dtcg-fill-sample" onClick={() => setTokensText(DTCG_SAMPLE_TEXT)}>
                    <Sparkles className="h-3 w-3" />
                    <span>{t('dtcg.fillSample')}</span>
                  </Button>
                </div>
                <textarea
                  rows={10}
                  value={tokensText}
                  spellCheck={false}
                  data-testid="dtcg-json-input"
                  aria-label={t('dtcg.json')}
                  aria-invalid={jsonInvalid || undefined}
                  placeholder='{ "color": { "primary": { "$type": "color", "$value": "#B55233" } } }'
                  onChange={(e) => setTokensText(e.target.value)}
                  className={`${FIELD} p-3 font-mono text-[11px] leading-relaxed ${jsonInvalid ? 'ring-1 ring-[var(--danger)]' : ''}`}
                />
                {jsonInvalid && <p className="text-[11px] text-[var(--danger)]">{t('dtcg.jsonInvalid')}</p>}
                {draft.ok && <DtcgLiveParse doc={draft.value} t={t} />}
              </div>
            ) : (
              <div className="space-y-3">
                <label className="block space-y-1">
                  <span className="at-kicker block">{t('dtcg.url')}</span>
                  <input
                    type="url"
                    value={url}
                    data-testid="dtcg-url-input"
                    placeholder="https://"
                    onChange={(e) => setUrl(e.target.value)}
                    className={`${FIELD} h-8 px-3 font-mono text-[11px]`}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="at-kicker block">{t('dtcg.html')}</span>
                  <textarea
                    rows={7}
                    value={html}
                    spellCheck={false}
                    data-testid="dtcg-html-input"
                    placeholder="<html>…</html>"
                    onChange={(e) => setHtml(e.target.value)}
                    className={`${FIELD} p-3 font-mono text-[11px] leading-relaxed`}
                  />
                  <span className="at-caption block">{t('dtcg.htmlHint')}</span>
                </label>
                <HtmlColorSniff html={html} t={t} />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={close}>
                {t('common.cancel')}
              </Button>
              <Button variant="primary" data-testid="dtcg-submit" disabled={!canSubmit} loading={createMut.isPending} onClick={() => createMut.mutate()}>
                {mode === 'import' ? <FileJson2 className="h-3.5 w-3.5" /> : <Globe className="h-3.5 w-3.5" />}
                <span>{mode === 'import' ? t('dtcg.submitImport') : t('dtcg.submitExtract')}</span>
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

/** What a valid draft will import: tokens by `$type` and the resolved colours (aliases followed). */
function DtcgLiveParse({ doc, t }: { doc: unknown; t: V3InteropT }) {
  const p = previewDtcgTokens(doc)
  return (
    <div data-testid="dtcg-live-parse" aria-live="polite" className="at-well space-y-2 rounded-[10px] px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="at-kicker">{t('dtcg.liveParse')}</span>
        <span className="text-[11px] font-medium text-[var(--ink)]">{t('dtcg.parsed', { count: p.total, colors: p.colors.length })}</span>
        <span className="flex flex-wrap gap-1">
          {p.byType.map((b) => (
            <span key={b.type} className="rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 font-mono text-[10px] text-[var(--ink-2)]">
              {b.type} {b.count}
            </span>
          ))}
        </span>
      </div>
      {p.colors.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {p.colors.slice(0, 16).map((s, i) => (
            <li key={s.path} title={`${s.path} · ${s.hex}`} style={{ '--v3-i': i } as CSSProperties} className="v3-rise flex items-center gap-1">
              <span className="v3-swatch h-4 w-4 rounded-[5px]" style={{ backgroundColor: s.hex }} />
              <span className="font-mono text-[10px] text-[var(--ink-2)]">{s.path.replace(/^color\./, '')}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="at-caption">{t('dtcg.noColors')}</p>
      )}
    </div>
  )
}

/** The colours pasted HTML / CSS contains, most frequent first: where a brand kit extraction starts. */
function HtmlColorSniff({ html, t }: { html: string; t: V3InteropT }) {
  const found = html.trim() ? sniffHtmlColors(html) : []
  return (
    <div data-testid="dtcg-html-sniff" aria-live="polite" className="at-well space-y-1.5 rounded-[10px] px-3 py-2.5">
      {found.length === 0 ? (
        <p className="at-caption">{t('dtcg.sniffEmpty')}</p>
      ) : (
        <>
          <div className="text-[11px] font-medium text-[var(--ink)]">{t('dtcg.sniffed', { count: found.length })}</div>
          <ul className="flex flex-wrap gap-1.5">
            {found.map((hex, i) => (
              <li key={hex} style={{ '--v3-i': i } as CSSProperties} className="v3-rise flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] py-0.5 pl-0.5 pr-2">
                <span className="v3-swatch h-4 w-4 rounded-full" style={{ backgroundColor: hex }} />
                <span className="font-mono text-[10px] text-[var(--ink-2)]">{hex}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function CreatedSummary({ result, onDone }: { result: DesignSystemCreatedDTO; onDone: () => void }) {
  const t = useV3InteropT()
  const ds = result.design_system
  const swatches = designSystemSwatches(ds)
  const total = previewDtcgTokens(result.snapshot?.tokens ?? {}).total
  return (
    <div data-testid="dtcg-created" className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="at-kicker">{t('dtcg.createdKicker')}</div>
          <div className="at-section">{ds.name}</div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {total > 0 && <span className="at-folio">{t('dtcg.tokenSummary', { count: total })}</span>}
          <Badge tone="ok" title={result.snapshot?.sha256}>
            SHA-256 · {(result.snapshot?.sha256 ?? '').slice(0, 12)}
          </Badge>
        </div>
      </div>
      <div className="at-kicker">{t('dtcg.palette')}</div>
      <ul data-testid="dtcg-swatch-strip" className="flex flex-wrap gap-2.5">
        {swatches.map((s, idx) => (
          <li
            key={s.key}
            data-testid={`dtcg-swatch-${s.key}`}
            style={{ '--v3-i': idx } as CSSProperties}
            className="v3-rise at-paper flex w-[84px] flex-col overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--bg-surface)]"
          >
            <span className="block h-12 w-full" style={{ backgroundColor: s.hex, boxShadow: 'inset 0 -1px 0 var(--line)' }} />
            <span className="space-y-0.5 px-2 py-1.5">
              <span className="block truncate font-mono text-[10px] font-semibold text-[var(--ink)]">{s.key}</span>
              <span className="block truncate font-mono text-[10px] text-[var(--ink-3)]">{s.hex}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="flex justify-end">
        <Button variant="primary" data-testid="dtcg-done" onClick={onDone}>
          {t('dtcg.done')}
        </Button>
      </div>
    </div>
  )
}
