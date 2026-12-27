import { useState } from 'react'
import { ChevronRight, ShieldAlert } from 'lucide-react'
import {
  classifyRemoteRisk,
  previewRemoteScrub,
  type ClassifyRemoteRiskResponse,
  type ScrubPreviewResponse,
} from '../../api/endpoints/remoteAcp'
import { Choice } from '../../components/page/PageBar'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Field, Input, Textarea } from '../../components/ui/Input'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { SAMPLE_SECRET_TEXT } from './remoteLabSample'
import { REASONS, RULES } from './remoteLabWords'
import { riskName } from './remoteWords'
import './agentPages.css'

const ENGINES = [
  ['claude-acp', 'Claude Code'], ['codex-acp', 'Codex'], ['agy-acp', 'Antigravity (AGY)'], ['pi-acp', 'Pi / OMP'], ['opencode-acp', 'OpenCode'], ['mcp-native', 'MCP'],
] as const

/** Shows how the daemon's rules rate one action, and what is blanked before words leave this computer. */
export function RemoteAcpSecurityLab({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const w = (words: readonly [string, string]) => words[zh ? 0 : 1]
  const pushToast = useUIStore((s) => s.pushToast)
  const [open, setOpen] = useState(defaultOpen)
  const [engineId, setEngineId] = useState<string>('claude-acp')
  const [targetMode, setTargetMode] = useState<'remote' | 'local'>('remote')
  const [toolName, setToolName] = useState('fs/read_text_file')
  const [runningRisk, setRunningRisk] = useState(false)
  const [risk, setRisk] = useState<ClassifyRemoteRiskResponse | null>(null)
  const [scrubText, setScrubText] = useState('')
  const [runningScrub, setRunningScrub] = useState(false)
  const [scrub, setScrub] = useState<ScrubPreviewResponse | null>(null)
  const failed = () => pushToast({ tone: 'error', title: t('common.actionFailed') })

  const runRisk = async (preset?: { engineId: string; remote: boolean; toolName: string; reverseProxyAgy: boolean }) => {
    setRunningRisk(true)
    try {
      setRisk(await classifyRemoteRisk({
        engine_id: preset?.engineId ?? engineId,
        remote: preset ? preset.remote : targetMode === 'remote',
        tool_name: (preset?.toolName ?? toolName).trim() || 'fs/read_text_file',
        reverse_proxy_agy: preset?.reverseProxyAgy,
      }))
    } catch {
      failed()
    } finally {
      setRunningRisk(false)
    }
  }
  const tryAgy = () => {
    setEngineId('agy-acp')
    setTargetMode('remote')
    setToolName('shell')
    void runRisk({ engineId: 'agy-acp', remote: true, toolName: 'shell', reverseProxyAgy: true })
  }
  const runScrub = async (text = scrubText) => {
    if (!text.trim()) return
    setRunningScrub(true)
    try {
      setScrub(await previewRemoteScrub(text))
    } catch {
      failed()
    } finally {
      setRunningScrub(false)
    }
  }
  const sample = () => {
    setScrubText(SAMPLE_SECRET_TEXT)
    void runScrub(SAMPLE_SECRET_TEXT)
  }
  const which = zh ? '引擎' : 'Engine'
  const where = zh ? '在哪里跑' : 'Runs on'

  return (
    <div data-testid="remote-acp-security-lab">
      <button type="button" className="weft-more" data-testid="remote-acp-lab-toggle" aria-expanded={open} onClick={() => setOpen((now) => !now)}>
        <ShieldAlert size={15} /><span>{zh ? '试一试风险分级和密钥涂抹' : 'Try the risk rules and redaction'}</span><ChevronRight size={13} strokeWidth={2.2} aria-hidden="true" />
      </button>

      {open && (
        <div className="grid gap-2 pb-2">
          <div data-testid="risk-classifier-lab" className="grid gap-3">
            <div className="weft-minor-head">
              <h3>{zh ? '一个操作有多危险' : 'How risky one action is'}</h3>
              <button type="button" className="weft-tool" data-testid="lab-preset-agy-block" disabled={runningRisk} onClick={tryAgy}>{zh ? '看个被拦下的例子' : 'Show a blocked one'}</button>
            </div>
            <div className="grid grid-cols-2 gap-3 @max-[520px]:grid-cols-1">
              <Field as="div" label={which}>
                <CustomSelect value={engineId} onChange={setEngineId} ariaLabel={which} dataTestId="lab-engine-select" className="w-full"
                  options={ENGINES.map(([value, label]) => ({ value, label }))} />
              </Field>
              <Field as="div" label={where}>
                <Choice wide label={where} value={targetMode} onChange={setTargetMode} options={[
                  { value: 'remote', label: t('remoteLab.targetRemote'), testId: 'lab-target-remote' },
                  { value: 'local', label: t('remoteLab.targetLocal'), testId: 'lab-target-local' },
                ]} />
              </Field>
            </div>
            <div className="flex items-end gap-2">
              <Field label={zh ? '工具名称' : 'Tool'} className="flex-1"><Input mono data-testid="lab-tool-input" value={toolName} onChange={(e) => setToolName(e.target.value)} placeholder={t('remoteLab.toolPlaceholder')} /></Field>
              <Button data-testid="lab-run-risk" disabled={runningRisk} onClick={() => void runRisk()}>{zh ? '评估风险' : 'Check it'}</Button>
            </div>
            {risk && (
              <div data-testid="lab-risk-result" role="status" className="text-[13px] leading-5 text-[var(--ink)]">
                <p className="font-medium">
                  <span data-testid="lab-risk-tier" className="font-mono">{risk.risk_tier}</span>
                  {risk.risk_tier !== 'R4' && ` ${riskName(risk.risk_tier, zh)}`}
                  {' · '}
                  <span data-testid="lab-risk-decision" className={risk.hard_blocked ? 'text-[var(--danger)]' : undefined}>
                    {zh ? '按规则' : 'By the rules: '}{risk.hard_blocked ? (zh ? '一律拦下' : 'blocked') : risk.auto_allow ? (zh ? '直接放行' : 'allowed') : zh ? '要你确认' : 'asks you first'}
                  </span>
                </p>
                {risk.reason_code && (
                  <p data-testid="lab-risk-reason" title={risk.reason_code} className="text-[12px] leading-[18px] text-[var(--ink-3)]">
                    {REASONS[risk.reason_code] ? w(REASONS[risk.reason_code]) : risk.reason_code}
                  </p>
                )}
              </div>
            )}
          </div>

          <div data-testid="scrub-preview-lab" className="grid gap-3">
            <div className="weft-minor-head">
              <h3>{zh ? '发出去之前会涂掉什么' : 'What is blanked before it leaves'}</h3>
              <button type="button" className="weft-tool" data-testid="lab-scrub-sample" disabled={runningScrub} onClick={sample}>{zh ? '填个样例' : 'Use a sample'}</button>
            </div>
            <Textarea mono rows={4} data-testid="lab-scrub-input" aria-label={zh ? '要检查的文字' : 'Text to check'} value={scrubText} onChange={(e) => setScrubText(e.target.value)} placeholder={zh ? '贴一段带密钥或令牌的文字' : 'Paste text with keys or tokens in it'} />
            <div className="flex justify-end"><Button data-testid="lab-run-scrub" disabled={runningScrub || !scrubText.trim()} onClick={() => void runScrub()}>{zh ? '看看结果' : 'See the result'}</Button></div>
            {scrub && (
              <div data-testid="lab-scrub-result" role="status" className="grid gap-2">
                <p className="text-[13px] leading-5 text-[var(--ink)]">
                  {scrub.total_redactions > 0 ? (zh ? `涂掉了 ${scrub.total_redactions} 处。` : `Blanked ${scrub.total_redactions}.`) : zh ? '没有发现密钥。' : 'No keys found.'}
                  {scrub.rules_hit.map((hit) => (
                    <span key={`${hit.rule_kind}-${hit.action}`} data-testid={`lab-scrub-rule-${hit.rule_kind}`} title={hit.rule_kind} className="ml-3 text-[12px] text-[var(--ink-3)]">
                      {RULES[hit.rule_kind] ? w(RULES[hit.rule_kind]) : hit.rule_kind} ×{hit.count}
                    </span>
                  ))}
                </p>
                <pre data-testid="lab-scrub-output" className="weft-shell-text max-h-40 overflow-auto">{scrub.scrubbed_text}</pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
