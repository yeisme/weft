import { useState } from 'react'
import { Eye, ShieldAlert } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, QAStatus } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'

interface AssetQuickLookModalProps {
  open: boolean
  asset?: AssetDTO
  readOnly?: boolean
  onClose: () => void
  onQuickQA: (asset: AssetDTO, qa: QAStatus) => Promise<void> | void
}

export function AssetQuickLookModal({
  open,
  asset,
  readOnly = false,
  onClose,
  onQuickQA,
}: AssetQuickLookModalProps) {
  const [checkerBackdrop, setCheckerBackdrop] = useState(true)

  return (
    <Modal
      open={open && Boolean(asset)}
      onClose={onClose}
      widthClass="max-w-4xl"
      title={
        <span className="flex items-center gap-2">
          <Eye className="h-4 w-4 text-[var(--text-muted)]" />
          <span>{asset?.title || asset?.id}</span>
        </span>
      }
      subtitle={
        asset && (
          <span className="font-mono text-[11px]">
            {asset.id}
            {asset.blob?.width && asset.blob?.height
              ? ` · ${asset.blob.width}×${asset.blob.height}`
              : ''}
            {asset.blob?.mime ? ` · ${asset.blob.mime}` : ''}
          </span>
        )
      }
    >
      {asset && (
        <div className="space-y-4">
          <div
            className={`relative flex max-h-[60vh] min-h-[300px] items-center justify-center overflow-hidden rounded-lg border border-[var(--border-hairline)] ${
              checkerBackdrop ? 'weft-checkerboard' : 'bg-[#0b0c0e]'
            }`}
          >
            <img
              src={resolveAssetMediaUrl(asset.id, 'preview1024')}
              alt={asset.title || asset.id}
              className="max-h-[58vh] max-w-full object-contain"
            />
            {asset.blob?.fake_alpha_suspect && (
              <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 py-1 text-xs font-medium text-[var(--danger)] backdrop-blur-sm">
                <ShieldAlert className="h-3.5 w-3.5" />
                Fake checkerboard transparency suspected
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Button
                size="xs"
                variant={asset.qa_status === 'approved' ? 'primary' : 'secondary'}
                disabled={readOnly}
                onClick={() => void onQuickQA(asset, 'approved')}
              >
                1 · Approve
              </Button>
              <Button
                size="xs"
                variant={asset.qa_status === 'rejected' ? 'danger' : 'secondary'}
                disabled={readOnly}
                onClick={() => void onQuickQA(asset, 'rejected')}
              >
                2 · Reject
              </Button>
              <Button
                size="xs"
                variant="ghost"
                disabled={readOnly}
                onClick={() => void onQuickQA(asset, 'pending')}
              >
                3 · Pending
              </Button>
            </div>
            <Button
              size="xs"
              variant="secondary"
              onClick={() => setCheckerBackdrop((v) => !v)}
            >
              Backdrop: {checkerBackdrop ? 'Checkerboard' : 'Dark Matte'}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
