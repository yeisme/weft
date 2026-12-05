import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Languages } from 'lucide-react'
import { readFile } from '../../api/endpoints/solutions'
import type { LocaleMirrorDTO, SolutionKeyDTO } from '../../api/types.gen'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { queryKeys } from '../../state/queryClient'
import { extractOutline } from './PromptEditor/model'

interface MirrorPanelProps {
  solutionKey: SolutionKeyDTO
  canonicalText: string
  mirror: LocaleMirrorDTO
}

function stateTone(state: string): BadgeTone {
  switch (state) {
    case 'fresh':
      return 'emerald'
    case 'stale':
    case 'legacy_registered_zh':
      return 'amber'
    default:
      return 'neutral'
  }
}

interface SectionBlock {
  heading: string
  body: string
}

function splitByHeadings(text: string): SectionBlock[] {
  const outline = extractOutline(text)
  if (outline.length === 0) {
    return text.trim() ? [{ heading: '(Document)', body: text }] : []
  }
  const blocks: SectionBlock[] = []
  if (outline[0].from > 0) {
    const lead = text.slice(0, outline[0].from).trim()
    if (lead) blocks.push({ heading: '(Preamble)', body: lead })
  }
  for (let i = 0; i < outline.length; i += 1) {
    const start = outline[i].from
    const end = i + 1 < outline.length ? outline[i + 1].from : text.length
    blocks.push({
      heading: `${'#'.repeat(outline[i].level)} ${outline[i].title}`,
      body: text.slice(start, end).trim(),
    })
  }
  return blocks
}

export function MirrorPanel({ solutionKey, canonicalText, mirror }: MirrorPanelProps) {
  const mirrorRel = mirror.mirror_rel || 'docs/template-zh-CN.md'

  const mirrorQuery = useQuery({
    queryKey: queryKeys.file(solutionKey.repo, solutionKey.package, solutionKey.id, mirrorRel),
    queryFn: ({ signal }) =>
      readFile(solutionKey.repo, solutionKey.package, solutionKey.id, mirrorRel, signal),
    enabled: mirror.state !== 'missing' && Boolean(mirrorRel),
  })

  const pairedRows = useMemo(() => {
    const enBlocks = splitByHeadings(canonicalText)
    const zhBlocks = splitByHeadings(mirrorQuery.data?.content ?? '')
    const maxLen = Math.max(enBlocks.length, zhBlocks.length)
    return Array.from({ length: maxLen }, (_, idx) => ({
      index: idx,
      en: enBlocks[idx],
      zh: zhBlocks[idx],
    }))
  }, [canonicalText, mirrorQuery.data?.content])

  return (
    <div className="flex h-full min-h-0 flex-col border-t border-[var(--border-hairline)] bg-[var(--bg-panel)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3.5 py-2 text-xs">
        <div className="flex items-center gap-2">
          <Languages className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <span className="font-semibold text-[var(--text-primary)]">
            Locale Review Mirror (Read-Only)
          </span>
          <span className="font-mono text-[11px] text-[var(--text-muted)]">{mirrorRel}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge tone={stateTone(mirror.state)}>{mirror.state}</Badge>
          {mirror.basis && (
            <Badge tone="neutral" className="font-mono">
              basis: {mirror.basis}
            </Badge>
          )}
        </div>
      </div>

      {mirror.state === 'legacy_registered_zh' && (
        <div className="flex items-center gap-2 border-b border-[var(--amber-border)] bg-[var(--amber-bg)] px-3.5 py-2 text-[11px] text-[var(--amber)]">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>
            Legacy registered <code>zh-CN</code> template (read-only). Canonical prompts must be
            authored in <code>en</code>; migrate review copy to <code>docs/template-zh-CN.md</code>.
          </span>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {mirror.state === 'missing' ? (
          <div className="rounded border border-dashed border-[var(--border-hairline)] p-4 text-center text-xs text-[var(--text-muted)]">
            No Chinese review mirror found at <code className="font-mono">{mirrorRel}</code>.
          </div>
        ) : mirrorQuery.isLoading ? (
          <div className="py-6 text-center text-xs text-[var(--text-muted)]">
            Loading mirror document…
          </div>
        ) : mirrorQuery.isError ? (
          <div className="rounded border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger)]">
            Unable to read mirror file <code className="font-mono">{mirrorRel}</code>.
          </div>
        ) : (
          <div className="space-y-2">
            {pairedRows.map((row) => (
              <div
                key={row.index}
                className="grid grid-cols-2 gap-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 text-[11px]"
              >
                <div className="min-w-0">
                  <div className="mb-1 truncate font-mono text-[10px] text-[var(--text-muted)]">
                    EN · {row.en?.heading ?? '—'}
                  </div>
                  <pre className="whitespace-pre-wrap font-mono leading-relaxed text-[var(--text-secondary)]">
                    {row.en?.body ?? ''}
                  </pre>
                </div>
                <div className="min-w-0 border-l border-[var(--border-hairline)] pl-2.5">
                  <div className="mb-1 truncate font-mono text-[10px] text-[var(--text-muted)]">
                    zh-CN · {row.zh?.heading ?? '—'}
                  </div>
                  <pre className="whitespace-pre-wrap font-mono leading-relaxed text-[var(--text-secondary)]">
                    {row.zh?.body ?? ''}
                  </pre>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
