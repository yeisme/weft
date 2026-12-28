import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  deleteMcpClient,
  listMcpClientPresets,
  listMcpClients,
  mcpClientQueryKeys,
  testMcpClient,
  upsertMcpClient,
  type ExternalMcpClientDTO,
  type ExternalMcpPresetDTO,
  type ExternalMcpTestReportDTO,
} from '../../api/endpoints/mcpClients'
import { formatActionError } from '../../api/errorMessage'
import { Question } from '../../components/page/Question'
import { useI18nStore } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { EcosystemConnectorsStrip } from './EcosystemConnectorsStrip'
import { serviceName } from './hostWords'
import { McpServiceDialog } from './McpServiceDialog'
import './connectPages.css'

/** The other side of MCP: services your Agents may use. Secrets stay with the daemon and never come back. */
export function ExternalMcpPanel() {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)
  const qc = useQueryClient()
  const [byHand, setByHand] = useState(false)
  const [removing, setRemoving] = useState<ExternalMcpClientDTO | null>(null)
  const [reports, setReports] = useState<Record<string, ExternalMcpTestReportDTO>>({})

  const presetsQuery = useQuery({ queryKey: mcpClientQueryKeys.presets, queryFn: ({ signal }) => listMcpClientPresets(signal) })
  const clientsQuery = useQuery({ queryKey: mcpClientQueryKeys.clients, queryFn: ({ signal }) => listMcpClients(signal) })

  const refresh = () => void qc.invalidateQueries({ queryKey: mcpClientQueryKeys.clients })
  const nameOf = (id: string) => serviceName(clientsQuery.data?.items.find((c) => c.id === id)?.name ?? id)
  const fail = (title: string) => (err: unknown) => pushToast({ tone: 'error', ...formatActionError(err, title) })

  const upsertMut = useMutation({
    mutationFn: upsertMcpClient,
    onSuccess: refresh,
    onError: fail(zh ? '没有保存成功' : 'It was not saved'),
  })
  const deleteMut = useMutation({
    mutationFn: deleteMcpClient,
    onSuccess: () => {
      refresh()
      pushToast({ tone: 'info', title: zh ? '已移除' : 'Removed' })
    },
    onError: fail(zh ? '没有移除成功' : 'It was not removed'),
  })
  const testMut = useMutation({
    mutationFn: testMcpClient,
    onSuccess: (report) => {
      setReports((prev) => ({ ...prev, [report.server_id]: report }))
      pushToast({
        tone: report.ok ? 'success' : 'error',
        title: report.ok
          ? zh ? `${nameOf(report.server_id)} 连上了（${report.tool_count} 个工具，${report.latency_ms}ms）` : `${nameOf(report.server_id)} connected (${report.tool_count} tools, ${report.latency_ms}ms)`
          : `${nameOf(report.server_id)}: ${report.error || (zh ? '没连上' : 'failed')}`,
      })
    },
    onError: fail(zh ? '没有测试成功' : 'The test did not run'),
  })

  /** A new one, from a preset or by hand: say so once it is saved. */
  const add = (body: Parameters<typeof upsertMcpClient>[0]) =>
    upsertMut.mutate(body, {
      onSuccess: (saved) => {
        setByHand(false)
        pushToast({ tone: 'success', title: zh ? `已接入：${serviceName(saved.name)}` : `Connected: ${serviceName(saved.name)}` })
      },
    })
  const addPreset = (preset: ExternalMcpPresetDTO) =>
    add({
      id: preset.id, name: preset.name, description: preset.description, transport: preset.transport, url: preset.url,
      command: preset.command, args: preset.args, env_allowlist: preset.env_allowlist, preset_id: preset.id, enabled: true,
    })
  // Saving replaces the whole entry, so what the page does not show (headers) has to go back with it.
  const toggle = (c: ExternalMcpClientDTO, enabled: boolean) => {
    const entry = {
      id: c.id, name: c.name, description: c.description, transport: c.transport, headers: c.headers,
      url: c.url, command: c.command, args: c.args, env_allowlist: c.env_allowlist, preset_id: c.preset_id, enabled,
    }
    upsertMut.mutate(entry)
  }

  return (
    <div data-testid="external-mcp-panel" className="weft-mcp-services">
      <EcosystemConnectorsStrip
        presets={presetsQuery.data?.items ?? []}
        clients={clientsQuery.data?.items ?? []}
        loading={clientsQuery.isPending}
        error={clientsQuery.isError}
        onRetry={() => void clientsQuery.refetch()}
        // Connecting writes over a service of the same id, so not before it is known which there are.
        adding={upsertMut.isPending || !clientsQuery.isSuccess}
        testingId={testMut.isPending ? testMut.variables : undefined}
        reports={reports}
        onAddPreset={addPreset}
        onAddByHand={() => setByHand(true)}
        onToggle={toggle}
        onTest={(id) => testMut.mutate(id)}
        onRemove={setRemoving}
      />
      {byHand && <McpServiceDialog saving={upsertMut.isPending} onClose={() => setByHand(false)} onSave={add} />}
      {removing && (
        <Question testId="external-mcp-remove" title={zh ? `移除「${serviceName(removing.name)}」？` : `Remove “${serviceName(removing.name)}”?`} yes={zh ? '移除' : 'Remove'} onNo={() => setRemoving(null)}
          body={zh ? '存着的密钥也会一起删掉。' : 'The saved key is deleted with it.'}
          onYes={() => { const { id } = removing; setRemoving(null); deleteMut.mutate(id) }} />
      )}
    </div>
  )
}
