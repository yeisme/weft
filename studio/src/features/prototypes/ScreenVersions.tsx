import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { GitCompare, RotateCcw } from 'lucide-react'
import { getScreenRevisionDiff, type PrototypeRevisionDTO, type PrototypeScreenDTO } from '../../api/endpoints/prototypes'
import { DiffRows, type DiffRow } from '../../components/page/DiffRows'
import { AsyncState } from '../../components/ui/AsyncState'
import { useI18nStore } from '../../i18n'
import { ago } from '../../i18n/ago'
import { versionWords } from './versionWords'

/** Every version of a screen, the newest first. What each of them changed opens below it, and going back makes a new one. */
export function ScreenVersions({ prototypeId, screen, versions, readOnly, busy, onRestore }: {
  prototypeId: string
  screen: PrototypeScreenDTO
  versions: readonly PrototypeRevisionDTO[]
  readOnly: boolean
  busy: boolean
  onRestore: (version: PrototypeRevisionDTO) => void
}) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const [open, setOpen] = useState(0)
  if (!versions.length) return <div className="weft-bench-page"><p className="weft-part-none">{zh ? '还没有版本。改一次就有一版。' : 'No versions yet. Every change makes one.'}</p></div>
  return (
    <div className="weft-bench-page" data-testid="proto-versions">
      <ol>
        {versions.map((version, at) => {
          const before = versions[at + 1]
          const shown = open === version.revision_no
          return (
            <li key={version.id}>
              <div className="weft-line" data-tall="" data-current={shown || undefined} data-testid={`proto-rev-row-${version.revision_no}`}>
                <span className="weft-line-sign tabular-nums">{version.revision_no}</span>
                <span className="weft-line-words">
                  <b>{versionWords(version, zh)}{at === 0 && <em>{zh ? '现在这一版' : 'the one you see'}</em>}</b>
                  <small>{ago(version.created_at, zh)}</small>
                </span>
                <span className="weft-line-acts" data-on={shown || undefined}>
                  {before && (
                    <button type="button" className="weft-tool" data-testid={`proto-diff-rev-${version.revision_no}`} aria-label={zh ? `第 ${version.revision_no} 版改了什么` : `What version ${version.revision_no} changed`} aria-expanded={shown} onClick={() => setOpen(shown ? 0 : version.revision_no)}>
                      <GitCompare size={15} /><span>{zh ? '改了什么' : 'What changed'}</span>
                    </button>
                  )}
                  {at > 0 && !readOnly && (
                    <button type="button" className="weft-tool" data-testid={`proto-restore-rev-${version.revision_no}`} aria-label={zh ? `回到第 ${version.revision_no} 版` : `Go back to version ${version.revision_no}`} disabled={busy} onClick={() => onRestore(version)}>
                      <RotateCcw size={15} /><span>{zh ? '回到这一版' : 'Go back to it'}</span>
                    </button>
                  )}
                </span>
              </div>
              {shown && before && <Changes prototypeId={prototypeId} screenId={screen.id} from={before.revision_no} to={version.revision_no} />}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

const KINDS: Record<string, DiffRow['kind']> = { add: 'add', del: 'del' }

function Changes({ prototypeId, screenId, from, to }: { prototypeId: string; screenId: string; from: number; to: number }) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const query = useQuery({
    queryKey: ['prototype-diff', prototypeId, screenId, from, to],
    queryFn: ({ signal }) => getScreenRevisionDiff(prototypeId, screenId, from, to, signal),
    staleTime: Infinity, retry: false,
  })
  const diff = query.data
  return (
    <AsyncState isLoading={query.isPending} error={query.isError ? query.error : undefined} onRetry={() => void query.refetch()}>
      {diff && (
        <div className="weft-bench-changes" data-testid="proto-revision-diff-panel">
          <p><span data-tone="ok">+{diff.added_lines}</span><span data-tone="bad">−{diff.removed_lines}</span>{diff.truncated && <span>{zh ? '只显示了前面一部分' : 'Only the first part is shown'}</span>}</p>
          {diff.lines.length === 0 ? <p>{zh ? '内容一样' : 'The same'}</p> : (
            <DiffRows label={zh ? `第 ${to} 版改了什么` : `What version ${to} changed`} rows={diff.lines.map((line) => ({ kind: KINDS[line.kind] ?? 'same', no: line.new_line ?? line.old_line, text: line.text }))} />
          )}
        </div>
      )}
    </AsyncState>
  )
}
