import { useState } from 'react'
import { ChevronDown, ChevronRight, Lock, ShieldAlert, Sparkles } from 'lucide-react'
import {
  classifyRemoteRisk,
  previewRemoteScrub,
  type ClassifyRemoteRiskResponse,
  type RemoteRiskTier,
  type ScrubPreviewResponse,
} from '../../api/endpoints/remoteAcp'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

const LAB_ENGINES = [
  { id: 'claude-acp', label: 'claude-acp' },
  { id: 'codex-acp', label: 'codex-acp' },
  { id: 'agy-acp', label: 'agy-acp' },
  { id: 'pi-acp', label: 'pi-acp' },
  { id: 'opencode-acp', label: 'opencode-acp' },
  { id: 'mcp-native', label: 'mcp-native' },
] as const

const SAMPLE_SECRET_TEXT = [
  'ANTHROPIC_API_KEY=sk-ant-demo0123456789abcd',
  'GITHUB_PAT=ghp_demo0123456789abcdefghij',
  'ENROLL_TOKEN=enr_demo1234.0123456789abcdef',
].join('\n')

function riskTierTone(tier: RemoteRiskTier): BadgeTone {
  switch (tier) {
    case 'R0':
      return 'ok'
    case 'R1':
      return 'neutral'
    case 'R2':
      return 'signal'
    case 'R3':
      return 'star'
    case 'R4':
      return 'danger'
  }
}

export interface RemoteAcpSecurityLabProps {
  defaultOpen?: boolean
}

