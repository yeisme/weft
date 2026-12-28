import { Button } from '../components/ui/Button'
import { useI18n } from '../i18n'

/** Stands where the Agent's box would be. The page behind it goes on working. */
export function AgentLost({ onAgain }: { onAgain: () => void }) {
  const zh = useI18n().locale === 'zh-CN'
  return (
    <div
      role="alert"
      data-testid="agent-lost"
      className="at-float fixed bottom-4 border border-[var(--line-strong)] bg-[var(--bg-elevated)] left-1/2 z-[var(--z-agent-layer)] flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-3 rounded-full py-2 pl-5 pr-2 text-[13px] text-[var(--ink)] max-md:bottom-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom)+12px)]"
    >
      <span>{zh ? 'Agent 这里出错了，页面不受影响。' : 'The Agent ran into an error. The page is not affected.'}</span>
      <Button size="sm" variant="secondary" onClick={onAgain}>
        {zh ? '重新打开' : 'Open it again'}
      </Button>
    </div>
  )
}
