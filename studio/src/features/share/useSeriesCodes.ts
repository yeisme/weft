import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import QRCode from 'qrcode'
import { formatActionError } from '../../api/errorMessage'
import { createShareCode, listShareCodes, listShareVersions, revokeShareCode } from '../../api/endpoints/shareExports'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { shareKeys } from './shareWords'
import { useShareSession } from './useShareSession'

type Codes = Awaited<ReturnType<typeof listShareCodes>>

/** The versions of one series and the people who have a code for it. */
export function useSeriesCodes(seriesId: string) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const remember = useShareSession((s) => s.remember)
  const versions = useQuery({ queryKey: shareKeys.versions(seriesId), queryFn: () => listShareVersions(seriesId) })
  const codes = useQuery({ queryKey: shareKeys.codes(seriesId), queryFn: () => listShareCodes(seriesId) })
  const [adding, setAdding] = useState(false)
  const [revoking, setRevoking] = useState('')
  const [copied, setCopied] = useState('')
  const [qr, setQr] = useState<{ id: string; dataUrl: string } | null>(null)
  const fail = (err: unknown) => useUIStore.getState().pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })

  async function add(label: string) {
    if (adding) return false
    setAdding(true)
    try {
      const created = await createShareCode(seriesId, label.trim() || undefined)
      if (!created.id || !created.code) throw new Error('Recipient code creation returned incomplete metadata')
      remember(created.id, created.code)
      const item = { id: created.id, label: created.label || label.trim() || t('monetize.shareDefaultRecipient'), created_at: new Date().toISOString() }
      qc.setQueryData<Codes>(shareKeys.codes(seriesId), (was) => ({ items: [...(was?.items ?? []).filter((code) => code.id !== item.id), item] }))
      return true
    } catch (err) {
      fail(err)
      return false
    } finally {
      setAdding(false)
    }
  }

  async function revoke(codeId: string) {
    if (revoking) return
    setRevoking(codeId)
    try {
      await revokeShareCode(seriesId, codeId)
      qc.setQueryData<Codes>(shareKeys.codes(seriesId), await listShareCodes(seriesId))
      setQr((now) => (now?.id === codeId ? null : now))
    } catch (err) {
      fail(err)
    } finally {
      setRevoking('')
    }
  }

  async function copy(key: string, text: string) {
    try {
      await host.copyText(text)
      setCopied(key)
      window.setTimeout(() => setCopied((now) => (now === key ? '' : now)), 1200)
    } catch (err) {
      fail(err)
    }
  }

  async function toggleQr(codeId: string, link: string) {
    if (qr?.id === codeId) return setQr(null)
    try {
      setQr({ id: codeId, dataUrl: await QRCode.toDataURL(link, { width: 168, margin: 1 }) })
    } catch (err) {
      fail(err)
    }
  }

  return { versions, codes, adding, add, revoking, revoke, copied, copy, qr, toggleQr }
}
