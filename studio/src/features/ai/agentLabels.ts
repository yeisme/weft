import type { AcpAgentDTO, AcpAgentHealthResponse, AgentSessionDTO } from '../../api/endpoints/acp'
import type { AutomationRuleDTO } from '../../api/endpoints/engine'
import type { TranslationKey, TranslatorFn } from '../../i18n'

/** The built-in Agent is simply Weft, unless somebody gave it a name. */
export function agentName(agent: Pick<AcpAgentDTO, 'name' | 'kind'> | undefined): string {
  if (!agent) return 'Agent'
  return agent.kind === 'byok' && /byok/i.test(agent.name) ? 'Weft' : agent.name
}

// An existing session is bound by the daemon. The saved preference only chooses new sessions.
export function sessionAgent(agents: AcpAgentDTO[], preferred: string, session?: AgentSessionDTO) {
  if (session?.agent_id || session?.agent_slug) {
    return agents.find((a) => a.id === session.agent_id || a.slug === session.agent_slug)
  }
  return agents.find((a) => a.id === preferred || a.slug === preferred) ?? agents[0]
}

export function agentTimeoutLabel(detail: string, locale: string) {
  if (!/^(?:context deadline exceeded|request timed out)$/i.test(detail.trim())) return undefined
  return locale === 'zh-CN' ? '等待回复超时' : 'Response timed out'
}

export function makeDefaultByokAgent(t: TranslatorFn): AcpAgentDTO {
  return {
    id: 'weft-byok',
    slug: 'weft-byok',
    name: t('agentMgr.kindByok'),
    kind: 'byok',
    command: '',
    sandbox_mode: 'read_only',
    max_concurrency: 2,
    timeout_sec: 120,
    enabled: true,
    builtin: true,
    status: 'idle',
  }
}

export function formatAgentKind(kind: string, t: TranslatorFn): string {
  switch (kind) {
    case 'byok':
      return t('agentMgr.kindByok')
    case 'acp_stdio':
      return t('agentMgr.kindAcpStdio')
    case 'acp_remote':
      return t('agentMgr.kindAcpRemote')
    case 'headless_cli':
      return t('agentMgr.kindHeadlessCli')
    default:
      return t('agentMgr.kindHeadlessCli')
  }
}

/** The three-to-four letter badge next to an agent's name. Product acronyms, so the same in every locale. */
export function agentKindTag(kind: string): 'BYOK' | 'ACP' | 'CLI' {
  if (kind === 'byok') return 'BYOK'
  return kind === 'acp_stdio' || kind === 'acp_remote' ? 'ACP' : 'CLI'
}

/**
 * The word for an agent's permission state. The session bar and the agent list both use it, so they cannot
 * drift apart. Where the setting has no effect it names that instead: a mode would promise what Weft cannot keep.
 */
export function permissionLabelKey(
  mode: AcpAgentDTO['sandbox_mode'],
  support: AcpAgentDTO['permission_support'],
): TranslationKey {
  if (support === 'unsupported') return 'permission.uncontrolled'
  if (support === 'remote_policy') return 'permission.remote'
  if (mode === 'confirm_all') return 'permission.review'
  if (mode === 'workspace_write') return 'permission.collab'
  return 'permission.readOnly'
}

/** The one-line caveat for a setting Weft does not enforce itself; nothing for `enforced`. */
export function permissionNoteKey(support: AcpAgentDTO['permission_support']): TranslationKey | undefined {
  if (support === 'on_request') return 'permission.onRequest'
  if (support === 'unsupported') return 'permission.unsupported'
  if (support === 'remote_policy') return 'permission.remotePolicy'
  return undefined
}

export function formatAgentStatus(status: string, t: TranslatorFn): string {
  switch (status) {
    case 'healthy':
    case 'ready':
      return t('agentMgr.statusHealthy')
    case 'running':
      return t('agentMgr.statusRunning')
    case 'error':
      return t('agentMgr.statusError')
    case 'unavailable':
      return t('agentMgr.statusUnavailable')
    default:
      return t('agentMgr.statusIdle')
  }
}

export function formatProviderMode(mode: string | undefined, t: TranslatorFn): string {
  switch (mode) {
    case 'live_llm_tools':
      return `${t('ai.modeLive')} · Tools`
    case 'live_llm':
      return t('ai.modeLive')
    case 'native_tools':
      return 'Native Tools'
    case 'acp_stdio':
      return t('dock.providerAcp')
    case 'acp_remote':
      return t('agentMgr.kindAcpRemote')
    case 'headless_cli':
      return t('dock.providerHeadless')
    case 'byok':
      return t('dock.providerByok')
    default:
      return t('ai.modeOffline')
  }
}

