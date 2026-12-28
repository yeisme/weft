import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { prototypeQueryKeys, type DesignSystemDTO } from '../../api/endpoints/prototypes'
import { extractDesignSystemBrand, importDesignSystemDtcg, type DesignSystemCreatedDTO } from '../../api/endpoints/v3Interop'
import { formatActionError } from '../../api/errorMessage'
import { Choice } from '../../components/page/PageBar'
import { Button } from '../../components/ui/Button'
import { Field, Input, Textarea } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useV3InteropT, type V3InteropT } from '../../i18n/v3InteropCopy'
import { useUIStore } from '../../state/ui'
import { previewDtcgTokens, sniffHtmlColors } from '../ai/v3SpecimenModel'
import { designSystemSwatches, DTCG_SAMPLE_TEXT, parseJsonDraft } from './dtcgSample'

type DesignSystemList = { items: DesignSystemDTO[]; total: number }

/** Colours with their names, as a row of small squares. */
function Swatches({ items, testId }: { items: readonly { key: string; hex: string; testId?: string }[]; testId?: string }) {
  return (
    <ul className="weft-swatches" data-testid={testId}>
      {items.map((s) => <li key={s.key} data-testid={s.testId} title={`${s.key} · ${s.hex}`}><i style={{ background: s.hex }} /><span>{s.key}</span>{s.key !== s.hex && <small>{s.hex}</small>}</li>)}
    </ul>
  )
}

/** What a draft that can be read will bring in. */
function Parsed({ doc, t }: { doc: unknown; t: V3InteropT }) {
  const p = previewDtcgTokens(doc)
  return (
    <div data-testid="dtcg-live-parse" aria-live="polite" className="text-[12px] leading-[18px] text-[var(--ink-3)]">
      <p>{t('dtcg.parsed', { count: p.total, colors: p.colors.length })} · {p.byType.map((b) => `${b.type} ${b.count}`).join(' · ')}</p>
      {p.colors.length > 0 ? <Swatches items={p.colors.slice(0, 16).map((s) => ({ key: s.path.replace(/^color\./, ''), hex: s.hex }))} /> : <p>{t('dtcg.noColors')}</p>}
    </div>
  )
}

/** The colours in what was pasted, the most frequent first. */
function Found({ html, t }: { html: string; t: V3InteropT }) {
  const found = html.trim() ? sniffHtmlColors(html) : []
  return (
    <div data-testid="dtcg-html-sniff" aria-live="polite" className="text-[12px] leading-[18px] text-[var(--ink-3)]">
      {found.length ? <><p>{t('dtcg.sniffed', { count: found.length })}</p><Swatches items={found.map((hex) => ({ key: hex, hex }))} /></> : <p>{t('dtcg.sniffEmpty')}</p>}
    </div>
  )
}

function Made({ result, onDone, t }: { result: DesignSystemCreatedDTO; onDone: () => void; t: V3InteropT }) {
  const ds = result.design_system
  const total = previewDtcgTokens(result.snapshot?.tokens ?? {}).total
  return (
    <div data-testid="dtcg-created" className="grid gap-4">
      <div>
        <p className="text-[17px] leading-6 font-semibold text-[var(--ink)]">{ds.name}</p>
        <p className="text-[12px] leading-[18px] text-[var(--ink-3)]" title={result.snapshot?.sha256}>{total > 0 && `${t('dtcg.tokenSummary', { count: total })} · `}SHA-256 · {(result.snapshot?.sha256 ?? '').slice(0, 12)}</p>
      </div>
      <Swatches testId="dtcg-swatch-strip" items={designSystemSwatches(ds).map((s) => ({ ...s, testId: `dtcg-swatch-${s.key}` }))} />
      <div className="flex justify-end"><Button variant="primary" data-testid="dtcg-done" onClick={onDone}>{t('dtcg.done')}</Button></div>
    </div>
  )
}

