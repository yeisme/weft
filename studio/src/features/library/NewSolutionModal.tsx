import { useMemo, useState } from 'react'
import { AlertTriangle, ExternalLink } from 'lucide-react'
import { isWeftAPIError } from '../../api/client'
import { createSolution } from '../../api/endpoints/solutions'
import type { RepoFacetsDTO, SolutionDetailDTO, SolutionKeyDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'

const STANDARD_CATEGORIES = [
  'image',
  'video',
  'audio',
  'writing',
  'general',
  'research',
  'product',
  'marketing',
  'office',
  'engineering',
  'agent',
  'learning',
  '3d',
] as const

const MODALITY_CATEGORIES = new Set(['image', 'video', 'audio', '3d'])

interface NewSolutionModalProps {
  open: boolean
  repoId: string
  facets?: RepoFacetsDTO
  onClose: () => void
  onCreated: (detail: SolutionDetailDTO) => void
  onOpenExisting: (key: SolutionKeyDTO) => void
}

export function defaultTagsForCategory(category: string): string[] {
  const tags = [`category:${category}`, 'job:generate']
  if (MODALITY_CATEGORIES.has(category)) {
    tags.push(`modality:${category}`)
  }
  return tags
}

export function NewSolutionModal({
  open,
  repoId,
  facets,
  onClose,
  onCreated,
  onOpenExisting,
}: NewSolutionModalProps) {
  const categories = useMemo(() => {
    const merged = new Set<string>(STANDARD_CATEGORIES)
    for (const bucket of facets?.categories ?? []) {
      if (bucket.value) merged.add(bucket.value)
    }
    return Array.from(merged)
  }, [facets?.categories])

  const [category, setCategory] = useState('image')
  const [id, setId] = useState('')
  const [version, setVersion] = useState('1.0.0-beta.1')
  const [titleEn, setTitleEn] = useState('')
  const [summaryEn, setSummaryEn] = useState('')
  const [usageEn, setUsageEn] = useState('')
  const [extraTags, setExtraTags] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [conflictKey, setConflictKey] = useState<SolutionKeyDTO | null>(null)

  const normalizedId = useMemo(() => {
    const raw = id.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-')
    if (!raw) return ''
    return raw.endsWith('-beta') ? raw : `${raw}-beta`
  }, [id])

  const computedTags = useMemo(() => {
    const base = defaultTagsForCategory(category)
    const extras = extraTags
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    return Array.from(new Set([...base, ...extras]))
  }, [category, extraTags])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setConflictKey(null)

    const finalId = normalizedId
    if (!finalId) {
      setError('Solution ID is required (lowercase ASCII kebab-case ending in -beta).')
      return
    }
    if (!titleEn.trim() || !summaryEn.trim()) {
      setError('Canonical English title and summary are required by repository locale policy.')
      return
    }

    setSubmitting(true)
    try {
      const idempotencyKey = `create-${repoId}-${category}-${finalId}-${Date.now()}`
      const res = await createSolution(
        repoId,
        {
          package: category,
          id: finalId,
          version: version.trim() || '1.0.0-beta.1',
          category,
          maturity: 'exploratory',
          rights: 'internal',
          locale: 'en',
          role: 'main',
          title: titleEn.trim(),
          summary: summaryEn.trim(),
          usage: usageEn.trim() || undefined,
          tags: computedTags,
          capabilities: [category],
        },
        idempotencyKey,
      )
      onCreated(res.solution)
    } catch (err) {
      if (isWeftAPIError(err) && (err.status === 409 || err.code === 'SOLUTION_EXISTS')) {
        setConflictKey({ repo: repoId, package: category, id: finalId })
        setError(
          `Solution "${category}/${finalId}" already exists (409 SOLUTION_EXISTS). Existing solutions are never overwritten on create.`,
        )
      } else {
        setError(err instanceof Error ? err.message : String(err))
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New Template Solution"
      subtitle="Orchestrated via template-registry (canonical en locale · -beta ID · 1.0.0-beta.1)"
    >
      <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
        {error && (
          <div className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2.5 text-[var(--danger)]">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="flex-1 space-y-1.5">
                <p>{error}</p>
                {conflictKey && (
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => onOpenExisting(conflictKey)}
                  >
                    <ExternalLink className="h-3 w-3" />
                    Open existing {conflictKey.package}/{conflictKey.id}
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block font-medium text-[var(--text-secondary)]">
              Category / Package *
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-[var(--text-secondary)]">
              Version *
            </label>
            <input
              required
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block font-medium text-[var(--text-secondary)]">
            Solution ID * (auto-suffixed with <code className="font-mono">-beta</code>)
          </label>
          <input
            required
            value={id}
            onChange={(e) => setId(e.target.value)}
            placeholder="hero-key-visual-beta"
            className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
          />
          {normalizedId && (
            <div className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
              Canonical path: solutions/{category}/{normalizedId}/prompts/main.en.md
            </div>
          )}
        </div>

        <div>
          <label className="mb-1 block font-medium text-[var(--text-secondary)]">
            English Title (canonical locale: en) *
          </label>
          <input
            required
            value={titleEn}
            onChange={(e) => setTitleEn(e.target.value)}
            placeholder="Hero Key Visual Asset"
            className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block font-medium text-[var(--text-secondary)]">
            English Summary *
          </label>
          <textarea
            required
            rows={2}
            value={summaryEn}
            onChange={(e) => setSummaryEn(e.target.value)}
            placeholder="Compile a provider-neutral prompt for hero key visual generation."
            className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block font-medium text-[var(--text-secondary)]">
            Usage Notes (optional, English)
          </label>
          <input
            value={usageEn}
            onChange={(e) => setUsageEn(e.target.value)}
            placeholder="Bind inputs in Designer and run fixture validation before publish."
            className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block font-medium text-[var(--text-secondary)]">
            Extra Namespaced Tags (comma-separated)
          </label>
          <input
            value={extraTags}
            onChange={(e) => setExtraTags(e.target.value)}
            placeholder="scenario:poster, consumer:eikona"
            className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
          />
          <div className="mt-1.5 flex flex-wrap gap-1">
            {computedTags.map((tag) => (
              <span
                key={tag}
                className="rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--border-hairline)] pt-3">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={submitting}>
            {submitting ? 'Creating via Registry…' : 'Create Solution'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
