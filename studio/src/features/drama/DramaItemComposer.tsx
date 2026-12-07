import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Copy, Loader2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { getSolution, previewRender, readFile } from '../../api/endpoints/solutions'
import type {
  DramaItemStatus,
  DramaProjectDTO,
  DramaStageItemDTO,
  InputSpecDTO,
  UpdateDramaStageItemRequest,
} from '../../api/types.gen'
import { buildDesignerUrl, buildVaultUrl } from '../../app/router'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Button } from '../../components/ui/Button'
import type { CustomSelectOption } from '../../components/ui/CustomSelect'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ComposeFieldsList } from '../designer/ComposeFieldsList'
import { buildLocalSubstitutedText } from '../designer/composeHelpers'
import { extractUniqueTokenNames } from '../designer/PromptEditor/model'
import { DramaCharacterVisualLock } from './DramaCharacterVisualLock'
import { DramaComposerHeader, DramaComposerSubBar } from './DramaComposerHeader'
import { DRAMA_STAGES, getStageSpec, parseSolutionRef } from './dramaConstants'

interface DramaItemComposerProps {
  project: DramaProjectDTO
  item: DramaStageItemDTO
  initialVisualLock?: boolean
  writeDisabled: boolean
  saving: boolean
  onSaveItem: (itemId: string, patch: UpdateDramaStageItemRequest) => Promise<void>
}

function toStringVars(raw?: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw) return out
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined || v === null) continue
    out[k] = typeof v === 'string' ? v : JSON.stringify(v)
  }
  return out
}

