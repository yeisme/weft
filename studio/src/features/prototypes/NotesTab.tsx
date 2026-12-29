import { ListChecks, MessageSquarePlus, Trash2 } from 'lucide-react'
import type { PrototypeAnnotationDTO } from '../../api/endpoints/prototypes'
import { Button } from '../../components/ui/Button'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'

/** What was written on the screen. Pressing a note shows what it is about. */
export function NotesTab({ notes, writing, busy, readOnly, onWrite, onPoint, onDelete, onApply }: {
  notes: readonly PrototypeAnnotationDTO[]
  /** Pressing in the picture writes a note just now. */
  writing: boolean
  busy: boolean
  readOnly: boolean
  onWrite: (on: boolean) => void
  onPoint: (selector: string) => void
  onDelete: (id: string) => void
  onApply: () => void
}) {
  const t = useProtoPlaybookT()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const waiting = notes.filter((note) => note.status !== 'resolved')
  const sorted = [...waiting, ...notes.filter((note) => note.status === 'resolved')]
  return (
    <>
      {!readOnly && (
        <button type="button" className="weft-more" data-testid="proto-write-note" aria-pressed={writing} onClick={() => onWrite(!writing)}>
          <MessageSquarePlus size={16} />{writing ? (zh ? '点画面里要改的地方。写完了点这里' : 'Press what should change. Press here when you are done') : zh ? '在画面上写一条' : 'Write one on the screen'}
        </button>
      )}
      {sorted.map((note) => (
        <div key={note.id} className="weft-line" data-tall="" data-testid={`proto-pin-card-${note.id}`}>
          <span className="weft-line-words">
            <button type="button" className="weft-line-reach !whitespace-normal" onClick={() => onPoint(note.selector)}>{note.body}</button>
            <small title={note.selector}>{note.element_label || note.selector}{note.status === 'resolved' && ` · ${zh ? '已改好' : 'done'}`}</small>
          </span>
          {!readOnly && <span className="weft-line-acts"><button type="button" className="weft-icon-btn" data-size="sm" aria-label={`${zh ? '删除批注' : 'Delete note'} · ${note.body}`} onClick={() => onDelete(note.id)}><Trash2 size={15} /></button></span>}
        </div>
      ))}
      {waiting.length > 0 && !readOnly && <div className="pt-3"><Button data-testid="proto-apply-notes" loading={busy} onClick={onApply}><ListChecks size={15} />{t('proto.applyQueuedPins', { count: waiting.length })}</Button></div>}
    </>
  )
}
