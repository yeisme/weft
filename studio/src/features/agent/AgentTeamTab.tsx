import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Edit3, Loader2, Plus, Trash2 } from 'lucide-react'
import {
  createAgentProfile,
  deleteAgentProfile,
  updateAgentProfile,
} from '../../api/endpoints/agents'
import type { AgentProfileDTO, AgentProviderDTO } from '../../api/types.gen'
import {
  CreativeIconBadge,
  type AccentPalette,
  type CreativeIconName,
} from '../../components/icons/CreativeIcon'
import { IconPickerPopover } from '../../components/icons/IconPickerPopover'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { MCP_TOOL_NAMES } from './agentContext'

interface AgentTeamTabProps {
  agents: AgentProfileDTO[]
  providers: AgentProviderDTO[]
  writeDisabled: boolean
}

export function AgentTeamTab({ agents, providers, writeDisabled }: AgentTeamTabProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [editingId, setEditingId] = useState<string | 'new' | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [icon, setIcon] = useState<CreativeIconName>('sparkles')
  const [accent, setAccent] = useState<AccentPalette>('amber')
  const [systemPrompt, setSystemPrompt] = useState('')
  const [providerId, setProviderId] = useState('')
  const [model, setModel] = useState('')
  const [allowedTools, setAllowedTools] = useState<string[]>([
    'weft_drama_get',
    'weft_template_search',
  ])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const providerOptions = useMemo<CustomSelectOption[]>(
    () => [
      { value: '', label: t('agent.providerDefaultOpt') },
      ...providers.map((p) => ({ value: p.id, label: p.name, badge: p.default_model })),
    ],
    [providers, t],
  )

  const openCreate = () => {
    setEditingId('new')
    setName('')
    setDescription('')
    setIcon('sparkles')
    setAccent('violet')
    setSystemPrompt('')
    setProviderId('')
    setModel('')
    setAllowedTools(['weft_drama_get', 'weft_template_search', 'weft_asset_search'])
    setError('')
  }

  const openEdit = (agent: AgentProfileDTO) => {
    setEditingId(agent.id)
    setName(agent.name)
    setDescription(agent.description ?? '')
    setIcon((agent.icon || 'sparkles') as CreativeIconName)
    setAccent((agent.accent_color || 'amber') as AccentPalette)
    setSystemPrompt(agent.system_prompt)
    setProviderId(agent.provider_id ?? '')
    setModel(agent.model ?? '')
    setAllowedTools(agent.allowed_tools ?? [])
    setError('')
  }

  const toggleTool = (toolName: string) => {
    setAllowedTools((prev) =>
      prev.includes(toolName) ? prev.filter((item) => item !== toolName) : [...prev, toolName],
    )
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (writeDisabled || saving || !name.trim()) return
    setSaving(true)
    setError('')
    try {
      const payload = {
        name: name.trim(),
        description: description.trim() || undefined,
        icon,
        accent_color: accent,
        system_prompt: systemPrompt.trim() || 'You are a helpful Weft Studio creative assistant.',
        provider_id: providerId || undefined,
        model: model.trim() || undefined,
        allowed_tools: allowedTools,
        enabled: true,
      }
      if (editingId === 'new') {
        await createAgentProfile(payload)
      } else if (editingId) {
        await updateAgentProfile(editingId, payload)
      }
      void qc.invalidateQueries({ queryKey: queryKeys.agentProfiles })
      pushToast({ tone: 'success', title: t('agent.savedAgentToast') })
      setEditingId(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (agent: AgentProfileDTO) => {
    if (writeDisabled || agent.builtin) return
    try {
      await deleteAgentProfile(agent.id)
      void qc.invalidateQueries({ queryKey: queryKeys.agentProfiles })
      pushToast({ tone: 'info', title: t('agent.deletedAgentToast') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <div data-testid="agent-team-tab" className="space-y-4 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-[var(--text-primary)]">
          {t('agent.tabTeam')} ({agents.length})
        </span>
        {!writeDisabled && (
          <Button
            variant="primary"
            size="xs"
            data-testid="agent-create-btn"
            onClick={openCreate}
          >
            <Plus className="h-3 w-3" />
            <span>{t('agent.createAgent')}</span>
          </Button>
        )}
      </div>

      {editingId && (
        <form
          data-testid="agent-editor-form"
          onSubmit={(e) => void handleSave(e)}
          className="space-y-3 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-3.5"
        >
          <div className="flex items-center gap-3">
            <IconPickerPopover
              icon={icon}
              accent={accent}
              size="md"
              onChange={({ icon: nextIcon, accent: nextAccent }) => {
                setIcon(nextIcon)
                setAccent(nextAccent)
              }}
            />
            <div className="min-w-0 flex-1 space-y-1">
              <input
                value={name}
                data-testid="agent-name-input"
                onChange={(e) => setName(e.target.value)}
                placeholder={t('agent.nameLabel')}
                className="weft-well h-9 w-full rounded-xl px-3 text-xs"
              />
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t('agent.descLabel')}
                className="weft-well h-8 w-full rounded-xl px-3 text-[11px]"
              />
            </div>
          </div>

          <div className="space-y-1">
            <span className="block text-[10.5px] font-medium text-[var(--text-secondary)]">
              {t('agent.systemPromptLabel')}
            </span>
            <textarea
              rows={3}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              className="weft-well w-full rounded-xl p-2.5 text-[11px]"
            />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <CustomSelect
              variant="well"
              value={providerId}
              options={providerOptions}
              ariaLabel={t('agent.providerBindLabel')}
              onChange={setProviderId}
              className="w-full"
            />
            <input
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={t('agent.modelOverrideLabel')}
              className="weft-well h-9 w-full rounded-xl px-3 font-mono text-[11px]"
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-[10.5px] font-medium text-[var(--text-secondary)]">
              {t('agent.allowedToolsLabel')}
            </span>
            <div className="flex flex-wrap gap-1">
              {MCP_TOOL_NAMES.filter(
                (tool) => tool !== 'weft_asset_ingest' && tool !== 'weft_evidence_record',
              ).map((tool) => {
                const active = allowedTools.includes(tool)
                return (
                  <button
                    key={tool}
                    type="button"
                    onClick={() => toggleTool(tool)}
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--emerald-bg)] text-[var(--emerald)]'
                        : 'bg-[var(--bg-well)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {active && <Check className="h-2.5 w-2.5" />}
                    <span>{tool.replace(/^weft_/, '')}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {error && (
            <p className="rounded-xl bg-[var(--danger-bg)] px-3 py-1.5 text-[11px] text-[var(--danger)]">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="xs" onClick={() => setEditingId(null)}>
              {t('library.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="xs"
              data-testid="agent-save-btn"
              disabled={saving || !name.trim()}
            >
              {saving && <Loader2 className="h-3 w-3 animate-spin" />}
              <span>{t('designer.save')}</span>
            </Button>
          </div>
        </form>
      )}

      <div className="space-y-2.5">
        {agents.map((agent) => (
          <div
            key={agent.id}
            data-testid={`agent-profile-card-${agent.id}`}
            className="flex items-start justify-between gap-3 rounded-2xl bg-[var(--bg-well)] p-3"
          >
            <div className="flex min-w-0 items-start gap-2.5">
              <CreativeIconBadge icon={agent.icon} accent={agent.accent_color} size="sm" />
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-[var(--text-primary)]">{agent.name}</span>
                  <Badge tone={agent.builtin ? 'amber' : 'info'}>
                    {agent.builtin ? t('agent.builtinBadge') : t('agent.customBadge')}
                  </Badge>
                </div>
                {agent.description && (
                  <p className="line-clamp-2 text-[11px] text-[var(--text-secondary)]">
                    {agent.description}
                  </p>
                )}
                <div className="font-mono text-[10px] text-[var(--text-muted)]">
                  {agent.allowed_tools?.length ?? 0} tools
                  {agent.model ? ` · ${agent.model}` : ''}
                </div>
              </div>
            </div>

            {!writeDisabled && (
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  aria-label={t('agent.editAgent')}
                  onClick={() => openEdit(agent)}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                </button>
                {!agent.builtin && (
                  <button
                    type="button"
                    aria-label={t('agent.deleteAgent')}
                    onClick={() => void handleDelete(agent)}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
