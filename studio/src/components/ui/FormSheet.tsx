import { useState, type FormEvent, type ReactNode } from 'react'
import { useI18n } from '../../i18n'
import { Question } from '../page/Question'
import { Button } from './Button'
import { Modal } from './Modal'

export interface FormSheetProps {
  title: string
  onClose: () => void
  /** Closes the sheet unless it answers `false` or throws. Then the words stay for another try. */
  onSubmit: () => Promise<boolean | void>
  yes: string
  /** Whether there is enough to go on. */
  ready?: boolean
  readOnly?: boolean
  /** Does away with what the sheet is about, after a question. */
  remove?: { ask: string; body: string; onYes: () => Promise<boolean | void> }
  widthClass?: string
  /** `<testId>-form`, `<testId>-save-btn`, `<testId>-delete-btn`. */
  testId: string
  children: ReactNode
}

/** A dialog that asks for a few things: the fields, the two ways out, and in the corner the way to do away with it. */
export function FormSheet({ title, onClose, onSubmit, yes, ready = true, readOnly = false, remove, widthClass = 'max-w-md', testId, children }: FormSheetProps) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const go = async (act: () => Promise<boolean | void>) => {
    if (busy) return
    setBusy(true)
    try {
      if ((await act()) !== false) return onClose()
    } catch { /* Whoever acts says what went wrong. */ }
    setBusy(false)
  }
  return (
    <Modal open onClose={onClose} title={title} widthClass={widthClass}>
      <form data-testid={`${testId}-form`} onSubmit={(e: FormEvent) => { e.preventDefault(); if (ready && !readOnly) void go(onSubmit) }} className="grid grid-cols-[minmax(0,1fr)] gap-4">
        {children}
        <div className="flex items-center gap-2 pt-1">
          {remove && !readOnly && <Button variant="ghost" className="-ml-2 !text-[var(--danger)]" data-testid={`${testId}-delete-btn`} disabled={busy} onClick={() => setAsking(true)}>{t('common.delete')}</Button>}
          <Button className="ml-auto" onClick={onClose}>{t(readOnly ? 'common.close' : 'common.cancel')}</Button>
          {!readOnly && <Button type="submit" variant="primary" data-testid={`${testId}-save-btn`} loading={busy} disabled={!ready}>{yes}</Button>}
        </div>
      </form>
      {remove && asking && <Question testId={`${testId}-delete`} title={remove.ask} body={remove.body} yes={t('common.delete')} onNo={() => setAsking(false)} onYes={() => { setAsking(false); void go(remove.onYes) }} />}
    </Modal>
  )
}