export function DramaItemComposer({
  project,
  item,
  initialVisualLock = false,
  writeDisabled,
  saving,
  onSaveItem,
}: DramaItemComposerProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const navigate = useNavigate()
  const pushToast = useUIStore((s) => s.pushToast)

  const stageSpec = getStageSpec(item.stage)
  const isCharacterStage = item.stage === 'character'
  const parsedRef = useMemo(() => parseSolutionRef(item.solution_ref), [item.solution_ref])

  const [subTab, setSubTab] = useState<'prompt' | 'visual_lock'>(
    isCharacterStage && initialVisualLock ? 'visual_lock' : 'prompt',
  )
  const [title, setTitle] = useState(item.title)
  const [icon, setIcon] = useState(item.icon || stageSpec.icon)
  const [status, setStatus] = useState<DramaItemStatus>(
    (item.status as DramaItemStatus) || 'draft',
  )
  const [vars, setVars] = useState<Record<string, string>>(() => toStringVars(item.variables_json))
  const [customOutput, setCustomOutput] = useState(item.compiled_output ?? '')
  const [kitCollectionId, setKitCollectionId] = useState(item.kit_collection_id ?? '')
  const [linkedAssetIds, setLinkedAssetIds] = useState<string[]>(item.linked_asset_ids ?? [])
  const [livePreview, setLivePreview] = useState('')
  const [compiling, setCompiling] = useState(false)
  const [copied, setCopied] = useState(false)
  const seqRef = useRef(0)

  const solutionQuery = useQuery({
    queryKey: parsedRef
      ? queryKeys.solution(parsedRef.repo, parsedRef.pkg, parsedRef.id)
      : ['solution', 'none'],
    queryFn: ({ signal }) =>
      getSolution(parsedRef!.repo, parsedRef!.pkg, parsedRef!.id, signal),
    enabled: Boolean(parsedRef),
  })

  const activeRole = useMemo(() => {
    const roles = solutionQuery.data?.roles ?? []
    if (roles.length === 0) return undefined
    return roles.find((r) => r.name === item.role) ?? roles[0]
  }, [item.role, solutionQuery.data?.roles])

  const activeVariant = useMemo(() => {
    const tpls = activeRole?.templates ?? []
    if (tpls.length === 0) return undefined
    return (
      tpls.find((tpl) => tpl.locale === (item.locale || 'en')) ??
      tpls.find((tpl) => tpl.locale === 'en') ??
      tpls[0]
    )
  }, [activeRole?.templates, item.locale])

  const fileQuery = useQuery({
    queryKey:
      parsedRef && activeVariant?.rel_path
        ? queryKeys.file(parsedRef.repo, parsedRef.pkg, parsedRef.id, activeVariant.rel_path)
        : ['file', 'none'],
    queryFn: ({ signal }) =>
      readFile(parsedRef!.repo, parsedRef!.pkg, parsedRef!.id, activeVariant!.rel_path, signal),
    enabled: Boolean(parsedRef && activeVariant?.rel_path),
  })

  const promptText = fileQuery.data?.content ?? ''

  const inputByName = useMemo(() => {
    const map = new Map<string, InputSpecDTO>()
    for (const inp of activeRole?.contract?.inputs ?? []) map.set(inp.name, inp)
    return map
  }, [activeRole?.contract?.inputs])

  const visibleFields = useMemo(() => {
    const ordered = new Set<string>()
    for (const inp of activeRole?.contract?.inputs ?? []) ordered.add(inp.name)
    for (const tok of extractUniqueTokenNames(promptText)) ordered.add(tok)
    for (const k of Object.keys(vars)) ordered.add(k)
    return Array.from(ordered).filter((name) => name !== 'reference_bindings_json')
  }, [activeRole?.contract?.inputs, promptText, vars])

  useEffect(() => {
    if (!parsedRef || !activeRole || !promptText) return
    const seq = ++seqRef.current
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setCompiling(true)
      void previewRender(
        parsedRef.repo,
        {
          package: parsedRef.pkg,
          solution_id: parsedRef.id,
          role: activeRole.name,
          locale: activeVariant?.locale || 'en',
          prompt_override: promptText,
          variables: vars,
        },
        controller.signal,
      )
        .then((res) => {
          if (seq !== seqRef.current) return
          setLivePreview(res.rendered || '')
          setCompiling(false)
        })
        .catch(() => {
          if (controller.signal.aborted || seq !== seqRef.current) return
          setCompiling(false)
        })
    }, 220)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [activeRole, activeVariant?.locale, parsedRef, promptText, vars])

  const compiledOutput = parsedRef
    ? livePreview || (promptText ? buildLocalSubstitutedText(promptText, vars) : customOutput)
    : customOutput

  const upstreamSnippets = useMemo(() => {
    const currentIdx = DRAMA_STAGES.findIndex((s) => s.id === item.stage)
    if (currentIdx <= 0) return []
    const earlierStageIds = new Set<string>(DRAMA_STAGES.slice(0, currentIdx).map((s) => s.id))
    return (project.items ?? [])
      .filter((it) => it.id !== item.id && earlierStageIds.has(it.stage))
      .slice(0, 5)
      .map((it) => {
        const snippet =
          it.compiled_output?.trim().slice(0, 140) ||
          Object.values(it.variables_json ?? {})
            .filter((v) => typeof v === 'string' && v.trim())
            .slice(0, 2)
            .join(' · ')
            .slice(0, 140) ||
          it.title
        return { id: it.id, stage: it.stage, title: it.title, snippet }
      })
  }, [item.id, item.stage, project.items])

  const injectUpstream = (snippet: string, label: string) => {
    if (parsedRef && visibleFields.length > 0) {
      const preferredKey =
        visibleFields.find((f) => /context|story|bible|character|scene|subject|note|brief/i.test(f)) ??
        visibleFields[0]
      setVars((prev) => ({
        ...prev,
        [preferredKey]: prev[preferredKey]
          ? `${prev[preferredKey]}\n${label}: ${snippet}`
          : `${label}: ${snippet}`,
      }))
    } else {
      setCustomOutput((prev) => (prev ? `${prev}\n\n[${label}] ${snippet}` : `[${label}] ${snippet}`))
    }
    pushToast({ tone: 'info', title: t('drama.injectedUpstream', { title: label }) })
  }

  const statusOptions = useMemo<CustomSelectOption[]>(
    () => [
      { value: 'draft', label: isZh ? '草稿' : 'Draft' },
      { value: 'ready', label: isZh ? '已就绪' : 'Ready' },
      { value: 'approved', label: isZh ? '已定稿' : 'Approved' },
    ],
    [isZh],
  )

  const handleSave = async () => {
    await onSaveItem(item.id, {
      title: title.trim() || item.title,
      icon,
      status,
      variables_json: vars,
      compiled_output: compiledOutput,
      kit_collection_id: kitCollectionId || undefined,
      linked_asset_ids: linkedAssetIds,
    })
  }

  const handleCopy = async () => {
    if (!compiledOutput.trim()) return
    await host.copyText(compiledOutput)
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
    pushToast({ tone: 'success', title: t('designer.copied') })
  }

  return (
    <section
      data-testid="drama-item-composer"
      className="weft-card flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl"
    >
      <DramaComposerHeader
        title={title}
        icon={icon}
        accent={stageSpec.accent}
        status={status}
        statusOptions={statusOptions}
        solutionLabel={parsedRef ? `${parsedRef.pkg}/${parsedRef.id}` : undefined}
        writeDisabled={writeDisabled}
        saving={saving}
        onChangeTitle={setTitle}
        onChangeIcon={setIcon}
        onChangeStatus={setStatus}
        onOpenSourceWorkbench={
          parsedRef
            ? () =>
                navigate(
                  buildDesignerUrl({
                    repo: parsedRef.repo,
                    pkg: parsedRef.pkg,
                    id: parsedRef.id,
                    role: activeRole?.name || item.role || 'main',
                    locale: activeVariant?.locale || item.locale || 'en',
                    mode: 'author',
                  }),
                )
            : undefined
        }
        onSave={() => void handleSave()}
      />

      <DramaComposerSubBar
        isCharacterStage={isCharacterStage}
        subTab={subTab}
        kitCollectionId={kitCollectionId || undefined}
        upstreamSnippets={upstreamSnippets}
        writeDisabled={writeDisabled}
        onChangeSubTab={setSubTab}
        onInjectUpstream={injectUpstream}
      />

      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        {isCharacterStage && subTab === 'visual_lock' ? (
          <DramaCharacterVisualLock
            characterTitle={title}
            boundKitId={kitCollectionId || undefined}
            writeDisabled={writeDisabled}
            onSyncKitToItem={async ({
              kitCollectionId: nextKitId,
              linkedAssetIds: nextAssets,
              referenceBindingsJson,
            }) => {
              const nextVars = { ...vars, reference_bindings_json: referenceBindingsJson }
              setKitCollectionId(nextKitId)
              setLinkedAssetIds(nextAssets)
              setVars(nextVars)
              await onSaveItem(item.id, {
                kit_collection_id: nextKitId || undefined,
                linked_asset_ids: nextAssets,
                variables_json: nextVars,
              })
            }}
          />
        ) : (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="space-y-4 xl:col-span-6">
              {parsedRef ? (
                <ComposeFieldsList
                  visibleFields={visibleFields}
                  inputByName={inputByName}
                  savedVars={vars}
                  onChangeVar={(name, val) => setVars((prev) => ({ ...prev, [name]: val }))}
                />
              ) : (
                <div className="space-y-2">
                  <label
                    htmlFor="drama-custom-prompt"
                    className="block text-[11px] font-medium text-[var(--text-secondary)]"
                  >
                    {t('drama.customPromptLabel')}
                  </label>
                  <textarea
                    id="drama-custom-prompt"
                    rows={12}
                    disabled={writeDisabled}
                    value={customOutput}
                    onChange={(e) => setCustomOutput(e.target.value)}
                    placeholder={t('drama.customPromptPlaceholder')}
                    className="weft-well w-full resize-y rounded-2xl p-4 font-mono text-xs leading-relaxed placeholder:text-[var(--text-muted)]"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-col rounded-2xl bg-[var(--bg-canvas)] p-4 ring-1 ring-[var(--border-hairline)] xl:col-span-6">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                  <span>{t('compose.tabProse')}</span>
                  {compiling && <Loader2 className="h-3 w-3 animate-spin text-[var(--amber)]" />}
                </div>
                <Button
                  variant="secondary"
                  size="xs"
                  disabled={!compiledOutput.trim()}
                  onClick={() => void handleCopy()}
                >
                  {copied ? (
                    <Check className="h-3 w-3 text-[var(--emerald)]" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{copied ? t('designer.copied') : t('compose.copyPrompt')}</span>
                </Button>
              </div>
              <WeftMarkdown
                testId="drama-compiled-preview"
                content={compiledOutput}
                emptyText={t('drama.compiledEmptyHint')}
                compact
                className="min-h-[260px] flex-1"
                onAssetClick={(assetId) => navigate(buildVaultUrl({ asset: assetId }))}
              />
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
