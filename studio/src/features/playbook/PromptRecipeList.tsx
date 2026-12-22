import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { BookMarked, Check, Copy, Plus, Sparkles, Trash2 } from 'lucide-react'
import {
  createPromptRecipe,
  deletePromptRecipe,
  renderPromptRecipe,
  type PromptRecipeDTO,
} from '../../api/endpoints/playbook'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { EmptyState } from '../../components/ui/EmptyState'
import { Modal } from '../../components/ui/Modal'
import { host } from '../../host'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'

export function PromptRecipeList({
  items,
  onSelectTag,
}: {
  items: PromptRecipeDTO[]
  onSelectTag: (tag: string) => void
}) {
  const t = useProtoPlaybookT()
  const locale = useI18nStore((s) => s.locale)
  const pushToast = useUIStore((s) => s.pushToast)
  const qc = useQueryClient()

  const [activeRecipe, setActiveRecipe] = useState<PromptRecipeDTO | null>(null)
  const [varValues, setVarValues] = useState<Record<string, string>>({})
  const [renderedText, setRenderedText] = useState('')
  const [copiedRendered, setCopiedRendered] = useState(false)

  const [createOpen, setCreateOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('prototype')
  const [templateBody, setTemplateBody] = useState('')
  const [negConstraints, setNegConstraints] = useState('')
  const [tagsRaw, setTagsRaw] = useState('feature:pricing, style:swiss')

  const openFillModal = (recipe: PromptRecipeDTO) => {
    const defaults: Record<string, string> = {}
    for (const v of recipe.variables ?? []) {
      defaults[v.name] = v.default || v.options?.[0] || ''
    }
    setVarValues(defaults)
    setRenderedText('')
    setActiveRecipe(recipe)
  }

  const renderMut = useMutation({
    mutationFn: () =>
      activeRecipe
        ? renderPromptRecipe(activeRecipe.id, varValues)
        : Promise.reject(new Error('No recipe')),
    onSuccess: (res) => {
      setRenderedText(res.rendered)
      void qc.invalidateQueries({ queryKey: ['playbook-prompts'] })
    },
    onError: (err) => {
      pushToast({
        tone: 'error',
        title: err instanceof Error ? err.message : 'Failed to render prompt',
      })
    },
  })

  const createMut = useMutation({
    mutationFn: () =>
      createPromptRecipe({
        title: title.trim() || (locale === 'zh-CN' ? '未命名提示词配方' : 'Untitled Prompt Recipe'),
        category,
        template_body: templateBody.trim() || 'Design {{screen_name}} with {{style_direction}}.',
        negative_constraints: negConstraints.trim() || undefined,
        tags: tagsRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        rating: 4,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['playbook-prompts'] })
      setCreateOpen(false)
      setTitle('')
      setTemplateBody('')
      setNegConstraints('')
      pushToast({ tone: 'success', title: locale === 'zh-CN' ? '已保存提示词配方' : 'Prompt Recipe saved' })
    },
  })

  const deleteMut = useMutation({
    mutationFn: (id: string) => deletePromptRecipe(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['playbook-prompts'] })
    },
  })

  const handleCopyRendered = async () => {
    if (!renderedText) return
    await host.copyText(renderedText).catch(() => {})
    setCopiedRendered(true)
    setTimeout(() => setCopiedRendered(false), 1500)
  }

  return (
    <div data-testid="playbook-prompts-panel" className="space-y-3">
      <div className="flex justify-end">
        <Button size="xs" variant="primary" data-testid="pb-new-prompt-btn" onClick={() => setCreateOpen(true)}>
          <Plus className="h-3 w-3" />
          <span>{t('pb.newPrompt')}</span>
        </Button>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={<BookMarked className="h-5 w-5" />}
          title={locale === 'zh-CN' ? '暂无匹配的提示词配方' : 'No matching prompt recipes'}
          action={{ label: t('pb.newPrompt'), onClick: () => setCreateOpen(true) }}
        />
      ) : (
        <div className="@container">
          <div className="grid grid-cols-1 gap-3 @min-[620px]:grid-cols-2">
            {items.map((recipe) => (
              <div
                key={recipe.id}
                data-testid={`pb-prompt-card-${recipe.slug}`}
                className="l8-recipe-card group flex flex-col justify-between rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4 space-y-3"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <Badge tone="signal">{recipe.category}</Badge>
                        <span className="font-mono text-[10px] text-[var(--ink-3)]">
                          {t('pb.useCount', { count: recipe.use_count })}
                        </span>
                      </div>
                      <h3 className="mt-1 text-sm font-semibold text-[var(--ink)]">{recipe.title}</h3>
                    </div>
                    <button
                      type="button"
                      aria-label="Delete prompt recipe"
                      onClick={() => deleteMut.mutate(recipe.id)}
                      className="rounded p-1 text-[var(--ink-3)] opacity-0 transition-opacity hover:text-[var(--danger)] group-hover:opacity-100 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <p className="line-clamp-3 rounded-[9px] border border-[var(--line)] bg-[var(--bg-well)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--ink-2)]">
                    {recipe.template_body}
                  </p>

                  {(recipe.variables ?? []).length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      {recipe.variables.map((v) => (
                        <Badge key={v.name} tone="neutral">
                          {`{{${v.name}}}`}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-2.5">
                  <div className="flex flex-wrap items-center gap-1">
                    {(recipe.tags ?? []).slice(0, 3).map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => onSelectTag(tag)}
                        className="rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                  <Button
                    size="xs"
                    variant="primary"
                    data-testid={`pb-render-open-${recipe.slug}`}
                    onClick={() => openFillModal(recipe)}
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>{t('pb.renderPrompt')}</span>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <Modal
        open={Boolean(activeRecipe)}
        onClose={() => setActiveRecipe(null)}
        title={activeRecipe?.title ?? ''}
        subtitle={activeRecipe?.summary}
        widthClass="max-w-xl"
      >
        {activeRecipe && (
          <div data-testid="pb-render-modal" className="space-y-3">
            {(activeRecipe.variables ?? []).map((v) => (
              <div key={v.name}>
                <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
                  {v.label || v.name} <span className="font-mono text-[10px] text-[var(--ink-3)]">{`{{${v.name}}}`}</span>
                </label>
                {v.options && v.options.length > 0 ? (
                  <CustomSelect
                    value={varValues[v.name] ?? ''}
                    onChange={(next) => setVarValues((prev) => ({ ...prev, [v.name]: next }))}
                    className="w-full"
                    options={v.options.map((opt) => ({ value: opt, label: opt }))}
                  />
                ) : (
                  <input
                    type="text"
                    data-testid={`pb-var-input-${v.name}`}
                    value={varValues[v.name] ?? ''}
                    onChange={(e) => setVarValues((prev) => ({ ...prev, [v.name]: e.target.value }))}
                    className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] outline-none"
                  />
                )}
              </div>
            ))}

            <div className="flex items-center justify-end gap-2">
              <Button
                variant="primary"
                size="sm"
                data-testid="pb-render-submit-btn"
                loading={renderMut.isPending}
                onClick={() => renderMut.mutate()}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{t('pb.renderPrompt')}</span>
              </Button>
            </div>

            {renderedText && (
              <div className="space-y-2 border-t border-[var(--line)] pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--ink)]">
                    {locale === 'zh-CN' ? '渲染结果' : 'Rendered Prompt'}
                  </span>
                  <Button size="xs" variant="secondary" onClick={handleCopyRendered}>
                    {copiedRendered ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedRendered ? t('proto.copied') : t('proto.copyFile')}</span>
                  </Button>
                </div>
                <pre
                  data-testid="pb-rendered-output"
                  className="max-h-56 overflow-auto whitespace-pre-wrap rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-3 font-mono text-[11px] leading-relaxed text-[var(--ink)]"
                >
                  {renderedText}
                </pre>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t('pb.newPrompt')}>
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
                {t('proto.fieldTitle')}
              </label>
              <input
                type="text"
                data-testid="pb-prompt-title-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
                {locale === 'zh-CN' ? '类别' : 'Category'}
              </label>
              <CustomSelect
                value={category}
                onChange={setCategory}
                className="w-full"
                options={[
                  { value: 'prototype', label: 'prototype' },
                  { value: 'visual', label: 'visual' },
                  { value: 'copy', label: 'copy' },
                  { value: 'critique', label: 'critique' },
                  { value: 'synthesis', label: 'synthesis' },
                  { value: 'general', label: 'general' },
                ]}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {locale === 'zh-CN' ? '提示词正文（支持 {{变量}} 占位符）' : 'Prompt Template (supports {{variable}} slots)'}
            </label>
            <textarea
              rows={4}
              data-testid="pb-prompt-body-input"
              value={templateBody}
              onChange={(e) => setTemplateBody(e.target.value)}
              placeholder="Design a {{surface}} for {{product_name}} using {{style_direction}}."
              className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5 font-mono text-[11px] text-[var(--ink)] outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {locale === 'zh-CN' ? '负向约束（避免什么）' : 'Negative Constraints'}
            </label>
            <input
              type="text"
              value={negConstraints}
              onChange={(e) => setNegConstraints(e.target.value)}
              placeholder="Avoid generic gradient hero cards and lorem ipsum"
              className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {locale === 'zh-CN' ? '标签（逗号分隔）' : 'Tags (comma-separated)'}
            </label>
            <input
              type="text"
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
              className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 font-mono text-[11px] text-[var(--ink)] outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              {locale === 'zh-CN' ? '取消' : 'Cancel'}
            </Button>
            <Button
              variant="primary"
              data-testid="pb-prompt-submit-btn"
              loading={createMut.isPending}
              onClick={() => createMut.mutate()}
            >
              {locale === 'zh-CN' ? '保存配方' : 'Save Recipe'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
