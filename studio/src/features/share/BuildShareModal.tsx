import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import QRCode from 'qrcode'
import { Lock, Plus, Share2, X } from 'lucide-react'
import {
  createProjectShare,
  deleteProjectShare,
  listProjectShares,
  patchProjectShare,
  type ProjectShareDTO,
} from '../../api/endpoints/shares'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { resolveShareUrl, ShareLinkRow } from './ShareLinkRow'

interface BuildShareModalProps {
  open: boolean
  projectId: string
  projectTitle: string
  readOnly?: boolean
  onClose: () => void
}

export function BuildShareModal({
  open,
  projectId,
  projectTitle,
  readOnly = false,
  onClose,
}: BuildShareModalProps) {
  const { locale } = useI18n()
  const isZh = locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [creating, setCreating] = useState(false)
  const [shareLocale, setShareLocale] = useState<'auto' | 'zh-CN' | 'en' | 'bilingual'>('auto')
  const [expiryHours, setExpiryHours] = useState<string>('0')
  const [passcode, setPasscode] = useState('')
  const [showToc, setShowToc] = useState(true)
  const [allowDownload, setAllowDownload] = useState(true)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [qrToken, setQrToken] = useState<string | null>(null)
  const [qrEntry, setQrEntry] = useState<{ token: string; url: string } | null>(null)

  const sharesQuery = useQuery({
    queryKey: ['project', projectId, 'shares'],
    queryFn: ({ signal }) => listProjectShares(projectId, signal),
    enabled: open && Boolean(projectId),
    staleTime: 10_000,
    retry: false,
  })

  const shares = useMemo(() => sharesQuery.data?.items ?? [], [sharesQuery.data?.items])

  useEffect(() => {
    if (!qrToken) return
    const share = shares.find((s) => s.token === qrToken)
    if (!share) return
    const targetUrl = resolveShareUrl(share)
    let cancelled = false
    void QRCode.toDataURL(targetUrl, { width: 168, margin: 1 })
      .then((url) => {
        if (!cancelled) setQrEntry({ token: share.token, url })
      })
      .catch(() => {
        if (!cancelled) setQrEntry(null)
      })
    return () => {
      cancelled = true
    }
  }, [qrToken, shares])

  const qrDataUrl = qrToken && qrEntry?.token === qrToken ? qrEntry.url : ''

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, open])

  if (!open) return null

  const invalidate = () => void qc.invalidateQueries({ queryKey: ['project', projectId, 'shares'] })

  const handleCreate = async () => {
    if (readOnly || creating) return
    setCreating(true)
    try {
      const hoursNum = Number(expiryHours)
      const created = await createProjectShare(projectId, {
        locale: shareLocale,
        show_toc: showToc,
        allow_download: allowDownload,
        expires_in_hours: hoursNum > 0 ? hoursNum : undefined,
        passcode: passcode.trim() ? passcode.trim() : undefined,
      })
      setPasscode('')
      setQrToken(created.token)
      invalidate()
      pushToast({ tone: 'success', title: isZh ? '已生成只读分享链接' : 'Read-only share link created' })
    } catch (err) {
      pushToast({
        tone: 'error',
        title: err instanceof Error ? err.message : isZh ? '创建分享链接失败' : 'Failed to create share link',
      })
    } finally {
      setCreating(false)
    }
  }

  const handleCopy = async (share: ProjectShareDTO) => {
    try {
      await host.copyText(resolveShareUrl(share))
      setCopiedId(share.id)
      setTimeout(() => setCopiedId((curr) => (curr === share.id ? null : curr)), 1600)
      pushToast({ tone: 'success', title: isZh ? '分享链接已复制' : 'Share URL copied' })
    } catch {
      pushToast({ tone: 'error', title: isZh ? '复制失败' : 'Copy failed' })
    }
  }

  const handleToggleRevoke = async (share: ProjectShareDTO) => {
    if (readOnly) return
    try {
      await patchProjectShare(projectId, share.id, { revoked: !share.revoked_at })
      invalidate()
      pushToast({
        tone: 'info',
        title: share.revoked_at
          ? isZh ? '分享链接已重新启用' : 'Share link re-enabled'
          : isZh ? '分享链接已撤销' : 'Share link revoked',
      })
    } catch {
      pushToast({ tone: 'error', title: isZh ? '操作失败' : 'Action failed' })
    }
  }

  const handleDelete = async (share: ProjectShareDTO) => {
    if (readOnly) return
    try {
      await deleteProjectShare(projectId, share.id)
      if (qrToken === share.token) setQrToken(null)
      invalidate()
    } catch {
      pushToast({ tone: 'error', title: isZh ? '删除失败' : 'Delete failed' })
    }
  }

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isZh ? '分享只读链接' : 'Share Read-Only Link'}
      data-testid="build-share-modal"
      onClick={onClose}
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[86dvh] w-full max-w-lg flex-col overflow-hidden rounded-[16px] border border-[var(--line-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-float)]"
      >
        <div className="flex items-start justify-between gap-2 border-b border-[var(--line)] px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[14px] font-semibold text-[var(--ink)]">
              <Share2 className="h-4 w-4 text-[var(--signal)]" />
              <span>{isZh ? '局域网 / 只读分享链接' : 'LAN & Read-Only Share Links'}</span>
            </div>
            <p className="mt-0.5 truncate text-[11px] text-[var(--ink-3)]">
              {projectTitle || (isZh ? '未命名文档' : 'Untitled document')} ·{' '}
              {isZh ? '免登录直读，自动屏蔽私密资产' : 'Zero-login read-only view, private assets excluded'}
            </p>
          </div>
          <button
            type="button"
            data-testid="build-share-close"
            aria-label={isZh ? '关闭' : 'Close'}
            onClick={onClose}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          {!readOnly && (
            <div className="space-y-2.5 rounded-[12px] border border-[var(--line)] bg-[var(--bg-canvas)] p-3">
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="space-y-1">
                  <span className="block font-medium text-[var(--ink-2)]">
                    {isZh ? '阅读语言' : 'Display locale'}
                  </span>
                  <CustomSelect
                    value={shareLocale}
                    onChange={(v) => setShareLocale(v as typeof shareLocale)}
                    variant="compact"
                    menuClassName="!z-[var(--z-nested-popover)]"
                    ariaLabel={isZh ? '阅读语言' : 'Display locale'}
                    options={[
                      { value: 'auto', label: isZh ? '自动跟随文档' : 'Auto' },
                      { value: 'zh-CN', label: '简体中文' },
                      { value: 'en', label: 'English' },
                      { value: 'bilingual', label: isZh ? '中英对照切换' : 'Bilingual toggle' },
                    ]}
                  />
                </div>

                <div className="space-y-1">
                  <span className="block font-medium text-[var(--ink-2)]">
                    {isZh ? '链接有效期' : 'Expiration'}
                  </span>
                  <CustomSelect
                    value={expiryHours}
                    onChange={setExpiryHours}
                    variant="compact"
                    menuClassName="!z-[var(--z-nested-popover)]"
                    ariaLabel={isZh ? '链接有效期' : 'Expiration'}
                    options={[
                      { value: '0', label: isZh ? '永不过期' : 'Never expires' },
                      { value: '24', label: isZh ? '24 小时' : '24 hours' },
                      { value: '168', label: isZh ? '7 天' : '7 days' },
                      { value: '720', label: isZh ? '30 天' : '30 days' },
                    ]}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--ink-2)]">
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={showToc}
                    onChange={(e) => setShowToc(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-[var(--signal)]"
                  />
                  <span>{isZh ? '显示浮动目录 / TOC' : 'Show Outline & TOC'}</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={allowDownload}
                    onChange={(e) => setAllowDownload(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-[var(--signal)]"
                  />
                  <span>{isZh ? '允许下载 .md 源码' : 'Allow .md download'}</span>
                </label>
              </div>

              <div className="flex items-center gap-2 pt-0.5">
                <div className="relative flex-1">
                  <Lock className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--ink-3)]" />
                  <input
                    type="text"
                    data-testid="share-passcode-input"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder={isZh ? '可选访问口令（4-32 位，留空则公开）' : 'Optional passcode (4-32 chars)'}
                    className="weft-bare-input h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] pr-2.5 pl-7 text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-3)]"
                  />
                </div>
                <button
                  type="button"
                  data-testid="build-share-create-btn"
                  disabled={creating}
                  onClick={() => void handleCreate()}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[8px] bg-[var(--accent)] px-3 text-[11px] font-semibold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{creating ? (isZh ? '生成中…' : 'Creating…') : (isZh ? '创建链接' : 'Create Link')}</span>
                </button>
              </div>
            </div>
          )}

          <div className="space-y-2">
            {sharesQuery.isLoading ? (
              <div className="py-6 text-center text-xs text-[var(--ink-3)]">
                {isZh ? '正在加载分享列表…' : 'Loading share links…'}
              </div>
            ) : shares.length === 0 ? (
              <div
                data-testid="build-share-empty"
                className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-well)] py-6 text-center text-xs text-[var(--ink-3)]"
              >
                {isZh ? '还没有分享链接，点击上方「创建链接」即可一键生成。' : 'No share links yet. Create one above.'}
              </div>
            ) : (
              shares.map((share) => (
                <ShareLinkRow
                  key={share.id}
                  share={share}
                  isZh={isZh}
                  readOnly={readOnly}
                  copied={copiedId === share.id}
                  showingQr={qrToken === share.token}
                  qrDataUrl={qrDataUrl}
                  onCopy={() => void handleCopy(share)}
                  onToggleQr={() => setQrToken(qrToken === share.token ? null : share.token)}
                  onToggleRevoke={() => void handleToggleRevoke(share)}
                  onDelete={() => void handleDelete(share)}
                />
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal
}