export function RemoteAcpSecurityLab({ defaultOpen = false }: RemoteAcpSecurityLabProps) {
  const { t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)

  const [open, setOpen] = useState(defaultOpen)
  const [engineId, setEngineId] = useState<string>('claude-acp')
  const [targetMode, setTargetMode] = useState<'remote' | 'local'>('remote')
  const [toolName, setToolName] = useState('fs/read_text_file')
  const [runningRisk, setRunningRisk] = useState(false)
  const [riskResult, setRiskResult] = useState<ClassifyRemoteRiskResponse | null>(null)

  const [scrubText, setScrubText] = useState('')
  const [runningScrub, setRunningScrub] = useState(false)
  const [scrubResult, setScrubResult] = useState<ScrubPreviewResponse | null>(null)

  const runRiskCheck = async (override?: {
    engineId: string
    remote: boolean
    toolName: string
    reverseProxyAgy?: boolean
  }) => {
    const nextEngine = override?.engineId ?? engineId
    const nextRemote = override ? override.remote : targetMode === 'remote'
    const nextTool = (override?.toolName ?? toolName).trim() || 'fs/read_text_file'
    setRunningRisk(true)
    try {
      const res = await classifyRemoteRisk({
        engine_id: nextEngine,
        remote: nextRemote,
        tool_name: nextTool,
        reverse_proxy_agy: override?.reverseProxyAgy,
      })
      setRiskResult(res)
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setRunningRisk(false)
    }
  }

  const handlePresetAgyBlock = () => {
    setEngineId('agy-acp')
    setTargetMode('remote')
    setToolName('shell')
    void runRiskCheck({
      engineId: 'agy-acp',
      remote: true,
      toolName: 'shell',
      reverseProxyAgy: true,
    })
  }

  const runScrubCheck = async (overrideText?: string) => {
    const text = overrideText ?? scrubText
    if (!text.trim()) return
    setRunningScrub(true)
    try {
      const res = await previewRemoteScrub(text)
      setScrubResult(res)
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setRunningScrub(false)
    }
  }

  const handleLoadSampleSecrets = () => {
    setScrubText(SAMPLE_SECRET_TEXT)
    void runScrubCheck(SAMPLE_SECRET_TEXT)
  }

  return (
    <div
      data-testid="remote-acp-security-lab"
      className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-canvas)] text-xs"
    >
      <button
        type="button"
        data-testid="remote-acp-lab-toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]/60 cursor-pointer"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 font-semibold text-[var(--ink)]">
            <ShieldAlert className="h-3.5 w-3.5 text-[var(--signal)]" />
            <span>{t('remoteLab.title')}</span>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-[var(--ink-3)]">
            {t('remoteLab.subtitle')}
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[var(--ink-2)]">
          <span>{open ? t('remoteLab.collapse') : t('remoteLab.expand')}</span>
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </span>
      </button>

      {open && (
        <div className="grid grid-cols-1 gap-3 border-t border-[var(--line)] p-3.5 lg:grid-cols-2">
          {/* Card 1: R0-R4 Risk Classifier */}
          <div
            data-testid="risk-classifier-lab"
            className="space-y-3 rounded-[11px] border border-[var(--line)] bg-[var(--bg-surface)] p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[var(--ink)]">{t('remoteLab.riskTitle')}</span>
              <Button
                size="xs"
                variant="danger"
                data-testid="lab-preset-agy-block"
                disabled={runningRisk}
                onClick={handlePresetAgyBlock}
              >
                <Lock className="h-3 w-3" />
                <span>{t('remoteLab.presetAgyBlock')}</span>
              </Button>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10.5px] font-medium text-[var(--ink-3)]">
                {t('remoteLab.engineLabel')}
              </div>
              <div className="flex flex-wrap gap-1">
                {LAB_ENGINES.map((eng) => {
                  const active = engineId === eng.id
                  return (
                    <button
                      key={eng.id}
                      type="button"
                      data-testid={`lab-engine-${eng.id}`}
                      aria-pressed={active}
                      onClick={() => setEngineId(eng.id)}
                      className={`rounded-full border px-2 py-0.5 font-mono text-[10.5px] transition-colors cursor-pointer ${
                        active
                          ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--accent-fg)] font-medium'
                          : 'border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ink-2)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {eng.label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <div>
                <div className="mb-1 text-[10.5px] font-medium text-[var(--ink-3)]">
                  {t('remoteLab.targetLabel')}
                </div>
                <SegmentedPill
                  size="xs"
                  value={targetMode}
                  onChange={setTargetMode}
                  ariaLabel={t('remoteLab.targetLabel')}
                  options={[
                    { value: 'remote', label: t('remoteLab.targetRemote'), testId: 'lab-target-remote' },
                    { value: 'local', label: t('remoteLab.targetLocal'), testId: 'lab-target-local' },
                  ]}
                />
              </div>

              <div className="min-w-0 flex-1">
                <label className="mb-1 block text-[10.5px] font-medium text-[var(--ink-3)]">
                  {t('remoteLab.toolLabel')}
                </label>
                <input
                  data-testid="lab-tool-input"
                  value={toolName}
                  onChange={(e) => setToolName(e.target.value)}
                  placeholder={t('remoteLab.toolPlaceholder')}
                  className="h-7 w-full rounded-[7px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2 font-mono text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
                />
              </div>

              <Button
                size="xs"
                variant="primary"
                data-testid="lab-run-risk"
                disabled={runningRisk}
                onClick={() => void runRiskCheck()}
              >
                {t('remoteLab.runRisk')}
              </Button>
            </div>

            {riskResult && (
              <div
                data-testid="lab-risk-result"
                className="space-y-1.5 rounded-[9px] border border-[var(--line)] bg-[var(--bg-canvas)] p-2.5"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={riskTierTone(riskResult.risk_tier)} className="font-mono font-semibold">
                    <span data-testid="lab-risk-tier">{riskResult.risk_tier}</span>
                  </Badge>
                  <Badge
                    tone={
                      riskResult.hard_blocked
                        ? 'danger'
                        : riskResult.auto_allow
                          ? 'ok'
                          : 'star'
                    }
                  >
                    <span data-testid="lab-risk-decision">
                      {riskResult.hard_blocked
                        ? t('remoteLab.decisionHardBlocked')
                        : riskResult.auto_allow
                          ? t('remoteLab.decisionAutoAllow')
                          : t('remoteLab.decisionApproval')}
                    </span>
                  </Badge>
                  {riskResult.reason_code && (
                    <Badge
                      tone={riskResult.hard_blocked ? 'danger' : 'neutral'}
                      className="font-mono text-[10px]"
                    >
                      <span data-testid="lab-risk-reason">{riskResult.reason_code}</span>
                    </Badge>
                  )}
                </div>
                {riskResult.reason_code === 'agy_reverse_proxy_prohibited' && (
                  <p className="text-[10.5px] leading-relaxed text-[var(--danger)]">
                    {t('remoteLab.agyBlockedReason')}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Card 2: Outbound RE2 Scrubber */}
          <div
            data-testid="scrub-preview-lab"
            className="space-y-3 rounded-[11px] border border-[var(--line)] bg-[var(--bg-surface)] p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[var(--ink)]">{t('remoteLab.scrubTitle')}</span>
              <Button
                size="xs"
                variant="secondary"
                data-testid="lab-scrub-sample"
                disabled={runningScrub}
                onClick={handleLoadSampleSecrets}
              >
                <Sparkles className="h-3 w-3" />
                <span>{t('remoteLab.scrubSampleBtn')}</span>
              </Button>
            </div>

            <textarea
              rows={3}
              data-testid="lab-scrub-input"
              value={scrubText}
              onChange={(e) => setScrubText(e.target.value)}
              placeholder={t('remoteLab.scrubPlaceholder')}
              className="w-full resize-none rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] p-2 font-mono text-[11px] leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
            />

            <div className="flex justify-end">
              <Button
                size="xs"
                variant="primary"
                data-testid="lab-run-scrub"
                disabled={runningScrub || !scrubText.trim()}
                onClick={() => void runScrubCheck()}
              >
                {t('remoteLab.runScrub')}
              </Button>
            </div>

            {scrubResult && (
              <div
                data-testid="lab-scrub-result"
                className="space-y-2 rounded-[9px] border border-[var(--line)] bg-[var(--bg-canvas)] p-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10.5px]">
                  <span className="font-medium text-[var(--ink)]">
                    {scrubResult.total_redactions > 0
                      ? t('remoteLab.scrubSummary', { count: scrubResult.total_redactions })
                      : t('remoteLab.scrubClean')}
                  </span>
                </div>

                {scrubResult.rules_hit.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {scrubResult.rules_hit.map((hit) => (
                      <Badge
                        key={`${hit.rule_kind}-${hit.action}`}
                        tone="signal"
                        className="font-mono text-[10px]"
                      >
                        <span data-testid={`lab-scrub-rule-${hit.rule_kind}`}>
                          {hit.rule_kind} ×{hit.count}
                        </span>
                      </Badge>
                    ))}
                  </div>
                )}

                <div className="space-y-1">
                  <div className="text-[10px] font-medium text-[var(--ink-3)]">
                    {t('remoteLab.scrubOutputLabel')}
                  </div>
                  <pre
                    data-testid="lab-scrub-output"
                    className="max-h-28 overflow-auto whitespace-pre-wrap break-all rounded-[7px] border border-[var(--line)] bg-[var(--bg-surface)] p-2 font-mono text-[10.5px] text-[var(--ink)]"
                  >
                    {scrubResult.scrubbed_text}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
