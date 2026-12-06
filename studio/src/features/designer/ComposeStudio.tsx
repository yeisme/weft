import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { previewRender } from '../../api/endpoints/solutions'
import { getCollection, listAssets, listCollections } from '../../api/endpoints/vault'
import type {
  InputSpecDTO,
  PreviewResponse,
  RoleDTO,
  SolutionDetailDTO,
} from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore, type PreviewVarPreset } from '../../state/ui'
import { collectionToBindingsPayload } from '../vault/kitHelpers'
import { ComposeFieldsList } from './ComposeFieldsList'
import { ComposeKitCard } from './ComposeKitCard'
import { ComposeOutputCard } from './ComposeOutputCard'
import {
  buildLocalSubstitutedText,
  extractBoundKitPreview,
} from './composeHelpers'
import { extractUniqueTokenNames } from './PromptEditor/model'

const EMPTY_PRESETS: readonly PreviewVarPreset[] = []
const EMPTY_VARS: Record<string, string> = {}

interface ComposeStudioProps {
  solution: SolutionDetailDTO
  activeRole: RoleDTO
  activeLocale: string
  promptText: string
  promptRef: string
  templateDigest?: string
  onSelectRole: (roleName: string, locale: string) => void
}

export function ComposeStudio({
  solution,
  activeRole,
  activeLocale,
  promptText,
  promptRef,
  templateDigest,
  onSelectRole,
}: ComposeStudioProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'

  const scopeKey = `${solution.key.repo}/${solution.key.package}/${solution.key.id}/${activeRole.name}/${activeLocale}`
  const savedVars = useUIStore((s) => s.previewVars[scopeKey]) ?? EMPTY_VARS
  const presets = useUIStore((s) => s.previewPresets[scopeKey]) ?? EMPTY_PRESETS
  const pendingKitBindingsJson = useUIStore((s) => s.pendingKitBindingsJson)
  const setPendingKitBindingsJson = useUIStore((s) => s.setPendingKitBindingsJson)
  const setPreviewVar = useUIStore((s) => s.setPreviewVar)
  const setPreviewVarsBatch = useUIStore((s) => s.setPreviewVarsBatch)
  const clearPreviewVars = useUIStore((s) => s.clearPreviewVars)
  const savePreviewPreset = useUIStore((s) => s.savePreviewPreset)
  const deletePreviewPreset = useUIStore((s) => s.deletePreviewPreset)
  const pushToast = useUIStore((s) => s.pushToast)

  const [activePresetId, setActivePresetId] = useState<string | null>(null)
  const [presetFormOpen, setPresetFormOpen] = useState(false)
  const [presetName, setPresetName] = useState('')
  const [boundKitName, setBoundKitName] = useState<string | null>(null)
  const [loadingKit, setLoadingKit] = useState(false)
  const [previewResult, setPreviewResult] = useState<PreviewResponse | null>(null)
  const [compiling, setCompiling] = useState(false)
  const seqRef = useRef(0)

  const kitsQuery = useQuery({
    queryKey: queryKeys.vaultCollections('subject_kit'),
    queryFn: ({ signal }) => listCollections({ kind: 'subject_kit' }, signal),
  })
  const kits = useMemo(() => kitsQuery.data?.items ?? [], [kitsQuery.data?.items])

  useEffect(() => {
    if (!pendingKitBindingsJson) return
    setPreviewVar(scopeKey, 'reference_bindings_json', pendingKitBindingsJson)
    setPendingKitBindingsJson(null)
  }, [pendingKitBindingsJson, scopeKey, setPendingKitBindingsJson, setPreviewVar])

  const fieldNames = useMemo(() => {
    const ordered = new Set<string>()
    for (const inp of activeRole.contract?.inputs ?? []) ordered.add(inp.name)
    for (const tok of extractUniqueTokenNames(promptText)) ordered.add(tok)
    return Array.from(ordered)
  }, [activeRole.contract?.inputs, promptText])

  const inputByName = useMemo(() => {
    const map = new Map<string, InputSpecDTO>()
    for (const inp of activeRole.contract?.inputs ?? []) map.set(inp.name, inp)
    return map
  }, [activeRole.contract?.inputs])

  const visibleFields = useMemo(
    () => fieldNames.filter((name) => name !== 'reference_bindings_json'),
    [fieldNames],
  )

  const effectiveVars = useMemo(() => {
    const out: Record<string, unknown> = {}
    for (const name of fieldNames) {
      const userVal = savedVars[name]
      if (userVal !== undefined && userVal !== '') {
        const spec = inputByName.get(name)
        if (spec?.type === 'boolean') out[name] = userVal === 'true'
        else if (
          (spec?.type === 'integer' || spec?.type === 'number') &&
          !Number.isNaN(Number(userVal))
        ) {
          out[name] = Number(userVal)
        } else {
          out[name] = userVal
        }
      }
    }
    return out
  }, [fieldNames, inputByName, savedVars])

  useEffect(() => {
    const seq = ++seqRef.current
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setCompiling(true)
      void previewRender(
        solution.key.repo,
        {
          package: solution.key.package,
          solution_id: solution.key.id,
          role: activeRole.name,
          locale: activeLocale,
          prompt_override: promptText,
          variables: effectiveVars,
        },
        controller.signal,
      )
        .then((res) => {
          if (seq !== seqRef.current) return
          setPreviewResult(res)
          setCompiling(false)
        })
        .catch(() => {
          if (controller.signal.aborted || seq !== seqRef.current) return
          setCompiling(false)
        })
    }, 180)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [
    activeLocale,
    activeRole.name,
    effectiveVars,
    promptText,
    solution.key.id,
    solution.key.package,
    solution.key.repo,
  ])

  const handleSelectKit = async (collectionId: string) => {
    setLoadingKit(true)
    try {
      const [col, assetsRes] = await Promise.all([getCollection(collectionId), listAssets({})])
      const assetsById = new Map(assetsRes.items.map((a) => [a.id, a]))
      const payload = collectionToBindingsPayload(col, assetsById)
      setPreviewVar(scopeKey, 'reference_bindings_json', JSON.stringify(payload, null, 2))
      setBoundKitName(col.name)
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setLoadingKit(false)
    }
  }

  const handleSaveSnapshot = () => {
    const stamp = new Date().toLocaleTimeString(isZh ? 'zh-CN' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
    })
    const label = isZh ? `快照 ${stamp}` : `Snapshot ${stamp}`
    savePreviewPreset(scopeKey, label, savedVars)
    pushToast({ tone: 'success', title: t('compose.snapshotSaved'), description: label })
  }

  const boundPreview = useMemo(
    () => extractBoundKitPreview(savedVars.reference_bindings_json, locale),
    [locale, savedVars.reference_bindings_json],
  )

  const resolvedBoundKitName = useMemo(() => {
    if (boundKitName) return boundKitName
    if (boundPreview.assetIds.length === 0) return null
    const matched = kits.find((k) =>
      k.items?.some((it) => boundPreview.assetIds.includes(it.asset_id)),
    )
    return matched?.name ?? null
  }, [boundKitName, boundPreview.assetIds, kits])

  const title = isZh
    ? solution.locales?.['zh-CN']?.title || solution.locales?.en?.title || solution.key.id
    : solution.locales?.en?.title || solution.locales?.['zh-CN']?.title || solution.key.id
  const summary = isZh
    ? solution.locales?.['zh-CN']?.summary || solution.locales?.en?.summary || ''
    : solution.locales?.en?.summary || solution.locales?.['zh-CN']?.summary || ''

  const compiledText = previewResult?.rendered?.trim()
    ? previewResult.rendered
    : buildLocalSubstitutedText(promptText, savedVars)

  const missingCount = useMemo(() => {
    if (previewResult?.missing) return previewResult.missing.length
    return visibleFields.filter((name) => {
      const spec = inputByName.get(name)
      return spec?.required && !savedVars[name]?.trim()
    }).length
  }, [inputByName, previewResult?.missing, savedVars, visibleFields])

  const substitutedValues = useMemo(
    () => visibleFields.map((n) => savedVars[n] ?? '').filter((v) => v.trim().length > 0),
    [savedVars, visibleFields],
  )

  return (
    <div data-testid="compose-studio" className="h-full overflow-y-auto bg-[var(--bg-canvas)]">
      <div className="mx-auto grid max-w-[1320px] grid-cols-1 items-start gap-8 px-6 pb-16 pt-24 sm:px-8 lg:grid-cols-12">
        <section className="flex flex-col gap-6 lg:col-span-5">
          <div className="space-y-3">
            <div className="space-y-1.5">
              <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
                {title}
              </h1>
              {summary && (
                <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{summary}</p>
              )}
            </div>

            {solution.roles.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {solution.roles.map((r) => {
                  const active = r.name === activeRole.name
                  const loc =
                    r.templates.find((tpl) => tpl.locale === activeLocale)?.locale ||
                    r.templates[0]?.locale ||
                    'en'
                  return (
                    <button
                      key={r.name}
                      type="button"
                      onClick={() => onSelectRole(r.name, loc)}
                      className={`rounded-full px-3 py-1 font-mono text-[11px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                          : 'bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {r.name}
                    </button>
                  )
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {presets.map((p) => (
                <span
                  key={p.id}
                  className={`inline-flex items-center gap-1 rounded-full py-1.5 pl-3.5 pr-2 text-xs font-medium transition-colors ${
                    activePresetId === p.id
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      clearPreviewVars(scopeKey)
                      setPreviewVarsBatch(scopeKey, p.vars)
                      setActivePresetId(p.id)
                    }}
                    className="cursor-pointer"
                  >
                    {p.name}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${p.name}`}
                    onClick={() => deletePreviewPreset(scopeKey, p.id)}
                    className="rounded-full p-0.5 opacity-60 hover:opacity-100 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}

              {presetFormOpen ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!presetName.trim()) return
                    savePreviewPreset(scopeKey, presetName.trim(), savedVars)
                    setPresetName('')
                    setPresetFormOpen(false)
                  }}
                  className="inline-flex items-center gap-1.5"
                >
                  <input
                    autoFocus
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                    placeholder={t('designer.presetPlaceholder')}
                    className="weft-well h-8 w-36 rounded-full px-3 text-xs placeholder:text-[var(--text-muted)]"
                  />
                  <button
                    type="submit"
                    disabled={!presetName.trim()}
                    className="rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-medium text-[var(--accent-fg)] disabled:opacity-40 cursor-pointer"
                  >
                    {isZh ? '保存' : 'Save'}
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setPresetFormOpen(true)}
                  className="rounded-full px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {t('compose.savePreset')}
                </button>
              )}
            </div>
          </div>

          <ComposeKitCard
            kits={kits}
            activeKitName={resolvedBoundKitName}
            boundAssetIds={boundPreview.assetIds}
            loadingKit={loadingKit}
            onSelectKit={handleSelectKit}
            onDetachKit={() => {
              setPreviewVar(scopeKey, 'reference_bindings_json', '')
              setBoundKitName(null)
            }}
          />

          <ComposeFieldsList
            visibleFields={visibleFields}
            inputByName={inputByName}
            savedVars={savedVars}
            onChangeVar={(name, val) => setPreviewVar(scopeKey, name, val)}
          />
        </section>

        <section className="lg:col-span-7">
          <ComposeOutputCard
            compiledText={compiledText}
            missingCount={missingCount}
            loading={compiling}
            promptRef={promptRef}
            templateDigest={templateDigest}
            roleName={activeRole.name}
            templateLocale={activeLocale}
            variables={effectiveVars}
            substitutedValues={substitutedValues}
            boundAssetIds={boundPreview.assetIds}
            boundTraitLabels={boundPreview.traitLabels}
            onSaveSnapshot={handleSaveSnapshot}
          />
        </section>
      </div>
    </div>
  )
}
