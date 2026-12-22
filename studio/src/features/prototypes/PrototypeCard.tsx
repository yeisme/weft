import { Link } from 'react-router-dom'
import {
  FileSpreadsheet, Layers, Monitor, Palette, Presentation, Smartphone, Tablet, Trash2, Wrench,
} from 'lucide-react'
import type { PrototypeDTO } from '../../api/endpoints/prototypes'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT, type ProtoPlaybookKey } from '../../i18n/protoPlaybookCopy'
import { prototypeCardCopy } from './prototypeCardCopy'

const KINDS: Record<string, { Icon: typeof Layers; label: ProtoPlaybookKey }> = {
  prototype: { Icon: Layers, label: 'proto.kindPrototype' },
  deck: { Icon: Presentation, label: 'proto.kindDeck' },
  decision_room: { Icon: FileSpreadsheet, label: 'proto.kindDecisionRoom' },
  visual_kit: { Icon: Palette, label: 'proto.kindVisualKit' },
  micro_tool: { Icon: Wrench, label: 'proto.kindMicroTool' },
}

const DEVICES: Record<string, { Icon: typeof Monitor; label: ProtoPlaybookKey }> = {
  desktop: { Icon: Monitor, label: 'proto.deviceDesktop' },
  tablet: { Icon: Tablet, label: 'proto.deviceTablet' },
  mobile: { Icon: Smartphone, label: 'proto.deviceMobile' },
}

/**
 * A prototype in the hub: the same card as in the Library. Kind on top, serif title, two lines of plain text, one
 * metadata line. The title is a real link stretched over the card, so it opens by keyboard and in a new tab.
 */
export function PrototypeCard({ item, onDelete }: { item: PrototypeDTO; onDelete: () => void }) {
  const t = useProtoPlaybookT()
  const locale = useI18nStore((s) => s.locale)
  const { title, summary, summaryIsMeta } = prototypeCardCopy(item, locale)
  const kind = KINDS[item.artifact_kind] ?? KINDS.prototype
  const device = DEVICES[item.device_type] ?? DEVICES.desktop
  const screenCount = item.screens?.length ?? Math.max(1, item.flow?.length ?? 1)

  return (
    <article
      data-testid={`proto-card-${item.id}`}
      className="weft-card-interactive at-card at-stack at-press group relative flex min-h-[172px] flex-col px-4 pb-3 pt-3.5"
    >
      <div className="flex h-[22px] shrink-0 items-center justify-between gap-2">
        <span className="inline-flex min-w-0 items-center gap-1 rounded-full bg-[var(--bg-well)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-2)]">
          <kind.Icon aria-hidden="true" className="h-2.5 w-2.5 shrink-0 text-[var(--ink-3)]" />
          <span className="truncate">{t(kind.label)}</span>
        </span>
        <button
          type="button"
          aria-label={t('proto.deleteAria', { title })}
          title={t('proto.deleteAria', { title })}
          onClick={onDelete}
          className="relative z-[1] -mr-1 inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-control-sm)] text-[var(--ink-3)] opacity-0 transition-opacity duration-[var(--dur-micro)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      <h3 className="at-title mt-2.5 line-clamp-2 [overflow-wrap:anywhere]">
        <Link
          to={`/prototypes/${item.id}`}
          className="outline-none after:absolute after:inset-0 after:rounded-[inherit] focus-visible:shadow-none focus-visible:after:ring-2 focus-visible:after:ring-[var(--focus-ring)]"
        >
          {title}
        </Link>
      </h3>
      {summary && (
        <p className={`mt-1 line-clamp-2 text-xs leading-relaxed ${summaryIsMeta ? 'text-[var(--ink-3)]' : 'text-[var(--ink-2)]'}`}>
          {summary}
        </p>
      )}

      <div className="mt-auto pt-3">
        <div className="flex min-w-0 items-center gap-3 border-t border-[var(--line)] pt-2.5 text-[11px] leading-4 text-[var(--ink-2)]">
          <span className="flex shrink-0 items-center gap-1.5">
            <device.Icon aria-hidden="true" className="h-3 w-3 text-[var(--ink-3)]" />
            {t(device.label)} · {t('proto.screensCount', { count: screenCount })}
          </span>
          <span className="min-w-0 flex-1 truncate text-right text-[var(--ink-3)]">
            {(item.tags ?? []).slice(0, 2).map((tag) => `#${tag}`).join(' ')}
          </span>
          <span className="shrink-0 font-mono tabular-nums text-[var(--ink-3)]">v{item.active_revision || 1}</span>
        </div>
      </div>
    </article>
  )
}
