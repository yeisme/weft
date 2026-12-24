import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { PatternCardDTO } from '../../api/endpoints/playbook'
import { HtmlPreviewFrame } from '../../components/markdown/HtmlPreviewFrame'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Button } from '../../components/ui/Button'
import { useI18nStore } from '../../i18n'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { ordered, patternText, states } from './patternText'
import { IntoDocument, References, sendToAgent, useCopyText } from './SheetActions'

function PatternStates({ matrix }: { matrix: Record<string, string> }) {
  const keys = ordered(matrix)
  const [state, setState] = useState(keys[0])
  const zh = useI18nStore((s) => s.locale === 'zh-CN')
  const t = useDeskCopy()
  return (
    <section className="space-y-2">
      <h3 className="at-title">{t('states')}</h3>
      <div className="at-well rounded-[var(--radius-card)] p-1.5">
        <div role="tablist" aria-label={t('states')} className="flex flex-wrap gap-1">
          {keys.map((key, i) => (
            <button
              key={key}
              role="tab"
              tabIndex={state === key ? 0 : -1}
              aria-selected={state === key}
              className="h-7 rounded-[8px] px-2.5 text-xs text-[var(--ink-2)] hover:text-[var(--ink)] aria-selected:bg-[var(--bg-surface)] aria-selected:font-medium aria-selected:text-[var(--ink)] max-md:h-11"
              onKeyDown={(e) => {
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
                e.preventDefault()
                const next = (i + keys.length + (e.key === 'ArrowRight' ? 1 : -1)) % keys.length
                setState(keys[next])
                e.currentTarget.parentElement?.querySelectorAll('button')[next].focus()
              }}
              onClick={() => setState(key)}
            >
              {zh ? (['默认', '空白', '加载中', '出错'][states.indexOf(key)] ?? key) : key}
            </button>
          ))}
        </div>
        <p role="tabpanel" className="whitespace-pre-wrap px-2.5 pt-2.5 pb-2">
          {matrix[state]}
        </p>
      </div>
    </section>
  )
}

export function PatternSheet({ card: c }: { card: PatternCardDTO }) {
  const [code, setCode] = useState(false)
  const copy = useCopyText()
  const t = useDeskCopy()
  const matrix = c.states_matrix ?? {}
  const keys = ordered(matrix)
  const requirement = patternText(c, t)
  return (
    <div className="max-w-[44rem] space-y-6 text-[15px]">
      {!!c.user_flow?.length && (
        <section className="space-y-2">
          <h3 className="at-title">{t('steps')}</h3>
          <ol className="space-y-2">
            {c.user_flow.map((v, i) => (
              <li key={i} className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-baseline gap-x-2">
                <span aria-hidden="true" className="at-folio text-right">
                  {i + 1}
                </span>
                <span className="whitespace-pre-wrap">{v}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      {!!keys.length && <PatternStates key={JSON.stringify(keys)} matrix={matrix} />}
      {c.layout_notes_md && (
        <section className="space-y-2">
          <h3 className="at-title">{t('layout')}</h3>
          <WeftMarkdown content={c.layout_notes_md} uiMode="readonly" showToolbar={false} hideMeta />
        </section>
      )}
      {c.snippet_html && (
        <section className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" className="max-md:h-11" onClick={() => setCode(!code)}>
              {t(code ? 'preview' : 'code')}
            </Button>
            <Button size="sm" className="max-md:h-11" onClick={() => copy(c.snippet_html!)}>
              {t('copy')} HTML
            </Button>
          </div>
          {code ? (
            <pre className="at-well overflow-auto rounded-[var(--radius-card)] p-3 font-mono text-xs whitespace-pre-wrap">
              {c.snippet_html}
            </pre>
          ) : (
            <HtmlPreviewFrame html={c.snippet_html} expanded={false} />
          )}
        </section>
      )}
      {!!c.acceptance?.length && (
        <section className="space-y-2">
          <h3 className="at-title">{t('checks')}</h3>
          <ul className="space-y-2">
            {c.acceptance.map((v, i) => (
              <li key={i} className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-baseline gap-x-2">
                <span
                  aria-hidden="true"
                  className="relative top-[2px] ml-auto h-3.5 w-3.5 rounded-[4px] border border-[var(--line-control)]"
                />
                <span className="whitespace-pre-wrap">{v}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!!c.source_asset_ids?.length && (
        <section className="space-y-2">
          <h3 className="at-title">{t('sources')}</h3>
          <References ids={c.source_asset_ids} />
        </section>
      )}
      {c.source_prototype_id && (
        <Link
          className="inline-flex items-center underline underline-offset-2 max-md:min-h-11"
          to={'/prototypes/' + encodeURIComponent(c.source_prototype_id)}
        >
          {t('screen')}
        </Link>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" size="md" className="max-md:h-11" onClick={() => sendToAgent(requirement)}>
          {t('send')}
        </Button>
        <Button size="md" className="max-md:h-11" onClick={() => copy(requirement)}>
          {t('prd')}
        </Button>
        <IntoDocument text={async () => requirement} />
      </div>
    </div>
  )
}
