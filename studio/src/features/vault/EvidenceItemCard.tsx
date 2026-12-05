import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  FileJson2,
  GitBranch,
  Lock,
} from 'lucide-react'
import type { RenderEvidenceDTO } from '../../api/types.gen'
import { buildDesignerUrl, buildVaultUrl } from '../../app/router'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { parsePromptRepoRef } from '../recipes/recipeUtils'

interface EvidenceItemCardProps {
  evidence: RenderEvidenceDTO
  depth: number
  parentInList: boolean
  highlighted?: boolean
  compact?: boolean
  currentTemplateDigest?: string
  onFocusEvidence?: (evidenceId: string) => void
}

function qaTone(status: string): BadgeTone {
  if (status === 'approved') return 'emerald'
  if (status === 'rejected') return 'danger'
  return 'neutral'
}

function shortDigest(digest?: string): string {
  if (!digest) return '—'
  if (digest.length <= 20) return digest
  const prefix = digest.startsWith('sha256:') ? 'sha256:' : ''
  const body = prefix ? digest.slice(7) : digest
  if (body.length <= 12) return digest
  return `${prefix}${body.slice(0, 8)}…${body.slice(-4)}`
}

function formatRedactedVariables(raw: unknown): string {
  if (raw === undefined || raw === null) return '{}'
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return '{}'
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2)
    } catch {
      return trimmed
    }
  }
  try {
    return JSON.stringify(raw, null, 2)
  } catch {
    return String(raw)
  }
}

function formatTimestamp(iso: string): string {
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return iso
  return dt.toISOString().replace('T', ' ').slice(0, 19) + 'Z'
}

