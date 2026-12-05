import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { History, Lock } from 'lucide-react'
import { listEvidence, type ListEvidenceParams } from '../../api/endpoints/evidence'
import type { QAStatus, RenderEvidenceDTO } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { queryKeys } from '../../state/queryClient'
import { EvidenceItemCard } from './EvidenceItemCard'

interface EvidenceTimelineProps {
  assetId?: string
  solutionRef?: string
  role?: string
  locale?: string
  qa?: QAStatus | string
  currentTemplateDigest?: string
  compact?: boolean
  /** Optional preloaded records (bypasses network query when provided). */
  items?: RenderEvidenceDTO[]
}

interface OrderedEvidenceNode {
  evidence: RenderEvidenceDTO
  depth: number
  parentInList: boolean
}

function buildLineageTimeline(records: RenderEvidenceDTO[]): OrderedEvidenceNode[] {
  if (records.length === 0) return []

  const byId = new Map<string, RenderEvidenceDTO>()
  const childrenByParent = new Map<string, RenderEvidenceDTO[]>()

  for (const rec of records) {
    byId.set(rec.id, rec)
  }

  const roots: RenderEvidenceDTO[] = []
  for (const rec of records) {
    const parentId = rec.parent_evidence_id
    if (parentId && parentId !== rec.id && byId.has(parentId)) {
      const bucket = childrenByParent.get(parentId) ?? []
      bucket.push(rec)
      childrenByParent.set(parentId, bucket)
    } else {
      roots.push(rec)
    }
  }

  const ordered: OrderedEvidenceNode[] = []
  const visited = new Set<string>()

  const visit = (rec: RenderEvidenceDTO, depth: number) => {
    if (visited.has(rec.id)) return
    visited.add(rec.id)
    const parentInList = Boolean(rec.parent_evidence_id && byId.has(rec.parent_evidence_id))
    ordered.push({ evidence: rec, depth, parentInList })
    for (const child of childrenByParent.get(rec.id) ?? []) {
      visit(child, depth + 1)
    }
  }

  for (const root of roots) {
    visit(root, 0)
  }
  for (const rec of records) {
    if (!visited.has(rec.id)) {
      visit(rec, 0)
    }
  }

  return ordered
}

export function EvidenceTimeline({
  assetId,
  solutionRef,
  role,
  locale,
  qa,
  currentTemplateDigest,
  compact = false,
  items: preloadedItems,
}: EvidenceTimelineProps) {
  const [focusedId, setFocusedId] = useState<string | null>(null)

  const queryParams = useMemo<ListEvidenceParams>(
    () => ({
      asset_id: assetId,
      solution_ref: solutionRef,
      role,
      locale,
      qa,
    }),
    [assetId, locale, qa, role, solutionRef],
  )

  const shouldQuery = preloadedItems === undefined && Boolean(assetId || solutionRef)

  const evidenceQuery = useQuery({
    queryKey: queryKeys.vaultEvidence(queryParams),
    queryFn: ({ signal }) => listEvidence(queryParams, signal),
    enabled: shouldQuery,
  })

  const rawItems = useMemo(
    () => preloadedItems ?? evidenceQuery.data?.items ?? [],
    [evidenceQuery.data?.items, preloadedItems],
  )

  const timelineNodes = useMemo(() => buildLineageTimeline(rawItems), [rawItems])

  return (
    <section
      data-testid="evidence-timeline"
      className={
        compact
          ? 'mt-4 space-y-2 border-t border-[var(--border-hairline)] pt-3'
          : 'mx-auto max-w-4xl space-y-3'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          <History className="h-3.5 w-3.5" />
          <span>Render Evidence Lineage ({timelineNodes.length})</span>
        </div>
        <Badge
          tone="neutral"
          title="Render evidence is strictly append-only and immutable once recorded"
        >
          <Lock className="h-2.5 w-2.5" />
          Immutable · Append-only
        </Badge>
      </div>

      {!compact && (
        <p className="text-xs text-[var(--text-secondary)]">
          Read-only provenance records captured from external renders (Eikona / Scaena / MCP).
          Variables are redacted on ingest; records can never be edited or deleted.
        </p>
      )}

      {shouldQuery && evidenceQuery.isLoading ? (
        <p className="text-[11px] text-[var(--text-muted)]">Loading render evidence lineage…</p>
      ) : shouldQuery && evidenceQuery.isError ? (
        <p className="text-[11px] text-[var(--danger)]">
          Unable to load render evidence records.
        </p>
      ) : timelineNodes.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--bg-panel)] p-3 text-[11px] text-[var(--text-muted)]">
          No render evidence recorded yet.
        </p>
      ) : (
        <div className="relative space-y-2">
          {timelineNodes.map((node) => (
            <EvidenceItemCard
              key={node.evidence.id}
              evidence={node.evidence}
              depth={node.depth}
              parentInList={node.parentInList}
              highlighted={focusedId === node.evidence.id}
              compact={compact}
              currentTemplateDigest={currentTemplateDigest}
              onFocusEvidence={(id) => setFocusedId(id)}
            />
          ))}
        </div>
      )}
    </section>
  )
}
