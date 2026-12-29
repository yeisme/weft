import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { acpQueryKeys } from '../../api/endpoints/acp'
import {
  checkRemoteNodeHealth,
  deleteRemoteNode,
  listRemoteEngines,
  listRemoteNodes,
  remoteAcpQueryKeys,
  revokeRemoteNode,
  type RemoteAcpNodeDTO,
} from '../../api/endpoints/remoteAcp'
import { Part } from '../../components/page/Part'
import { Question } from '../../components/page/Question'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { Tooltip } from '../../components/ui/Tooltip'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { PartLoading, QueryError } from './PartStates'
import { RemoteAcpSecurityLab } from './RemoteAcpSecurityLab'
import { RemoteAgentModal } from './RemoteAgentModal'
import { RemoteNodeCard } from './RemoteNodeCard'
import { RemoteNodeEnrollModal } from './RemoteNodeEnrollModal'

/** Agents on other computers: the computers, what can run there, and what would be stopped. Its parts stand among those of the page. */
export function RemoteAcpPanel() {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const [enrolling, setEnrolling] = useState(false)
  const [checkingId, setCheckingId] = useState<string | null>(null)
  const [binding, setBinding] = useState<RemoteAcpNodeDTO | null>(null)
  const [asking, setAsking] = useState<{ what: 'revoke' | 'delete'; node: RemoteAcpNodeDTO } | null>(null)
  const menu = useContextMenu<RemoteAcpNodeDTO>()
  const enginesQuery = useQuery({ queryKey: remoteAcpQueryKeys.engines, queryFn: ({ signal }) => listRemoteEngines(signal), staleTime: 30_000, retry: false })
  const nodesQuery = useQuery({ queryKey: remoteAcpQueryKeys.nodes, queryFn: ({ signal }) => listRemoteNodes(signal), staleTime: 15_000, retry: false })
  const engines = enginesQuery.data?.engines ?? []
  const protocol = enginesQuery.data?.protocol
  const fingerprints = engines.filter((engine) => engine.sha256)
  const nodes = nodesQuery.data?.items ?? []
  const eligible = engines.filter((engine) => !engine.local_only_non_route && engine.id !== 'agy-acp')
  const canRun = !enginesQuery.isError && eligible.length > 0
  const chosen = menu.menu.data
  const failed = () => pushToast({ tone: 'error', title: t('common.actionFailed') })

  const check = async (node: RemoteAcpNodeDTO) => {
    setCheckingId(node.id)
    try {
      const res = await checkRemoteNodeHealth(node.id)
      void qc.invalidateQueries({ queryKey: remoteAcpQueryKeys.nodes })
      const lat = res.latency_ms !== undefined ? ` (${res.latency_ms}ms)` : ''
      pushToast({
        tone: res.ok ? 'success' : 'warning',
        title: `${node.name} · ${res.ok ? t('agentMgr.healthy') : t('agentMgr.unhealthy')}${lat}`,
        description: res.ok ? undefined : t('common.actionFailed'),
      })
    } catch {
      failed()
    } finally {
      setCheckingId(null)
    }
  }
  const answer = async () => {
    if (!asking) return
    const { what, node } = asking
    setAsking(null)
    try {
      if (what === 'revoke') {
        await revokeRemoteNode(node.id)
        void qc.invalidateQueries({ queryKey: acpQueryKeys.agents })
        pushToast({ tone: 'warning', title: zh ? `已吊销「${node.name}」` : `Revoked “${node.name}”` })
      } else {
        await deleteRemoteNode(node.id)
        pushToast({ tone: 'success', title: t('remoteAcp.deletedToast') })
      }
      void qc.invalidateQueries({ queryKey: remoteAcpQueryKeys.nodes })
    } catch {
      failed()
    }
  }

  return (
    <>
      <Part testId="remote-acp-panel" name={zh ? '远程节点' : 'Remote nodes'} count={nodes.length || undefined} note={zh ? '配对另一台电脑，使用那里的 Agent。' : 'Pair another computer to use its Agents.'}
        beside={!readOnly && (
          <Tooltip label={t('remoteAcp.enrollNode')}>
            <button type="button" className="weft-icon-btn" data-size="sm" data-testid="enroll-remote-node-btn" aria-label={t('remoteAcp.enrollNode')} onClick={() => setEnrolling(true)}><Plus size={15} /></button>
          </Tooltip>
        )}>
        {nodesQuery.isError ? <QueryError testId="remote-nodes-query-error" onRetry={() => void nodesQuery.refetch()} />
          : nodesQuery.isPending ? <PartLoading />
          : !nodes.length ? (readOnly
            ? <p className="weft-part-none">{zh ? '还没有远程节点。' : 'No remote nodes yet.'}</p>
            : <button type="button" className="weft-more" onClick={() => setEnrolling(true)}><Plus size={15} /><span>{zh ? '还没有远程节点，配对一个' : 'No remote nodes yet. Pair one'}</span></button>)
          : nodes.map((node) => (
            <RemoteNodeCard key={node.id} node={node} checking={checkingId === node.id} canBind={!readOnly && canRun && node.state === 'online'}
              onBind={() => setBinding(node)} onHealth={() => void check(node)} onMenu={readOnly ? undefined : (at) => menu.openAt(at.x, at.y, node)} />
          ))}
      </Part>

      <Part name={zh ? '引擎' : 'Engines'} note={zh ? '这台电脑上的 Agent 程序。没特别标出的，都能放到远程节点上用。' : 'Agent programs on this computer. Unless marked, they may run on a remote node.'}>
        {enginesQuery.isError ? <QueryError testId="remote-engines-query-error" onRetry={() => void enginesQuery.refetch()} />
          : enginesQuery.isPending ? <PartLoading />
          : !engines.length ? <p className="weft-part-none">{zh ? '没有找到引擎。' : 'No engines found.'}</p>
          : engines.map((engine) => (
            <div key={engine.id} className="weft-line" data-still="" data-off={!engine.available || undefined} data-testid={`remote-engine-card-${engine.id}`}>
              <div className="weft-line-words">
                <b>
                  {engine.name || engine.id}
                  {!engine.available && <em>{zh ? '没安装' : 'Not installed'}</em>}
                  {engine.local_only_non_route && <em data-tone="warn" data-testid={`engine-local-only-${engine.id}`}>{zh ? '只能在本机用' : 'This computer only'}</em>}
                </b>
              </div>
            </div>
          ))}
        {!enginesQuery.isError && (protocol || fingerprints.length > 0) && (
          <details className="weft-opens" data-testid="remote-diagnostics">
            <summary className="weft-more">{zh ? '技术诊断' : 'Technical diagnostics'}<ChevronRight size={14} aria-hidden="true" /></summary>
            <dl className="weft-opened grid gap-3 text-[13px] leading-5 text-[var(--ink-2)]">
              {protocol && <div><dt>{zh ? '连接协议' : 'Connection protocol'}</dt><dd className="font-mono" data-testid="remote-acp-protocol">{protocol}</dd></div>}
              {fingerprints.map((engine) => (
                <div key={engine.id}>
                  <dt>{engine.name || engine.id}</dt>
                  <dd className="select-text font-mono text-[12px] [overflow-wrap:anywhere]">sha256:{engine.sha256}</dd>
                </div>
              ))}
            </dl>
          </details>
        )}
      </Part>

      <Part name={zh ? '安全检查' : 'Safety check'}>
        <RemoteAcpSecurityLab />
      </Part>

      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={chosen?.name} testId="remote-node-menu" items={chosen ? [
        ...(chosen.state === 'revoked' ? [] : [{ id: 'revoke', label: zh ? '吊销' : 'Revoke', icon: <Ban size={16} />, danger: true, onSelect: () => setAsking({ what: 'revoke', node: chosen }) }]),
        { id: 'delete', label: t('common.delete'), icon: <Trash2 size={16} />, danger: true, onSelect: () => setAsking({ what: 'delete', node: chosen }) },
      ] : []} />
      {asking && (
        <Question testId={`remote-node-${asking.what}`} onNo={() => setAsking(null)} onYes={() => void answer()}
          title={asking.what === 'revoke' ? (zh ? `吊销「${asking.node.name}」？` : `Revoke “${asking.node.name}”?`) : zh ? `删除「${asking.node.name}」？` : `Delete “${asking.node.name}”?`}
          yes={asking.what === 'revoke' ? (zh ? '吊销' : 'Revoke') : t('common.delete')}
          body={asking.what === 'revoke'
            ? (zh ? '马上停用它，存着的令牌一起删掉。要再用得重新配对。' : 'It is stopped at once and its saved token is deleted. Pair it again to use it.')
            : zh ? '存着的令牌也一起删掉。' : 'The saved token is deleted with it.'} />
      )}
      {binding && <RemoteAgentModal node={binding} engines={canRun ? eligible : []} onClose={() => setBinding(null)} />}
      {enrolling && <RemoteNodeEnrollModal onClose={() => setEnrolling(false)} />}
    </>
  )
}
