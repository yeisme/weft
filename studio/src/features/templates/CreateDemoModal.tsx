import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Sparkles, Upload } from 'lucide-react'
import { createTemplateDemo } from '../../api/endpoints/demos'
import { ingestAsset, listAssets } from '../../api/endpoints/vault'
import type { SolutionKeyDTO, TemplateDemoDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { UNIVERSAL_MEDIA_ACCEPT } from '../vault/media/mediaKind'

interface CreateDemoModalProps {
  open: boolean
  solutionKey: SolutionKeyDTO | null
  role?: string
  onClose: () => void
  onCreated?: (demo: TemplateDemoDTO) => void
}

const TARGET_MODEL_OPTIONS: CustomSelectOption[] = [
  { value: 'midjourney', label: 'Midjourney' },
  { value: 'flux', label: 'Flux' },
  { value: 'kling_seedance', label: 'Kling / Seedance' },
  { value: 'eikona_scaena', label: 'Eikona / Scaena' },
  { value: 'comfyui', label: 'ComfyUI' },
  { value: 'production_markdown', label: 'Production Markdown' },
]

export function CreateDemoModal({
  open,
  solutionKey,
  role = 'main',
  onClose,
  onCreated,
}: CreateDemoModalProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [sourceMode, setSourceMode] = useState<'upload' | 'vault'>('vault')
  const [title, setTitle] = useState('')
  const [summary, setSummary] = useState('')
  const [selectedAssetId, setSelectedAssetId] = useState('')
  const [compareAssetId, setCompareAssetId] = useState('')
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [targetModel, setTargetModel] = useState('midjourney')
  const [variablesText, setVariablesText] = useState('{\n  \n}')
  const [isFeatured, setIsFeatured] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const assetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets({}),
    queryFn: ({ signal }) => listAssets({}, signal),
    enabled: open,
  })

  const assets = useMemo(() => assetsQuery.data?.items ?? [], [assetsQuery.data?.items])
  const effectiveAssetId = selectedAssetId || assets[0]?.id || ''

  const assetOptions = useMemo<CustomSelectOption[]>(
    () =>
      assets.map((a) => ({
        value: a.id,
        label: a.title || a.id,
        badge: a.blob?.media_kind || a.blob?.mime?.split('/')[0],
      })),
    [assets],
  )

  const compareOptions = useMemo<CustomSelectOption[]>(
    () => [
      { value: '', label: isZh ? '无对比图' : 'None' },
      ...assetOptions,
    ],
    [assetOptions, isZh],
  )

  if (!open || !solutionKey) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
    setError('')

    let parsedVars: Record<string, unknown> | undefined
    const trimmedVars = variablesText.trim()
    if (trimmedVars && trimmedVars !== '{}') {
      try {
        const parsed = JSON.parse(trimmedVars) as unknown
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error(isZh ? '变量快照必须是 JSON 对象' : 'Variables must be a JSON object')
        }
        parsedVars = parsed as Record<string, unknown>
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
        return
      }
    }

    setSubmitting(true)
    try {
      let mediaAssetId = effectiveAssetId
      if (sourceMode === 'upload') {
        if (!uploadFile) {
          throw new Error(isZh ? '请选择要上传的媒体文件' : 'Please select a media file to upload')
        }
        const ingested = await ingestAsset({
          file: uploadFile,
          filename: uploadFile.name,
          title: title.trim() || uploadFile.name.replace(/\.[^/.]+$/, ''),
          kind: 'render',
          source_label: 'demo-upload',
        })
        mediaAssetId = ingested.asset.id
        void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      }
      if (!mediaAssetId) {
        throw new Error(isZh ? '请选择或上传 Demo 媒体资产' : 'Select or upload a demo media asset')
      }

      const created = await createTemplateDemo({
        repo_id: solutionKey.repo,
        package: solutionKey.package,
        solution_id: solutionKey.id,
        role,
        title: title.trim() || `${solutionKey.id} Demo`,
        summary: summary.trim() || undefined,
        media_asset_id: mediaAssetId,
        compare_asset_id: compareAssetId || undefined,
        target_model: targetModel || undefined,
        variables_json: parsedVars,
        is_featured: isFeatured,
      })
      void qc.invalidateQueries({ queryKey: queryKeys.templateDemosAll })
      pushToast({ tone: 'success', title: t('demos.createdToast'), description: created.title })
      onCreated?.(created)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      widthClass="max-w-lg"
      title={t('demos.createTitle')}
      subtitle={`${solutionKey.package}/${solutionKey.id} · ${t('demos.createSubtitle')}`}
    >
      <form
        data-testid="create-demo-modal"
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-4 text-xs"
      >
        <div className="space-y-1.5">
          <label htmlFor="demo-title" className="block text-[11px] font-medium text-[var(--text-secondary)]">
            {t('demos.titleLabel')}
          </label>
          <input
            id="demo-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('demos.titlePlaceholder')}
            className="weft-well h-10 w-full rounded-xl px-3.5 text-xs placeholder:text-[var(--text-muted)]"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="demo-summary" className="block text-[11px] font-medium text-[var(--text-secondary)]">
            {t('demos.summaryLabel')}
          </label>
          <input
            id="demo-summary"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder={t('demos.summaryPlaceholder')}
            className="weft-well h-10 w-full rounded-xl px-3.5 text-xs placeholder:text-[var(--text-muted)]"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              {t('demos.mediaSourceLabel')}
            </span>
            <div className="inline-flex rounded-full bg-[var(--bg-well)] p-0.5 text-[10px]">
              <button
                type="button"
                onClick={() => setSourceMode('vault')}
                className={`rounded-full px-2.5 py-0.5 cursor-pointer ${
                  sourceMode === 'vault'
                    ? 'bg-[var(--accent)] font-medium text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {t('demos.sourceVault')}
              </button>
              <button
                type="button"
                onClick={() => setSourceMode('upload')}
                className={`rounded-full px-2.5 py-0.5 cursor-pointer ${
                  sourceMode === 'upload'
                    ? 'bg-[var(--accent)] font-medium text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {t('demos.sourceUpload')}
              </button>
            </div>
          </div>

          {sourceMode === 'vault' ? (
            <CustomSelect
              variant="well"
              value={effectiveAssetId}
              options={
                assetOptions.length > 0
                  ? assetOptions
                  : [{ value: '', label: isZh ? '暗房暂无资产' : 'No Vault assets', disabled: true }]
              }
              ariaLabel={t('demos.selectVaultAsset')}
              onChange={setSelectedAssetId}
              className="w-full"
            />
          ) : (
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-well)] px-4 py-4 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
              <Upload className="h-4 w-4" />
              <span className="truncate">
                {uploadFile
                  ? uploadFile.name
                  : isZh
                    ? '选择图片 / 视频 / 音频 / PDF / Markdown / HTML 文件'
                    : 'Pick Image / Video / Audio / PDF / Markdown / HTML file'}
              </span>
              <input
                type="file"
                accept={UNIVERSAL_MEDIA_ACCEPT}
                className="hidden"
                onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
              />
            </label>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
              {t('demos.targetModelLabel')}
            </span>
            <CustomSelect
              variant="well"
              value={targetModel}
              options={TARGET_MODEL_OPTIONS}
              ariaLabel={t('demos.targetModelLabel')}
              onChange={setTargetModel}
              className="w-full"
            />
          </div>
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
              {t('demos.compareAssetLabel')}
            </span>
            <CustomSelect
              variant="well"
              value={compareAssetId}
              options={compareOptions}
              ariaLabel={t('demos.compareAssetLabel')}
              onChange={setCompareAssetId}
              className="w-full"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="demo-vars-json" className="block text-[11px] font-medium text-[var(--text-secondary)]">
            {t('demos.variablesJsonLabel')}
          </label>
          <textarea
            id="demo-vars-json"
            rows={4}
            value={variablesText}
            onChange={(e) => setVariablesText(e.target.value)}
            className="weft-well w-full rounded-2xl p-3 font-mono text-[11px]"
          />
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[var(--text-secondary)]">
          <input
            type="checkbox"
            checked={isFeatured}
            onChange={(e) => setIsFeatured(e.target.checked)}
            className="rounded"
          />
          <span>{t('demos.featuredLabel')}</span>
        </label>

        {error && (
          <p className="rounded-2xl bg-[var(--danger-bg)] px-3.5 py-2 text-[11px] text-[var(--danger)]">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" size="sm" onClick={onClose}>
            {t('library.cancel')}
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={submitting}>
            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            <span>{t('demos.addDemo')}</span>
          </Button>
        </div>
      </form>
    </Modal>
  )
}
