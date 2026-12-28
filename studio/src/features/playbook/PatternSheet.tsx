import { useState } from 'react'
import { ArrowUpRight, Code2, Copy, Eye, SendHorizontal } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { PatternCardDTO } from '../../api/endpoints/playbook'
import { HtmlPreviewFrame } from '../../components/markdown/HtmlPreviewFrame'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Part } from '../../components/page/Part'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { CardPage, type OpenCard } from './CardPage'
import { ordered, patternText, useStateNames } from './patternText'
import { IntoDocument, References, sendToAgent, useCopyText } from './SheetActions'
import './readingDesk.css'

/** How something is done: its steps, what it looks like in every state, and how to tell that it works. */
export function PatternSheet({ card, ...page }: OpenCard<PatternCardDTO>) {
  const [code, setCode] = useState(false)
  const copy = useCopyText()
  const t = useDeskCopy()
  const nameOf = useStateNames()
  const matrix = card.states_matrix ?? {}
  const keys = ordered(matrix)
  const requirement = patternText(card, t)
  return (
    <CardPage card={card} {...page} main={{ label: t('send'), icon: <SendHorizontal size={15} />, onClick: () => sendToAgent(requirement), testId: 'pb-send-btn' }}
      tools={(
        <>
          <button type="button" className="weft-tool" aria-label={t('prd')} onClick={() => void copy(requirement)}><Copy size={16} strokeWidth={1.8} /><span>{t('prd')}</span></button>
          <IntoDocument text={async () => requirement} />
        </>
      )}>
      {card.user_flow?.length > 0 && <Part name={t('steps')}><ol className="weft-steps">{card.user_flow.map((step, i) => <li key={i}><b>{i + 1}</b><span className="whitespace-pre-wrap">{step}</span></li>)}</ol></Part>}
      {keys.length > 0 && <Part name={t('states')}><dl className="weft-pairs" aria-label={t('states')}>{keys.map((key) => <div key={key}><dt>{nameOf(key)}</dt><dd className="whitespace-pre-wrap">{matrix[key]}</dd></div>)}</dl></Part>}
      {card.layout_notes_md && <Part name={t('layout')}><div className="pb-notes"><WeftMarkdown content={card.layout_notes_md} uiMode="readonly" showToolbar={false} hideMeta /></div></Part>}
      {card.snippet_html && (
        <Part name={t('example')}>
          <div className="pb-snippet">{code ? <pre>{card.snippet_html}</pre> : <HtmlPreviewFrame html={card.snippet_html} expanded={false} />}</div>
          <div className="weft-under">
            <button type="button" className="weft-tool" onClick={() => setCode(!code)}>{code ? <Eye size={16} strokeWidth={1.8} /> : <Code2 size={16} strokeWidth={1.8} />}<span>{t(code ? 'preview' : 'code')}</span></button>
            <button type="button" className="weft-tool" onClick={() => void copy(card.snippet_html!)}><Copy size={16} strokeWidth={1.8} /><span>{t('copyHtml')}</span></button>
          </div>
        </Part>
      )}
      {card.acceptance?.length > 0 && <Part name={t('checks')}><ul className="weft-steps">{card.acceptance.map((check, i) => <li key={i}><i aria-hidden="true" /><span className="whitespace-pre-wrap">{check}</span></li>)}</ul></Part>}
      {card.source_asset_ids?.length > 0 && <Part name={t('sources')}><References ids={card.source_asset_ids} /></Part>}
      {card.source_prototype_id && <Part name={t('madeFrom')}><Link className="weft-more" to={`/prototypes/${encodeURIComponent(card.source_prototype_id)}`}>{t('screen')}<ArrowUpRight size={14} aria-hidden="true" /></Link></Part>}
    </CardPage>
  )
}