/** Two ways to bring a system in: a W3C `tokens.json`, or the colours and letters of a web page. What will come in is shown while typing. */
export function DtcgBrandModal({ open, onClose, onCreated }: {
  open: boolean
  onClose: () => void
  /** Called with the new system right after it is made, so it can be chosen at once. */
  onCreated: (ds: DesignSystemDTO) => void
}) {
  const t = useV3InteropT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [mode, setMode] = useState<'import' | 'extract'>('import')
  const [name, setName] = useState('')
  const [tokens, setTokens] = useState('')
  const [url, setUrl] = useState('')
  const [html, setHtml] = useState('')
  const [made, setMade] = useState<DesignSystemCreatedDTO | null>(null)
  const draft = parseJsonDraft(tokens)
  const broken = tokens.trim() !== '' && !draft.ok
  const ready = mode === 'import' ? draft.ok : Boolean(url.trim() || html.trim())

  const make = useMutation({
    mutationFn: (): Promise<DesignSystemCreatedDTO> => (mode === 'import'
      ? importDesignSystemDtcg({ name: name.trim(), tokens_json: draft.ok ? draft.value : null })
      : extractDesignSystemBrand({ name: name.trim() || undefined, url: url.trim() || undefined, html: html.trim() || undefined })),
    onSuccess: (res) => {
      const ds = res.design_system
      // Into the list straight away, so the page shows it without waiting for the daemon.
      qc.setQueryData<DesignSystemList>(prototypeQueryKeys.designSystems, (was) => (was ? { items: [ds, ...was.items.filter((d) => d.id !== ds.id)], total: was.total + 1 } : was))
      void qc.invalidateQueries({ queryKey: prototypeQueryKeys.designSystems })
      onCreated(ds)
      setMade(res)
      pushToast({ tone: 'success', title: t('dtcg.created', { name: ds.name }) })
    },
    onError: (err) => pushToast({ tone: 'error', ...formatActionError(err, t('dtcg.failed')) }),
  })
  const close = () => { setMade(null); make.reset(); onClose() }

  return (
    <Modal open={open} onClose={close} title={t('dtcg.modalTitle')} widthClass="max-w-xl">
      <div data-testid="dtcg-brand-modal">
        {made ? <Made result={made} onDone={close} t={t} /> : (
          <div className="grid gap-4">
            <Choice wide label={t('dtcg.modalTitle')} value={mode} onChange={setMode} options={[{ value: 'import', label: t('dtcg.modeImport'), testId: 'dtcg-mode-import' }, { value: 'extract', label: t('dtcg.modeExtract'), testId: 'dtcg-mode-extract' }]} />
            <Field label={t('dtcg.name')}><Input value={name} data-testid="dtcg-name-input" placeholder={t('dtcg.namePlaceholder')} onChange={(e) => setName(e.target.value)} /></Field>
            {mode === 'import' ? (
              <>
                <Field as="div" label={t('dtcg.json')} error={broken ? t('dtcg.jsonInvalid') : undefined}
                  labelMeta={<button type="button" className="cursor-pointer text-[12px] text-[var(--signal)]" data-testid="dtcg-fill-sample" onClick={() => setTokens(DTCG_SAMPLE_TEXT)}>{t('dtcg.fillSample')}</button>}>
                  <Textarea mono rows={10} spellCheck={false} data-testid="dtcg-json-input" aria-label={t('dtcg.json')} invalid={broken} value={tokens} placeholder='{ "color": { "primary": { "$type": "color", "$value": "#B55233" } } }' onChange={(e) => setTokens(e.target.value)} />
                </Field>
                {draft.ok && <Parsed doc={draft.value} t={t} />}
              </>
            ) : (
              <>
                <Field label={t('dtcg.url')}><Input type="url" mono data-testid="dtcg-url-input" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} /></Field>
                <Field label={t('dtcg.html')} hint={t('dtcg.htmlHint')}><Textarea mono rows={7} spellCheck={false} data-testid="dtcg-html-input" placeholder="<html>…</html>" value={html} onChange={(e) => setHtml(e.target.value)} /></Field>
                <Found html={html} t={t} />
              </>
            )}
            <div className="flex justify-end gap-2">
              <Button onClick={close}>{t('common.cancel')}</Button>
              <Button variant="primary" data-testid="dtcg-submit" disabled={!ready} loading={make.isPending} onClick={() => make.mutate()}>{mode === 'import' ? t('dtcg.submitImport') : t('dtcg.submitExtract')}</Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
