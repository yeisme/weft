import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Bookmark, Eraser, Layers, Plus, Trash2 } from 'lucide-react'
import { getCollection, listAssets, listCollections } from '../../api/endpoints/vault'
import type { InputSpecDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore, type PreviewVarPreset } from '../../state/ui'
import { collectionToBindingsPayload } from '../vault/kitHelpers'

const EMPTY_PRESETS: readonly PreviewVarPreset[] = []

interface PreviewVarsSectionProps {
  scopeKey: string
  fieldNames: string[]
  inputByName: ReadonlyMap<string, InputSpecDTO>
  missingFields?: string[]
}

export function PreviewVarsSection({
  scopeKey,
  fieldNames,
  inputByName,
  missingFields,
}: PreviewVarsSectionProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const savedVars = useUIStore((s) => s.previewVars[scopeKey])
  const rawPresets = useUIStore((s) => s.previewPresets[scopeKey])
  const presets = rawPresets ?? EMPTY_PRESETS
  const pendingKitBindingsJson = useUIStore((s) => s.pendingKitBindingsJson)
  const setPendingKitBindingsJson = useUIStore((s) => s.setPendingKitBindingsJson)
  const setPreviewVar = useUIStore((s) => s.setPreviewVar)
  const setPreviewVarsBatch = useUIStore((s) => s.setPreviewVarsBatch)
  const clearPreviewVars = useUIStore((s) => s.clearPreviewVars)
  const savePreviewPreset = useUIStore((s) => s.savePreviewPreset)
  const deletePreviewPreset = useUIStore((s) => s.deletePreviewPreset)
  const pushToast = useUIStore((s) => s.pushToast)

  const [presetInputOpen, setPresetInputOpen] = useState(false)
  const [presetName, setPresetName] = useState('')
  const [injectingKit, setInjectingKit] = useState(false)

  const hasReferenceBindingsField = fieldNames.includes('reference_bindings_json')

  const kitsQuery = useQuery({
    queryKey: queryKeys.vaultCollections('subject_kit'),
    queryFn: ({ signal }) => listCollections({ kind: 'subject_kit' }, signal),
    enabled: hasReferenceBindingsField,
  })

  const kits = useMemo(() => kitsQuery.data?.items ?? [], [kitsQuery.data?.items])
  const kitOptions = useMemo<CustomSelectOption[]>(
    () =>
      kits.map((kit) => ({
        value: kit.id,
        label: kit.name,
        badge: kit.items ? String(kit.items.length) : undefined,
      })),
    [kits],
  )

  const handleInjectSubjectKit = async (collectionId: string) => {
    if (!collectionId) return
    setInjectingKit(true)
    try {
      const [col, assetsRes] = await Promise.all([getCollection(collectionId), listAssets({})])
      const assetsById = new Map(assetsRes.items.map((a) => [a.id, a]))
      const payload = collectionToBindingsPayload(col, assetsById)
      setPreviewVar(scopeKey, 'reference_bindings_json', JSON.stringify(payload, null, 2))
      pushToast({
        tone: 'success',
        title: `${t('designer.fillFromKit')}: ${col.name}`,
      })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setInjectingKit(false)
    }
  }

  const handleSavePreset = (e: React.FormEvent) => {
    e.preventDefault()
    if (!presetName.trim()) return
    const trimmed = presetName.trim()
    savePreviewPreset(scopeKey, trimmed, savedVars ?? {})
    setPresetName('')
    setPresetInputOpen(false)
    pushToast({ tone: 'success', title: `${t('designer.presets')}: ${trimmed}` })
  }

  return (
    <div className="max-h-[48%] space-y-3 overflow-y-auto border-b border-[var(--border-hairline)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="text-[11px] font-medium text-[var(--text-secondary)]">
          {t('designer.testVariables', { count: fieldNames.length })}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setPresetInputOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-well)] px-2.5 py-1 text-[10px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Plus className="h-2.5 w-2.5" />
            {t('designer.savePreset')}
          </button>
          {savedVars && Object.keys(savedVars).length > 0 && (
            <button
              type="button"
              onClick={() => clearPreviewVars(scopeKey)}
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <Eraser className="h-2.5 w-2.5" />
              {t('designer.clearVars')}
            </button>
          )}
        </div>
      </div>

      {presetInputOpen && (
        <form onSubmit={handleSavePreset} className="flex items-center gap-1.5">
          <input
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder={t('designer.presetPlaceholder')}
            className="weft-well h-7 min-w-0 flex-1 rounded-full px-3 text-[11px]"
          />
          <Button type="submit" size="xs" variant="primary" disabled={!presetName.trim()}>
            {isZh ? '确定' : 'OK'}
          </Button>
        </form>
      )}

      {presets.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {presets.map((p) => (
            <span
              key={p.id}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-well)] py-0.5 pl-2.5 pr-1.5 text-[10px]"
            >
              <button
                type="button"
                onClick={() => {
                  clearPreviewVars(scopeKey)
                  setPreviewVarsBatch(scopeKey, p.vars)
                }}
                className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Bookmark className="h-2.5 w-2.5 text-[var(--amber)]" />
                <span>{p.name}</span>
              </button>
              <button
                type="button"
                aria-label={`Delete preset ${p.name}`}
                onClick={() => deletePreviewPreset(scopeKey, p.id)}
                className="rounded-full p-0.5 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
              >
                <Trash2 className="h-2.5 w-2.5" />
              </button>
            </span>
          ))}
        </div>
      )}

      {hasReferenceBindingsField && pendingKitBindingsJson && (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--info-bg)] px-3 py-2 text-[11px] text-[var(--info)]">
          <span className="truncate">{t('designer.pendingKitBanner')}</span>
          <Button
            size="xs"
            variant="primary"
            onClick={() => {
              setPreviewVar(scopeKey, 'reference_bindings_json', pendingKitBindingsJson)
              setPendingKitBindingsJson(null)
            }}
          >
            {t('designer.applyPendingKit')}
          </Button>
        </div>
      )}

      {hasReferenceBindingsField && kits.length > 0 && (
        <CustomSelect
          variant="compact"
          value=""
          disabled={injectingKit}
          options={kitOptions}
          placeholder={t('designer.selectKit')}
          leadingIcon={<Layers className="h-3.5 w-3.5 text-[var(--info)]" />}
          ariaLabel={t('designer.fillFromKit')}
          onChange={(val) => {
            if (val) void handleInjectSubjectKit(val)
          }}
          className="w-full"
        />
      )}

      {fieldNames.length === 0 ? (
        <div className="text-[11px] text-[var(--text-muted)]">{t('designer.noPlaceholders')}</div>
      ) : (
        fieldNames.map((name) => {
          const spec = inputByName.get(name)
          const current = savedVars?.[name] ?? ''
          const isMissing = missingFields?.includes(name)
          return (
            <div key={name} className="space-y-1">
              <div className="flex items-center justify-between gap-1 text-[11px]">
                <label
                  htmlFor={`preview-var-${name}`}
                  className="flex items-center gap-1 truncate font-mono text-[var(--text-secondary)]"
                >
                  <span>{name}</span>
                  {(spec?.required || isMissing) && (
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--amber)]" />
                  )}
                </label>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">
                  {spec?.type ?? (isZh ? '未声明' : 'undeclared')}
                </span>
              </div>
              {spec?.type === 'enum' && spec.enum && spec.enum.length > 0 ? (
                <CustomSelect
                  id={`preview-var-${name}`}
                  variant="compact"
                  value={current}
                  options={[
                    { value: '', label: t('compose.selectOption') },
                    ...spec.enum.map((opt) => ({ value: String(opt), label: String(opt) })),
                  ]}
                  ariaLabel={name}
                  onChange={(val) => setPreviewVar(scopeKey, name, val)}
                  className="w-full"
                />
              ) : (
                <input
                  id={`preview-var-${name}`}
                  value={current}
                  onChange={(e) => setPreviewVar(scopeKey, name, e.target.value)}
                  placeholder={
                    spec?.examples?.[0]
                      ? String(spec.examples[0])
                      : spec?.default !== undefined
                        ? String(spec.default)
                        : t('compose.enterField', { field: name })
                  }
                  className="weft-well h-8 w-full rounded-xl px-3 font-mono text-[11px] placeholder:text-[var(--text-muted)]"
                />
              )}
            </div>
          )
        })
      )}
    </div>
  )
}
