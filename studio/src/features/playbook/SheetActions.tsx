import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { listProjects, updateProject } from '../../api/endpoints/projects'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useUIStore } from '../../state/ui'
import { host } from '../../host'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'

export function sendToAgent(text: string) {
  const ui = useUIStore.getState()
  ui.setFloatingComposerOpen(true)
  ui.setAgentContextPrompt(text)
  useUIStore.setState((s) => ({ agentFocusNonce: s.agentFocusNonce + 1 }))
}

export function useCopyText() {
  const t = useDeskCopy()
  return async (text: string) => {
    const { pushToast } = useUIStore.getState()
    try {
      await host.copyText(text)
      pushToast({ tone: 'success', title: t('copied') })
    } catch {
      pushToast({ tone: 'error', title: t('copyError') })
    }
  }
}

/**
 * Adds text to the end of a document. The server appends it to what is there at that moment, so nothing that was typed
 * elsewhere is lost, and the document's history keeps the version before.
 */
export function IntoDocument({ text }: { text: () => Promise<string> }) {
  const t = useDeskCopy()
  const qc = useQueryClient()
  const [done, setDone] = useState<{ id: string; title: string }>()
  const [busy, setBusy] = useState(false)
  const { data } = useQuery({
    queryKey: ['playbook-documents'],
    queryFn: ({ signal }) => listProjects(undefined, signal),
    staleTime: 30_000,
  })
  const documents = [...(data?.items ?? [])].sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  if (!documents.length) return null
  const insert = async (id: string) => {
    setBusy(true)
    try {
      const saved = await updateProject(id, { append_markdown: await text() })
      setDone({ id, title: saved.title })
      void qc.invalidateQueries({ predicate: (q) => /project/.test(String(q.queryKey[0])) })
    } catch {
      useUIStore.getState().pushToast({ tone: 'error', title: t('documentError') })
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <CustomSelect
        className="max-w-48 [&_button]:max-md:min-h-11"
        value=""
        placeholder={t('toDocument')}
        ariaLabel={t('toDocument')}
        dataTestId="pb-to-document"
        disabled={busy}
        searchable={documents.length > 7}
        options={documents.map((d) => ({ value: d.id, label: d.title }))}
        onChange={(id) => void insert(id)}
      />
      {done && (
        <p role="status" className="w-full text-xs text-[var(--ink-2)]">
          {t('added')} <span className="font-medium text-[var(--ink)]">{done.title}</span>{' '}
          <Link className="underline underline-offset-2" to={'/build/' + encodeURIComponent(done.id)}>
            {t('open')}
          </Link>
        </p>
      )}
    </>
  )
}

export function References({ ids }: { ids: string[] }) {
  const t = useDeskCopy()
  return (
    <div className="flex flex-wrap gap-2">
      {ids.map((id) => (
        <Link key={id} to={'/library?asset=' + encodeURIComponent(id)}>
          <img
            loading="lazy"
            className="h-28 w-36 rounded-[var(--radius-control)] object-contain"
            src={resolveAssetMediaUrl(id, 'thumb256')}
            alt={t('sources') + ' ' + id}
          />
        </Link>
      ))}
    </div>
  )
}
