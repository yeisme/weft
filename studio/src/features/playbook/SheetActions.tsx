import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { FileInput } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { listProjects, updateProject } from '../../api/endpoints/projects'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { DocsIcon } from '../../components/icons/places'
import { Picker } from '../../components/ui/Picker'
import { host } from '../../host'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { useUIStore } from '../../state/ui'

export function sendToAgent(text: string) {
  useUIStore.getState().writeToAgent(text)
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
  const navigate = useNavigate()
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const { data } = useQuery({
    queryKey: ['playbook-documents'],
    queryFn: ({ signal }) => listProjects(undefined, signal),
    staleTime: 30_000,
  })
  const documents = [...(data?.items ?? [])].sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  if (!documents.length) return null
  const insert = async (id: string) => {
    const { pushToast } = useUIStore.getState()
    setBusy(true)
    try {
      const saved = await updateProject(id, { append_markdown: await text() })
      pushToast({ tone: 'success', title: `${t('added')} ${saved.title}`, action: { label: t('open'), run: () => navigate(`/build/${encodeURIComponent(id)}`) } })
      void qc.invalidateQueries({ predicate: (q) => /project/.test(String(q.queryKey[0])) })
    } catch {
      pushToast({ tone: 'error', title: t('documentError') })
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button ref={button} type="button" className="weft-tool" data-testid="pb-to-document" aria-label={t('toDocument')} aria-haspopup="dialog" aria-expanded={open} disabled={busy} onClick={() => setOpen(!open)}><FileInput size={16} strokeWidth={1.8} /><span>{t('toDocument')}</span></button>
      <Picker open={open} anchorRef={button} onClose={() => setOpen(false)} name="pb-documents" label={t('toDocument')} align="end" placeholder={t('findDocument')} options={documents.map((doc) => ({ id: doc.id, label: doc.title, icon: <DocsIcon size={16} /> }))} onPick={({ id }) => void insert(id)} />
    </>
  )
}

/** The pictures something was made from. Each leads to where it lies. */
export function References({ ids }: { ids: readonly string[] }) {
  const t = useDeskCopy()
  return (
    <div className="flex flex-wrap gap-3 py-2">
      {ids.map((id) => (
        <Link key={id} to={`/library?asset=${encodeURIComponent(id)}`} className="pb-reference">
          <img loading="lazy" src={resolveAssetMediaUrl(id, 'thumb256')} alt={`${t('sources')} ${id}`} />
        </Link>
      ))}
    </div>
  )
}
