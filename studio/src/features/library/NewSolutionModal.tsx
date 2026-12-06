import { useMemo, useState } from 'react'
import { AlertTriangle, ExternalLink } from 'lucide-react'
import { isWeftAPIError } from '../../api/client'
import { createSolution } from '../../api/endpoints/solutions'
import type { RepoFacetsDTO, SolutionDetailDTO, SolutionKeyDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { getCategoryLabel } from './GalleryGrid'

const STANDARD_CATEGORIES = [
  'image',
  'video',
  'audio',
  'writing',
  'design',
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
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'

  const categoryOptions = useMemo<CustomSelectOption[]>(() => {
    const merged = new Set<string>(STANDARD_CATEGORIES)
    for (const bucket of facets?.categories ?? []) {
      if (bucket.value) merged.add(bucket.value)
    }
    return Array.from(merged).map((cat) => ({
      value: cat,
      label: getCategoryLabel(cat, t),
      badge: isZh ? cat : undefined,
    }))
  }, [facets?.categories, isZh, t])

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
      setError(
        isZh
          ? '请填写配方标识（小写英文 kebab-case，自动补齐 -beta 后缀）。'
          : 'Recipe ID is required (lowercase kebab-case ending in -beta).',
      )
      return
    }
    if (!titleEn.trim() || !summaryEn.trim()) {
      setError(
        isZh
          ? '按仓库基准语言规范，请填写英文标题与简介。'
          : 'Canonical English title and summary are required.',
      )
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
          isZh
            ? `配方「${category}/${finalId}」已存在（409），系统不会覆盖已有文件。`
            : `Recipe "${category}/${finalId}" already exists (409).`,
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
      title={t('newSol.title')}
      subtitle={t('newSol.subtitle')}
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        {error && (
          <div className="rounded-2xl bg-[var(--danger-bg)] p-3.5 text-[var(--danger)]">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="flex-1 space-y-2">
                <p>{error}</p>
                {conflictKey && (
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => onOpenExisting(conflictKey)}
                  >
                    <ExternalLink className="h-3 w-3" />
                    {t('newSol.openExisting', {
                      path: `${conflictKey.package}/${conflictKey.id}`,
                    })}
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <span className="block font-medium text-[var(--text-secondary)]">
              {t('newSol.category')} *
            </span>
            <CustomSelect
              variant="well"
              value={category}
              options={categoryOptions}
              onChange={setCategory}
              ariaLabel={t('newSol.category')}
              className="w-full"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block font-medium text-[var(--text-secondary)]">
              {t('newSol.version')} *
            </label>
            <input
              required
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              className="weft-well h-10 w-full rounded-xl px-3.5 font-mono text-xs"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block font-medium text-[var(--text-secondary)]">
            {t('newSol.id')} *
          </label>
          <input
            required
            value={id}
            onChange={(e) => setId(e.target.value)}
            placeholder="hero-key-visual-beta"
            className="weft-well h-10 w-full rounded-xl px-3.5 font-mono text-xs placeholder:text-[var(--text-muted)]"
          />
          {normalizedId && (
            <div className="font-mono text-[11px] text-[var(--text-muted)]">
              {t('newSol.canonicalPath')}: solutions/{category}/{normalizedId}/prompts/main.en.md
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <label className="block font-medium text-[var(--text-secondary)]">
            {t('newSol.enTitle')} *
          </label>
          <input
            required
            value={titleEn}
            onChange={(e) => setTitleEn(e.target.value)}
            placeholder="Hero Key Visual Asset"
            className="weft-well h-10 w-full rounded-xl px-3.5 text-xs placeholder:text-[var(--text-muted)]"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block font-medium text-[var(--text-secondary)]">
            {t('newSol.enSummary')} *
          </label>
          <textarea
            required
            rows={2}
            value={summaryEn}
            onChange={(e) => setSummaryEn(e.target.value)}
            placeholder="Compile a provider-neutral prompt for hero key visual generation."
            className="weft-well w-full resize-none rounded-2xl p-3.5 text-xs placeholder:text-[var(--text-muted)]"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block font-medium text-[var(--text-secondary)]">
            {t('newSol.usage')}
          </label>
          <input
            value={usageEn}
            onChange={(e) => setUsageEn(e.target.value)}
            placeholder="Bind inputs in Composer and validate before commit."
            className="weft-well h-10 w-full rounded-xl px-3.5 text-xs placeholder:text-[var(--text-muted)]"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block font-medium text-[var(--text-secondary)]">
            {t('newSol.extraTags')}
          </label>
          <input
            value={extraTags}
            onChange={(e) => setExtraTags(e.target.value)}
            placeholder="scenario:poster, consumer:eikona"
            className="weft-well h-10 w-full rounded-xl px-3.5 font-mono text-xs placeholder:text-[var(--text-muted)]"
          />
          <div className="flex flex-wrap gap-1.5 pt-1">
            {computedTags.map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-[var(--bg-well)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            {t('library.cancel')}
          </Button>
          <Button variant="primary" type="submit" disabled={submitting}>
            {submitting ? t('newSol.creating') : t('newSol.create')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
