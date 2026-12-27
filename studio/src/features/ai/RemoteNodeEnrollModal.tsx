import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Copy } from 'lucide-react'
import {
  createRemoteNode,
  enrollRemoteNode,
  remoteAcpQueryKeys,
  type AllowedRemoteRiskTier,
  type EnrollRemoteNodeResponse,
  type RemoteNodeTransport,
  type RemoteSandboxTier,
} from '../../api/endpoints/remoteAcp'
import { Choice } from '../../components/page/PageBar'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Disclosure } from '../../components/ui/Disclosure'
import { Field, Input, PasswordInput } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { RISK_TIERS } from './remoteWords'
import './agentPages.css'

/** Brings another computer in, with a command to run over there or with its address. */
export function RemoteNodeEnrollModal({ onClose }: { onClose: () => void }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [mode, setMode] = useState<'token' | 'direct'>('token')
  const [name, setName] = useState('')
  const [endpointUrl, setEndpointUrl] = useState('')
  const [bearerToken, setBearerToken] = useState('')
  const [transport, setTransport] = useState<RemoteNodeTransport>('wss')
  const [riskTier, setRiskTier] = useState<AllowedRemoteRiskTier>('R1')
  const [sandboxTier, setSandboxTier] = useState<RemoteSandboxTier>('tier1_os_sandbox')
  const [submitting, setSubmitting] = useState(false)
  const [issued, setIssued] = useState<EnrollRemoteNodeResponse | null>(null)
  const [copied, setCopied] = useState<'cmd' | 'token' | null>(null)
  const address = zh ? '节点地址' : 'Address'
  const secret = zh ? '访问令牌' : 'Access token'
  const reach = zh ? '风险上限' : 'Risk limit'
  const sandbox = zh ? '沙箱' : 'Sandbox'

  const copy = async (text: string, what: 'cmd' | 'token') => {
    try {
      await host.copyText(text)
      setCopied(what)
      pushToast({ tone: 'success', title: t('common.copied') })
      setTimeout(() => setCopied((now) => (now === what ? null : now)), 1500)
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || (mode === 'direct' && !endpointUrl.trim()) || submitting) return
    setSubmitting(true)
    const common = { name: name.trim(), transport, allowed_risk_tier: riskTier, sandbox_tier: sandboxTier }
    try {
      if (mode === 'token') {
        setIssued(await enrollRemoteNode(common))
        void qc.invalidateQueries({ queryKey: remoteAcpQueryKeys.nodes })
      } else {
        await createRemoteNode({ ...common, endpoint_url: endpointUrl.trim(), token: bearerToken.trim() || undefined })
        void qc.invalidateQueries({ queryKey: remoteAcpQueryKeys.nodes })
        pushToast({ tone: 'success', title: t('remoteAcp.nodeSavedToast') })
        onClose()
      }
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={t('remoteAcp.enrollModalTitle')} subtitle={zh ? '把另一台电脑接进来，让那边的 Agent 替你做事。' : 'Bring in another computer and let its Agents work for you.'} widthClass="max-w-md">
      <div data-testid="remote-node-enroll-modal">
        {issued ? (
          <div data-testid="remote-enroll-result" className="grid gap-3">
            <p className="text-[13px] leading-5 text-[var(--ink-2)]">{zh ? '在那台电脑的终端里运行这条命令。令牌只显示这一次。' : 'Run this in a terminal on that computer. The token is shown only now.'}</p>
            <pre className="weft-shell-text">{issued.connect_command}</pre>
            <div className="flex flex-wrap justify-end gap-2">
              <Button onClick={onClose}>{t('common.close')}</Button>
              {issued.enrollment_token && (
                <Button data-testid="copy-enroll-token-btn" onClick={() => void copy(issued.enrollment_token, 'token')}>
                  {copied === 'token' ? <Check size={14} /> : <Copy size={14} />}{t('remoteAcp.copyToken')}
                </Button>
              )}
              <Button variant="primary" data-testid="copy-enroll-cmd-btn" onClick={() => void copy(issued.connect_command, 'cmd')}>
                {copied === 'cmd' ? <Check size={14} /> : <Copy size={14} />}{zh ? '复制命令' : 'Copy command'}
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void submit(e)} className="grid gap-4">
            <Choice wide label={zh ? '怎么接' : 'How to connect'} value={mode} onChange={setMode} options={[
              { value: 'token', label: zh ? '用配对命令' : 'With a command', testId: 'enroll-mode-token' },
              { value: 'direct', label: zh ? '填节点地址' : 'By address', testId: 'enroll-mode-direct' },
            ]} />
            <Field label={t('remoteAcp.fieldNodeName')}><Input required autoFocus data-testid="enroll-node-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('remoteAcp.fieldNodeNamePlaceholder')} /></Field>
            {mode === 'direct' && (
              <>
                <Field label={address}><Input required type="url" mono data-testid="enroll-endpoint-url" value={endpointUrl} onChange={(e) => setEndpointUrl(e.target.value)} placeholder={t('remoteAcp.fieldEndpointPlaceholder')} /></Field>
                <Field label={secret} hint={zh ? '只存在这台电脑上。' : 'Stays on this computer.'}><PasswordInput mono aria-label={secret} data-testid="enroll-bearer-token" autoComplete="off" value={bearerToken} onChange={(e) => setBearerToken(e.target.value)} /></Field>
              </>
            )}
            <Field as="div" label={reach} hint={`${RISK_TIERS[riskTier][zh ? 'zh' : 'en'][1]}${zh ? '' : ' '}${zh ? '实际能做什么，由远程节点的策略决定。' : 'What it can really do is decided by the node’s own policy.'}`}>
              <Choice wide label={reach} value={riskTier} onChange={setRiskTier}
                options={(Object.keys(RISK_TIERS) as AllowedRemoteRiskTier[]).map((tier) => ({ value: tier, label: RISK_TIERS[tier][zh ? 'zh' : 'en'][0], testId: `enroll-risk-${tier}` }))} />
            </Field>
            <Disclosure variant="line" label={zh ? '连接方式和沙箱' : 'Connection and sandbox'}>
              <div className="grid grid-cols-2 gap-3 pt-1">
                <Field as="div" label={t('remoteAcp.fieldTransport')}>
                  <CustomSelect value={transport} onChange={(value) => setTransport(value as RemoteNodeTransport)} ariaLabel={t('remoteAcp.fieldTransport')} className="w-full"
                    options={[{ value: 'wss', label: t('remoteAcp.transportWss') }, { value: 'https_sse', label: t('remoteAcp.transportHttpsSse') }]} />
                </Field>
                <Field as="div" label={sandbox}>
                  <CustomSelect value={sandboxTier} onChange={(value) => setSandboxTier(value as RemoteSandboxTier)} ariaLabel={sandbox} className="w-full"
                    options={[
                      { value: 'tier1_os_sandbox', label: zh ? '系统沙箱' : 'System sandbox' },
                      { value: 'tier2_hardened_container', label: zh ? '加固容器' : 'Hardened container' },
                      { value: 'tier3_kata_microvm', label: zh ? '微型虚拟机' : 'Small virtual machine' },
                      { value: 'none', label: t('remoteAcp.sandboxNone') },
                    ]} />
                </Field>
              </div>
            </Disclosure>
            <div className="flex justify-end gap-2">
              <Button onClick={onClose}>{t('common.cancel')}</Button>
              <Button type="submit" variant="primary" data-testid="enroll-submit-btn" loading={submitting}>
                {mode === 'token'
                  ? submitting ? t('remoteAcp.generating') : zh ? '生成配对命令' : 'Make the command'
                  : submitting ? t('common.saving') : t('remoteAcp.connectNode')}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  )
}
