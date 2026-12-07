import { useState } from 'react'
import { Trash2, X } from 'lucide-react'
import type { AssetStage, BatchAssetsRequest, CollectionDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'

interface LibraryBatchBarProps {
  selectedCount: number
  folders: CollectionDTO[]
  onSelectAll: () => void
  onClearSelection: () => void
  onRunBatch: (body: Omit<BatchAssetsRequest, 'asset_ids'>, label: string) => Promise<void>
}

export function LibraryBatchBar({
  selectedCount,
  folders,
  onSelectAll,
  onClearSelection,
  onRunBatch,
}: LibraryBatchBarProps) {
  const { t } = useI18n()
  const [batchTag, setBatchTag] = useState('')

  return (
    <div
      data-testid="library-batch-bar"
      className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] bg-[var(--bg-surface)] px-4 py-1.5 text-xs"
    >
      <span className="font-medium tabular-nums text-[var(--ink)]">
        {t('library.selectedCount', { count: selectedCount })}
      </span>
      <button
        type="button"
        onClick={onSelectAll}
        className="text-[11px] text-[var(--signal)] hover:underline cursor-pointer"
      >
        {t('library.selectAll')}
      </button>

      <span className="h-3.5 w-px bg-[var(--line)]" />

      <div className="flex items-center gap-1">
        <input
          value={batchTag}
          onChange={(e) => setBatchTag(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && batchTag.trim()) {
              const tag = batchTag.trim().replace(/^#/, '')
              setBatchTag('')
              void onRunBatch({ add_tags: [tag] }, `+#${tag}`)
            }
          }}
          placeholder={t('library.batchTagPlaceholder')}
          className="h-7 w-36 rounded-[5px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2 text-[11px] focus:border-[var(--line-strong)] focus:outline-none"
        />
      </div>

      <CustomSelect
        value=""
        placeholder={t('library.batchStage')}
        variant="compact"
        className="w-28"
        ariaLabel={t('library.batchStage')}
        options={[
          { value: 'spark', label: t('stage.spark') },
          { value: 'curated', label: t('stage.curated') },
          { value: 'building', label: t('stage.building') },
          { value: 'realized', label: t('stage.realized') },
          { value: 'monetized', label: t('stage.monetized') },
        ]}
        onChange={(stage) => {
          if (stage) void onRunBatch({ stage: stage as AssetStage }, `stage:${stage}`)
        }}
      />

      <CustomSelect
        value=""
        placeholder={t('library.batchFolder')}
        variant="compact"
        className="w-32"
        ariaLabel={t('library.batchFolder')}
        options={folders.map((f) => ({ value: f.id, label: f.name }))}
        onChange={(folderId) => {
          if (folderId) void onRunBatch({ add_collection_id: folderId }, 'folder')
        }}
      />

      <Button
        size="xs"
        variant="danger"
        onClick={() => void onRunBatch({ delete: true }, t('common.delete'))}
      >
        <Trash2 className="h-3 w-3" />
        {t('common.delete')}
      </Button>

      <button
        type="button"
        onClick={onClearSelection}
        aria-label={t('library.deselect')}
        className="ml-auto rounded-[5px] p-1 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
