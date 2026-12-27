import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { importPack } from '../../api/endpoints/projects'
import type { ImportPackResponse } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { extractSharePack, fetchShareArchive, inspectShareTeaser, MAX_SHARE_ARCHIVE_BYTES, type ShareTeaser } from '../monetize/shareViewer'

export interface Received extends ShareTeaser {
  source: File
}

/** Opens what somebody sent: a share, locked or not, or a plain pack. Nothing is written before `take`. */
export function useOpenShare() {
  const { t } = useI18n()
  const qc = useQueryClient()
  const [received, setReceived] = useState<Received | null>(null)
  const [pack, setPack] = useState<File | null>(null)
  const [preview, setPreview] = useState<ImportPackResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const reset = () => { setReceived(null); setPack(null); setPreview(null); setError(null) }

  async function during(work: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError(null)
    try { await work() } catch (err) { setError(err) } finally { setBusy(false) }
  }

  const look = async (file: File) => {
    const found = await importPack(file, true)
    setPack(file)
    setPreview(found)
  }

  const download = async (url: string) => {
    try {
      return await fetchShareArchive(url)
    } catch (err) {
      // The other website did not let it be read. That is not the daemon being away.
      if (err instanceof TypeError) throw new Error('Share link could not be read', { cause: err })
      throw err
    }
  }

  const extract = async (file: File, code?: string) => {
    try {
      return await extractSharePack(file, code)
    } catch (err) {
      // What the browser says when a sealed part has been changed is of no use to anybody.
      if (err instanceof DOMException) throw new Error('Invalid sealed share archive', { cause: err })
      throw err
    }
  }

  const open = (from: File | string) => during(async () => {
    reset()
    const source = typeof from === 'string' ? await download(from) : from
    // A plain pack has no teaser. It goes to the daemon as it is.
    let teaser: ShareTeaser | null = null
    if (source.size <= MAX_SHARE_ARCHIVE_BYTES) teaser = await inspectShareTeaser(source).catch(() => null)
    if (!teaser) {
      await look(source)
      setReceived({ source })
      return
    }
    setReceived({ source, ...teaser })
    if (teaser.visibility !== 'sealed') await look(await extract(source))
  })

  const unlock = (code: string) => during(async () => {
    if (received) await look(await extract(received.source, code))
  })

  /** Writes it. A failure is said in the dialog, and passed on so that the dialog stays. */
  async function take() {
    if (!pack) return
    setError(null)
    let res: ImportPackResponse
    try {
      res = await importPack(pack, false)
    } catch (err) {
      setError(err)
      throw err
    }
    void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.insights })
    useUIStore.getState().pushToast({ tone: 'success', title: t('monetize.importedToast', { assets: res.imported ?? 0, projects: res.projects_imported ?? 0 }) })
  }

  return { received, preview, busy, error, open, unlock, take, reset }
}
