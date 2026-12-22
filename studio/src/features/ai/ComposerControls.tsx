import type { ReactNode } from 'react'
import { ArrowUp, Loader2 } from 'lucide-react'
import { MagneticFace } from '../../components/ui/MagneticFace'
import { useI18n } from '../../i18n'

/** The composer card: one solid surface and one hairline. Its line colour, height and focus live in composer.css. */
export const COMPOSER_CARD_CLASS = 'weft-composer-card relative rounded-2xl border bg-[var(--bg-surface)] px-3 py-2'

/** Shared look of the small controls in row two of either composer (28px keycaps; see composer.css). */
export const COMPOSER_TRIGGER_CLASS =
  'flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-control-sm)] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-40'

/** Shared look of a small card lying on the row above either composer: context, `/skill` or an `@` entity. */
export const COMPOSER_CHIP_CLASS =
  'weft-context-chip pointer-events-auto inline-flex shrink-0 items-center gap-1 text-[11px] font-medium'

/** The one send button: a 28px disc of ink in the floating bar and in the drawer alike. */
export function ComposerSendButton({
  disabled,
  submitting,
  type = 'button',
  testId,
  onClick,
}: {
  disabled: boolean
  submitting: boolean
  type?: 'button' | 'submit'
  testId?: string
  onClick?: () => void
}): ReactNode {
  const { t } = useI18n()
  return (
    <button
      type={type}
      data-testid={testId}
      disabled={disabled}
      aria-label={t('agentBar.send')}
      onClick={onClick}
      className="weft-composer-send at-press weft-magnetic flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full disabled:pointer-events-none"
    >
      <MagneticFace className="h-full">
        {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUp className="h-3.5 w-3.5" />}
      </MagneticFace>
    </button>
  )
}
