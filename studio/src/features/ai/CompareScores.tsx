import { useState, type CSSProperties } from 'react'
import { ChevronRight, Radar } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { Choice } from '../../components/page/PageBar'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { CompareFace } from './CompareFace'
import {
  computeQuadrantCoords, DECISION_MODEL_IDS, DECISION_WEIGHT_PRESET_IDS, getWeightPresetLabel, modelLooksAt, modelTitle,
  type DecisionEvaluation, type DecisionModelId, type DecisionWeightPreset,
} from './decisionModels'
import { DECISION_CHART_COLORS, DecisionRadarChart } from './DecisionRadarChart'

interface CompareScoresProps {
  assets: readonly AssetDTO[]
  evaluations: ReadonlyMap<string, DecisionEvaluation>
  model: DecisionModelId
  onModel: (model: DecisionModelId) => void
  /** Empty when the candidates were weighted differently. */
  preset: DecisionWeightPreset | ''
  onPreset: (preset: DecisionWeightPreset) => void
  onScore: (assetId: string, criterion: string, score: number) => void
}

/** A table: the candidates are its columns, what is judged its rows, and the sum is at the foot. A chart comes on asking. */
export function CompareScores({ assets, evaluations, model, onModel, preset, onPreset, onScore }: CompareScoresProps) {
  const { locale } = useI18n()
  const zh = locale === 'zh-CN'
  const [chart, setChart] = useState(false)
  const [hovered, setHovered] = useState<string | null>(null)
  const rows = evaluations.get(assets[0]?.id ?? '')?.criteria ?? []
  const best = Math.max(...assets.map((a) => evaluations.get(a.id)?.totalScore ?? 0))
  return (
    <div className="weft-scores-view">
      <div className="weft-scores-ways">
        <CustomSelect value={model} onChange={(next) => onModel(next as DecisionModelId)} dataTestId="matrix-model" ariaLabel={zh ? '看什么' : 'What to look at'} className="w-64 max-w-full"
          options={DECISION_MODEL_IDS.map((id) => ({ value: id, label: modelTitle(id, locale), description: modelLooksAt(id, locale) }))} />
        <Choice label={zh ? '更看重什么' : 'What counts more'} value={preset as DecisionWeightPreset} onChange={onPreset}
          options={DECISION_WEIGHT_PRESET_IDS.map((value) => ({ value, label: getWeightPresetLabel(value, locale), testId: `matrix-preset-${value}` }))} />
      </div>
      <div className="weft-scores-scroll">
        <table className="weft-scores" data-many={assets.length > 3 || undefined} style={{ '--columns': assets.length } as CSSProperties}>
          <thead>
            <tr>
              <td />
              {assets.map((asset) => (
                <th key={asset.id} scope="col"><CompareFace asset={asset} large /><span title={asset.title}>{asset.title || asset.id}</span></th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row">{row.label}<small>{Math.round(row.weight * 100)}%</small></th>
                {assets.map((asset) => {
                  const cell = evaluations.get(asset.id)?.criteria.find((c) => c.key === row.key)
                  if (!cell) return <td key={asset.id} />
                  return (
                    <td key={asset.id}>
                      <output>{cell.score}</output>
                      <input type="range" min={0} max={100} value={cell.score} className="weft-range" style={{ '--share': `${cell.score}%` } as CSSProperties}
                        data-testid={`matrix-slider-${asset.id}-${row.key}`} aria-label={`${asset.title || asset.id} ${row.label}`} title={cell.hint}
                        onChange={(e) => onScore(asset.id, row.key, Number(e.target.value))} />
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{zh ? '总分' : 'Total'}</th>
              {assets.map((asset) => {
                const sum = evaluations.get(asset.id)
                return (
                  <td key={asset.id} data-best={sum?.totalScore === best || undefined}>
                    <b data-testid={`matrix-score-${asset.id}`}>{sum?.totalScore}</b>
                    <small>{sum?.verdictLabel}</small>
                  </td>
                )
              })}
            </tr>
          </tfoot>
        </table>
      </div>
      <button type="button" className="weft-more" data-testid="matrix-show-chart" aria-expanded={chart} onClick={() => setChart(!chart)}>
        <Radar size={15} strokeWidth={1.8} aria-hidden="true" />{zh ? '看成图' : 'Show as a chart'}<ChevronRight size={14} />
      </button>
      {chart && (
        <DecisionRadarChart testIdPrefix="matrix-radar" hoveredSeriesId={hovered} onHoverSeries={setHovered}
          axes={rows.map((row) => ({ key: row.key, label: row.label }))}
          series={assets.map((asset, i) => {
            const sum = evaluations.get(asset.id)
            return { id: asset.id, label: asset.title || asset.id, scores: rows.map((row) => sum?.criteria.find((c) => c.key === row.key)?.score ?? 50), colorToken: DECISION_CHART_COLORS[i % DECISION_CHART_COLORS.length], quadrant: sum ? computeQuadrantCoords(sum) : { value: 50, feasibility: 50 } }
          })} />
      )}
    </div>
  )
}
