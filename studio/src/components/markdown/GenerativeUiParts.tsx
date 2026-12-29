import { useI18n } from '../../i18n'
import { UiChecklist, UiSelectList } from './GenerativeUiInteractive'
import type { UiSpec } from './generativeUiSpec'
import { UiAssetCompare } from './UiAssetCompare'
import { UiBarChart, UiCallout, UiCards, UiComparison, UiMetrics, UiTimeline } from './UiFigures'

/** One decoded spec → its figure in Studio, where lists can be ticked and choices made. */
export function UiSpecView({ spec }: { spec: UiSpec }) {
  const { locale } = useI18n()
  switch (spec.kind) {
    case 'metrics':
      return <UiMetrics spec={spec} />
    case 'bar-chart':
      return <UiBarChart spec={spec} locale={locale} />
    case 'asset-compare':
      return <UiAssetCompare spec={spec} />
    case 'comparison':
      return <UiComparison spec={spec} locale={locale} />
    case 'timeline':
      return <UiTimeline spec={spec} locale={locale} />
    case 'cards':
      return <UiCards spec={spec} />
    case 'checklist':
      return <UiChecklist spec={spec} />
    case 'select-list':
      return <UiSelectList spec={spec} />
    case 'callout':
      return <UiCallout spec={spec} locale={locale} />
  }
}
