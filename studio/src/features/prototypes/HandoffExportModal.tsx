import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Copy, FileCode2 } from 'lucide-react'
import { exportPrototypeHandoff } from '../../api/endpoints/prototypes'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { host } from '../../host'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'

export function HandoffExportModal({
  open,
  prototypeId,
  onClose,
}: {
  open: boolean
  prototypeId: string
  onClose: () => void
}) {
  const t = useProtoPlaybookT()
  const [activeFile, setActiveFile] = useState('')
  const [copied, setCopied] = useState(false)

  const { data, isLoading } = useQuery({
    queryKey: ['prototype-handoff', prototypeId],
    queryFn: () => exportPrototypeHandoff(prototypeId),
    enabled: open && Boolean(prototypeId),
  })

  const fileNames = Object.keys(data?.files ?? {}).sort()

  useEffect(() => {
    if (fileNames.length > 0 && (!activeFile || !data?.files[activeFile])) {
      setActiveFile(fileNames.includes('PROTOTYPE.md') ? 'PROTOTYPE.md' : fileNames[0])
    }
  }, [activeFile, data?.files, fileNames])

  const content = activeFile ? (data?.files?.[activeFile] ?? '') : ''

  const handleCopy = async () => {
    if (!content) return
    await host.copyText(content).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('proto.handoffTitle')}
      subtitle={data?.title}
      widthClass="max-w-3xl"
    >
      {isLoading ? (
        <div className="py-10 text-center text-xs text-[var(--ink-3)]">Building bundle…</div>
      ) : (
        <div data-testid="proto-handoff-modal" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {fileNames.map((name) => (
                <button
                  key={name}
                  type="button"
                  data-testid={`handoff-file-${name}`}
                  onClick={() => setActiveFile(name)}
                  className={`inline-flex items-center gap-1 rounded-[7px] border px-2 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                    activeFile === name
                      ? 'border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)] font-medium'
                      : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  <FileCode2 className="h-3 w-3" />
                  <span>{name}</span>
                </button>
              ))}
            </div>

            <Button size="xs" variant="primary" data-testid="handoff-copy-btn" onClick={handleCopy}>
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? t('proto.copied') : t('proto.copyFile')}</span>
            </Button>
          </div>

          <pre className="max-h-[52vh] overflow-auto rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-3 font-mono text-[11px] leading-relaxed text-[var(--ink)]">
            {content}
          </pre>
        </div>
      )}
    </Modal>
  )
}
