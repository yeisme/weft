import type { ReactNode } from 'react'
import { useI18n } from '../../i18n'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'

/** Asked before something that cannot be taken back. The safe answer has the focus. */
export function Question({ title, body, yes, icon, testId, onYes, onNo }: {
  title: string
  body: ReactNode
  yes: string
  icon?: ReactNode
  testId?: string
  onYes: () => void
  onNo: () => void
}) {
  const zh = useI18n().locale === 'zh-CN'
  return (
    <Modal open question onClose={onNo} title={title} widthClass="max-w-[300px]">
      <div className="flex flex-col items-center text-center" data-testid={testId}>
        {icon}
        <p className="text-[15px] leading-[22px] font-semibold text-balance text-[var(--ink)]" aria-hidden="true">{title}</p>
        <p className="mt-1 text-[13px] leading-5 text-pretty text-[var(--ink-2)]">{body}</p>
        <div className="mt-4 grid w-full grid-cols-2 gap-2">
          <Button variant="secondary" size="sm" autoFocus onClick={onNo}>{zh ? '取消' : 'Cancel'}</Button>
          <Button variant="danger" size="sm" data-testid={testId && `${testId}-yes`} onClick={onYes}>{yes}</Button>
        </div>
      </div>
    </Modal>
  )
}
