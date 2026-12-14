import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Copy, KeyRound, Link2, ShieldCheck } from 'lucide-react'
import { handleProGateError } from '../../api/endpoints/license'
import {
  createRemoteNode,
  enrollRemoteNode,
  remoteAcpQueryKeys,
  type AllowedRemoteRiskTier,
  type EnrollRemoteNodeResponse,
  type RemoteNodeTransport,
  type RemoteSandboxTier,
} from '../../api/endpoints/remoteAcp'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Modal } from '../../components/ui/Modal'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

type EnrollMode = 'token' | 'direct'

interface RemoteNodeEnrollModalProps {
  open: boolean
  onClose: () => void
}

const INPUT_CLS =
  'h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--ink)] focus:border-[var(--line-strong)] focus:outline-none'

export function RemoteNodeEnrollModal({ open, onClose }: RemoteNodeEnrollModalProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const openAuthModal = useUIStore((s) => s.openAuthModal)

  const [mode, setMode] = useState<EnrollMode>('token')
  const [name, setName] = useState('')
  const [endpointUrl, setEndpointUrl] = useState('')
  const [bearerToken, setBearerToken] = useState('')
  const [transport, setTransport] = useState<RemoteNodeTransport>('wss')
  const [riskTier, setRiskTier] = useState<AllowedRemoteRiskTier>('R1')
  const [sandboxTier, setSandboxTier] = useState<RemoteSandboxTier>('tier1_os_sandbox')
  const [submitting, setSubmitting] = useState(false)
  const [issued, setIssued] = useState<EnrollRemoteNodeResponse | null>(null)
  const [copiedField, setCopiedField] = useState<'cmd' | 'token' | null>(null)

  const handleClose = () => {
    setIssued(null)
    setName('')
    setEndpointUrl('')
    setBearerToken('')
    setSubmitting(false)
    onClose()
  }

  const handleCopy = async (text: string, field: 'cmd' | 'token') => {
    try {
      await host.copyText(text)
      setCopiedField(field)
      pushToast({ tone: 'success', title: t('common.copied') })
      setTimeout(() => setCopiedField((c) => (c === field ? null : c)), 1500)
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || submitting) return
    setSubmitting(true)
    try {
      if (mode === 'token') {
        const res = await enrollRemoteNode({
          name: name.trim(),
          transport,
          allowed_risk_tier: riskTier,
          sandbox_tier: sandboxTier,
        })
        setIssued(res)
        void qc.invalidateQueries({ queryKey: remoteAcpQueryKeys.nodes })
      } else {
        if (!endpointUrl.trim()) return
        await createRemoteNode({
          name: name.trim(),
          endpoint_url: endpointUrl.trim(),
          transport,
          token: bearerToken.trim() || undefined,
          allowed_risk_tier: riskTier,
          sandbox_tier: sandboxTier,
        })
        void qc.invalidateQueries({ queryKey: remoteAcpQueryKeys.nodes })
        pushToast({ tone: 'success', title: t('remoteAcp.nodeSavedToast') })
        handleClose()
      }
    } catch (err) {
      if (handleProGateError(err, openAuthModal, 'remote_acp')) {
        handleClose()
        return
      }
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={t('remoteAcp.enrollModalTitle')}
      subtitle={t('remoteAcp.enrollModalSubtitle')}
      widthClass="max-w-lg"
    >
      <div data-testid="remote-node-enroll-modal" className="space-y-3.5 text-xs">
        {issued ? (
          <div data-testid="remote-enroll-result" className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ok)]">
              <ShieldCheck className="h-4 w-4" />
              <span>{t('remoteAcp.tokenIssuedTitle')}</span>
            </div>
            <p className="text-[11px] leading-relaxed text-[var(--ink-2)]">
              {t('remoteAcp.tokenIssuedHint')}
            </p>
            <div className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] p-3 font-mono text-[11px] break-all text-[var(--ink)]">
              {issued.connect_command}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Button
                  size="xs"
                  variant="primary"
                  data-testid="copy-enroll-cmd-btn"
                  onClick={() => void handleCopy(issued.connect_command, 'cmd')}
                >
                  {copiedField === 'cmd' ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{t('remoteAcp.copyCommand')}</span>
                </Button>
                {issued.enrollment_token && (
                  <Button
                    size="xs"
                    variant="secondary"
                    data-testid="copy-enroll-token-btn"
                    onClick={() => void handleCopy(issued.enrollment_token, 'token')}
                  >
                    {copiedField === 'token' ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{t('remoteAcp.copyToken')}</span>
                  </Button>
                )}
              </div>
              <Button size="xs" variant="ghost" onClick={handleClose}>
                {t('common.close')}
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
            <SegmentedPill
              size="xs"
              value={mode}
              onChange={setMode}
              ariaLabel={t('remoteAcp.enrollModalTitle')}
              options={[
                {
                  value: 'token' as EnrollMode,
                  label: t('remoteAcp.modeEnrollToken'),
                  icon: <KeyRound className="h-3 w-3" />,
                  testId: 'enroll-mode-token',
                },
                {
                  value: 'direct' as EnrollMode,
                  label: t('remoteAcp.modeDirectEndpoint'),
                  icon: <Link2 className="h-3 w-3" />,
                  testId: 'enroll-mode-direct',
                },
              ]}
            />

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
                {t('remoteAcp.fieldNodeName')}
              </label>
              <input
                required
                data-testid="enroll-node-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('remoteAcp.fieldNodeNamePlaceholder')}
                className={INPUT_CLS}
              />
            </div>

            {mode === 'direct' && (
              <>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
                    {t('remoteAcp.fieldEndpointUrl')}
                  </label>
                  <input
                    required
                    type="url"
                    data-testid="enroll-endpoint-url"
                    value={endpointUrl}
                    onChange={(e) => setEndpointUrl(e.target.value)}
                    placeholder={t('remoteAcp.fieldEndpointPlaceholder')}
                    className={`${INPUT_CLS} font-mono`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
                    {t('remoteAcp.fieldBearerToken')}
                  </label>
                  <input
                    type="password"
                    data-testid="enroll-bearer-token"
                    value={bearerToken}
                    onChange={(e) => setBearerToken(e.target.value)}
                    placeholder={t('remoteAcp.fieldBearerPlaceholder')}
                    className={`${INPUT_CLS} font-mono`}
                  />
                </div>
              </>
            )}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
                  {t('remoteAcp.fieldTransport')}
                </label>
                <SegmentedPill
                  size="xs"
                  value={transport}
                  onChange={setTransport}
                  ariaLabel={t('remoteAcp.fieldTransport')}
                  options={[
                    { value: 'wss', label: t('remoteAcp.transportWss') },
                    { value: 'https_sse', label: t('remoteAcp.transportHttpsSse') },
                  ]}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
                  {t('remoteAcp.fieldRiskTier')}
                </label>
                <SegmentedPill
                  size="xs"
                  value={riskTier}
                  onChange={setRiskTier}
                  ariaLabel={t('remoteAcp.fieldRiskTier')}
                  options={[
                    { value: 'R0', label: 'R0' },
                    { value: 'R1', label: 'R1' },
                    { value: 'R2', label: 'R2' },
                    { value: 'R3', label: 'R3' },
                  ]}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
                {t('remoteAcp.fieldSandboxTier')}
              </label>
              <CustomSelect
                value={sandboxTier}
                onChange={(v) => setSandboxTier(v as RemoteSandboxTier)}
                ariaLabel={t('remoteAcp.fieldSandboxTier')}
                className="w-full"
                options={[
                  { value: 'tier1_os_sandbox', label: t('remoteAcp.sandboxTier1') },
                  { value: 'tier2_hardened_container', label: t('remoteAcp.sandboxTier2') },
                  { value: 'tier3_kata_microvm', label: t('remoteAcp.sandboxTier3') },
                  { value: 'none', label: t('remoteAcp.sandboxNone') },
                ]}
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={handleClose}>
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                variant="primary"
                data-testid="enroll-submit-btn"
                disabled={submitting}
              >
                {submitting
                  ? t('remoteAcp.generating')
                  : mode === 'token'
                    ? t('remoteAcp.generateToken')
                    : t('remoteAcp.connectNode')}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  )
}