export type M14RuleTriggerEvent =
  | 'vault.asset'
  | 'creator.tags'
  | 'creator.project'
  | 'research.digest'
  | 'creator.task'
  | 'canvas.updated'

export type M14RuleActionKind =
  'run_skill' | 'run_agent' | 'auto_translate' | 'add_tags' | 'add_canvas_node' | 'create_task'

export function formatTriggerEvent(event: string, t: TranslatorFn): string {
  switch (event) {
    case 'vault.asset':
      return t('rules.eventVaultAsset')
    case 'creator.tags':
      return t('rules.eventCreatorTags')
    case 'creator.project':
      return t('rules.eventCreatorProject')
    case 'research.digest':
      return t('rules.eventResearchDigest')
    case 'creator.task':
      return t('rules.eventCreatorTask')
    case 'canvas.updated':
      return t('rules.eventCanvasUpdated')
    default:
      return event
  }
}

export function formatActionKind(kind: string, t: TranslatorFn): string {
  switch (kind) {
    case 'run_skill':
      return t('rules.actionRunSkill')
    case 'run_agent':
      return t('rules.actionRunAgent')
    case 'auto_translate':
      return t('rules.actionAutoTranslate')
    case 'add_tags':
      return t('rules.actionAddTags')
    case 'add_canvas_node':
      return t('rules.actionAddCanvasNode')
    case 'create_task':
      return t('rules.actionCreateTask')
    default:
      return kind
  }
}

export function formatRuleRunStatus(status: string, t: TranslatorFn): string {
  switch (status) {
    case 'completed':
    case 'ok':
    case 'success':
      return t('rules.statusCompleted')
    case 'running':
      return t('rules.statusRunning')
    case 'skipped':
      return t('rules.statusSkipped')
    case 'failed':
    case 'error':
      return t('rules.statusFailed')
    default:
      return t('rules.statusCompleted')
  }
}

const BUILTIN_RULE_KEYS: Record<
  string,
  { defaultEn: readonly string[]; nameKey: TranslationKey; descKey: TranslationKey }
> = {
  'web-capture-auto-tag': {
    defaultEn: ['Web Capture Auto-Tag'],
    nameKey: 'rule.webCaptureAutoTag.name',
    descKey: 'rule.webCaptureAutoTag.desc',
  },
  'high-rated-translate-en': {
    defaultEn: ['High-Rated Auto-Translate (EN)'],
    nameKey: 'rule.highRatedTranslateEn.name',
    descKey: 'rule.highRatedTranslateEn.desc',
  },
  'realized-project-monetize': {
    defaultEn: ['Realized Project Monetize Checklist'],
    nameKey: 'rule.realizedProjectMonetize.name',
    descKey: 'rule.realizedProjectMonetize.desc',
  },
  'research-digest-to-canvas': {
    defaultEn: ['Research Digest to Canvas', 'Pin Research Digests to Canvas'],
    nameKey: 'rule.researchDigestToCanvas.name',
    descKey: 'rule.researchDigestToCanvas.desc',
  },
  'high-priority-task-agent': {
    defaultEn: ['High-Priority Task Agent', 'Dispatch Agent on Urgent Tasks'],
    nameKey: 'rule.highPriorityTaskAgent.name',
    descKey: 'rule.highPriorityTaskAgent.desc',
  },
}

export function localizeRuleMeta(
  rule: Pick<AutomationRuleDTO, 'slug' | 'name' | 'description' | 'builtin'>,
  t: TranslatorFn,
): { name: string; description: string } {
  const mapped = rule.builtin ? BUILTIN_RULE_KEYS[rule.slug] : undefined
  if (!mapped) return { name: rule.name, description: rule.description ?? '' }
  const trimmed = rule.name.trim()
  const useLocalizedName = !trimmed || mapped.defaultEn.includes(trimmed)
  return {
    name: useLocalizedName ? t(mapped.nameKey) : rule.name,
    description: t(mapped.descKey),
  }
}

export function formatAgentHealthMessage(
  res: Pick<AcpAgentHealthResponse, 'ok' | 'message' | 'error'>,
  t: TranslatorFn,
): string | undefined {
  const raw = (res.message || res.error || '').trim()
  if (!raw) return undefined
  if (raw.startsWith('Built-in BYOK agent ready')) return t('agentMgr.healthByokOffline')
  if (raw.startsWith('BYOK provider ') || raw.startsWith('Connected to local provider ')) {
    return t('agentMgr.healthByokConfigured')
  }
  if (raw === 'ACP stdio initialize succeeded') return t('agentMgr.healthAcpReady')
  if (raw.startsWith('Headless CLI ') && raw.includes('found in PATH')) {
    return t('agentMgr.healthCliReady')
  }
  if (raw === 'Command not found in PATH') return t('agentMgr.healthCmdNotFound')
  return t('agentMgr.statusUnavailable')
}
