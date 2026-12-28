import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { acpQueryKeys, createAcpAgent } from '../../api/endpoints/acp'
import type { RemoteAcpNodeDTO, RemoteEngineDTO } from '../../api/endpoints/remoteAcp'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Field, Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

/** Makes an Agent that works on a remote computer. `engines` are the ones that may run there. */
export function RemoteAgentModal({ node, engines, onClose }: { node: RemoteAcpNodeDTO; engines: RemoteEngineDTO[]; onClose: () => void }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const setActiveAgentId = useUIStore((s) => s.setActiveAgentId)
  // The computer says what it has. Without an answer, the first engine that may run remotely.
  const [first] = useState(() => engines.find((engine) => node.engines?.includes(engine.id)) ?? engines[0])
  const [engineId, setEngineId] = useState(first?.id ?? '')
  const [name, setName] = useState(first ? `${node.name} · ${first.name || first.id}` : node.name)
  const [saving, setSaving] = useState(false)

  const create = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !engines.some((engine) => engine.id === engineId) || saving) return
    setSaving(true)
    try {
      const created = await createAcpAgent({
        name: name.trim(), kind: 'acp_remote', remote_node_id: node.id, engine_id: engineId,
        sandbox_mode: 'read_only', max_concurrency: 2, timeout_sec: 120, enabled: true,
      })
      setActiveAgentId(created.id)
      void qc.invalidateQueries({ queryKey: acpQueryKeys.agents })
      pushToast({ tone: 'success', title: t('remoteAcp.agentBoundToast') })
      onClose()
    } catch {
      setSaving(false)
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  return (
    <Modal open onClose={onClose} title={zh ? `在「${node.name}」上建一个 Agent` : `New Agent on “${node.name}”`} widthClass="max-w-md">
      <form data-testid="bind-remote-agent-form" onSubmit={(e) => void create(e)} className="grid gap-4">
        <Field label={t('agentMgr.fieldName')}><Input required autoFocus data-testid="bind-remote-agent-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field as="div" label={t('remoteAcp.selectEngine')} hint={zh ? '它能改什么，由远程节点的策略决定。' : 'What it may change is decided by the remote node’s policy.'}>
          <CustomSelect value={engineId} onChange={setEngineId} ariaLabel={t('remoteAcp.selectEngine')} dataTestId="bind-remote-engine-select" className="w-full"
            options={engines.map((engine) => ({ value: engine.id, label: engine.name || engine.id }))} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" loading={saving} data-testid="bind-remote-agent-submit" disabled={!name.trim() || !engines.some((engine) => engine.id === engineId)}>{t('common.create')}</Button>
        </div>
      </form>
    </Modal>
  )
}