export function EvidenceItemCard({
  evidence,
  depth,
  parentInList,
  highlighted = false,
  compact = false,
  currentTemplateDigest,
  onFocusEvidence,
}: EvidenceItemCardProps) {
  const [varsOpen, setVarsOpen] = useState(false)

  const parsedRef = parsePromptRepoRef(evidence.solution_ref)
  const designerHref = parsedRef
    ? buildDesignerUrl({
        repo: parsedRef.repo,
        pkg: parsedRef.pkg,
        id: parsedRef.id,
        role: evidence.role || parsedRef.role || 'main',
        locale: evidence.locale && evidence.locale !== 'en' ? evidence.locale : undefined,
      })
    : null

  const isStale =
    Boolean(evidence.stale_digest) ||
    Boolean(
      currentTemplateDigest &&
        evidence.template_digest &&
        evidence.template_digest !== currentTemplateDigest,
    )

  const failureTags = evidence.failure_tags ?? []
  const inputAssets = evidence.input_asset_ids ?? []
  const indentPx = Math.min(depth, 3) * (compact ? 10 : 18)

  return (
    <article
      data-testid={`evidence-card-${evidence.id}`}
      data-evidence-id={evidence.id}
      data-canonical={evidence.canonical ? 'true' : 'false'}
      data-parent-evidence-id={evidence.parent_evidence_id ?? ''}
      style={{ marginLeft: indentPx > 0 ? `${indentPx}px` : undefined }}
      className={`rounded-lg border bg-[var(--bg-canvas)] p-2.5 text-xs transition-colors ${
        highlighted
          ? 'border-[var(--info-border)] ring-1 ring-[var(--info-border)]'
          : 'border-[var(--border-hairline)]'
      }`}
    >
      {/* Top status badges: Canonical vs Preview, QA, Stale, Immutable */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1">
          <span data-testid={`evidence-canonical-pill-${evidence.id}`} data-canonical={evidence.canonical ? 'true' : 'false'}>
            {evidence.canonical ? (
              <Badge tone="emerald" title="Canonical render evidence">
                Canonical
              </Badge>
            ) : (
              <Badge tone="amber" title="Preview render (canonical=false)">
                Preview
              </Badge>
            )}
          </span>
          <Badge tone={qaTone(evidence.qa_status)} className="capitalize">
            {evidence.qa_status}
          </Badge>
          {isStale && (
            <Badge tone="amber" title="Template digest drifted from current template">
              <AlertTriangle className="h-2.5 w-2.5" />
              Stale Digest
            </Badge>
          )}
          <Badge
            tone="neutral"
            title="Append-only immutable render lineage record (cannot be edited or deleted)"
          >
            <Lock className="h-2.5 w-2.5" />
            append-only
          </Badge>
        </div>

        <span className="font-mono text-[10px] text-[var(--text-muted)]">
          {formatTimestamp(evidence.created_at)}
        </span>
      </div>

      {/* Lineage parent reference */}
      {evidence.parent_evidence_id && (
        <div
          data-testid={`evidence-parent-${evidence.id}`}
          className="mt-1.5 flex items-center gap-1 font-mono text-[10px] text-[var(--text-secondary)]"
        >
          <CornerDownRight className="h-3 w-3 shrink-0 text-[var(--info)]" />
          <span className="text-[var(--text-muted)]">parent:</span>
          {parentInList && onFocusEvidence ? (
            <button
              type="button"
              onClick={() => onFocusEvidence(evidence.parent_evidence_id!)}
              className="truncate text-[var(--info)] underline-offset-2 hover:underline cursor-pointer"
            >
              {evidence.parent_evidence_id}
            </button>
          ) : (
            <span className="truncate">{evidence.parent_evidence_id}</span>
          )}
        </div>
      )}

      {/* Solution ref + role + locale */}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {designerHref && parsedRef ? (
          <Link
            to={designerHref}
            title={evidence.solution_ref}
            className="inline-flex min-w-0 items-center gap-1 font-mono text-[11px] font-medium text-[var(--text-primary)] hover:text-[var(--info)]"
          >
            <span className="truncate">{parsedRef.shortRef}</span>
            <ArrowUpRight className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
          </Link>
        ) : (
          <span
            title={evidence.solution_ref}
            className="truncate font-mono text-[11px] font-medium text-[var(--text-primary)]"
          >
            {evidence.solution_ref}
          </span>
        )}
        <Badge tone="info" className="font-mono">
          {evidence.role}
        </Badge>
        <Badge tone="neutral" className="font-mono">
          {evidence.locale}
        </Badge>
      </div>

      {/* Digests & provenance metadata */}
      <div className="mt-2 grid grid-cols-1 gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-2 font-mono text-[10px]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[var(--text-muted)]">evidence</span>
          <span className="truncate text-[var(--text-secondary)]">{evidence.id}</span>
        </div>
        {!compact && evidence.output_asset_id && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--text-muted)]">output_asset</span>
            <Link
              to={buildVaultUrl({ asset: evidence.output_asset_id })}
              className="truncate text-[var(--info)] hover:underline"
            >
              {evidence.output_asset_id}
            </Link>
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[var(--text-muted)]">template_digest</span>
          <span
            title={evidence.template_digest}
            className={isStale ? 'truncate text-[var(--amber)]' : 'truncate text-[var(--text-primary)]'}
          >
            {shortDigest(evidence.template_digest)}
          </span>
        </div>
        {evidence.contract_digest && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--text-muted)]">contract_digest</span>
            <span title={evidence.contract_digest} className="truncate text-[var(--text-secondary)]">
              {shortDigest(evidence.contract_digest)}
            </span>
          </div>
        )}
        {(evidence.provider || evidence.model) && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--text-muted)]">provider / model</span>
            <span className="truncate text-[var(--text-primary)]">
              {[evidence.provider, evidence.model].filter(Boolean).join(' · ')}
            </span>
          </div>
        )}
        {(evidence.run_id || evidence.seed) && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--text-muted)]">run / seed</span>
            <span className="truncate text-[var(--text-secondary)]">
              {[evidence.run_id, evidence.seed ? `seed:${evidence.seed}` : '']
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
        )}
        {evidence.registry_session_ref && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--text-muted)]">registry_session</span>
            <span
              data-testid={`evidence-session-${evidence.id}`}
              className="inline-flex items-center gap-1 truncate text-[var(--info)]"
            >
              <GitBranch className="h-2.5 w-2.5 shrink-0" />
              {evidence.registry_session_ref}
            </span>
          </div>
        )}
        {inputAssets.length > 0 && (
          <div className="flex items-start justify-between gap-2">
            <span className="text-[var(--text-muted)]">inputs</span>
            <span className="truncate text-right text-[var(--text-secondary)]">
              {inputAssets.join(', ')}
            </span>
          </div>
        )}
      </div>

      {/* Failure tags (negative_blacklist IDs) */}
      {failureTags.length > 0 && (
        <div
          data-testid={`evidence-failure-tags-${evidence.id}`}
          className="mt-2 flex flex-wrap items-center gap-1"
        >
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--danger)]">
            Failures:
          </span>
          {failureTags.map((tag) => (
            <Badge key={tag} tone="danger" className="font-mono">
              {tag}
            </Badge>
          ))}
        </div>
      )}

      {/* Toggleable redacted variables viewer */}
      <div className="mt-2">
        <button
          type="button"
          onClick={() => setVarsOpen((open) => !open)}
          aria-expanded={varsOpen}
          data-testid={`evidence-vars-toggle-${evidence.id}`}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          {varsOpen ? (
            <ChevronDown className="h-3 w-3" />
          ) : (
            <ChevronRight className="h-3 w-3" />
          )}
          <FileJson2 className="h-3 w-3 text-[var(--text-muted)]" />
          <span>Redacted Variables</span>
          {evidence.variables_digest && (
            <span className="font-mono text-[10px] text-[var(--text-muted)]">
              ({shortDigest(evidence.variables_digest)})
            </span>
          )}
        </button>

        {varsOpen && (
          <pre
            data-testid={`evidence-vars-json-${evidence.id}`}
            className="mt-1.5 max-h-48 overflow-auto rounded border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-2 font-mono text-[10px] leading-relaxed text-[var(--text-secondary)]"
          >
            {formatRedactedVariables(evidence.variables_redacted_json)}
          </pre>
        )}
      </div>
    </article>
  )
}
