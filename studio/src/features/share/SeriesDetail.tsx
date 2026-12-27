import { useId, useState, type FormEvent } from 'react'
import { Check, Copy, Ellipsis, FileDown, Link2, QrCode, Ban } from 'lucide-react'
import { Part, SetRow } from '../../components/page/Part'
import { Question } from '../../components/page/Question'
import { Button } from '../../components/ui/Button'
import { ContextMenu, useContextMenu, type ContextMenuItem } from '../../components/ui/ContextMenu'
import { Input } from '../../components/ui/Input'
import { useI18n } from '../../i18n'
import { buildShareRecipientLink } from '../monetize/shareLink'
import { fileSize } from '../vault/FileCover'
import { downloadShareCodes, recipientName, shortDay, type ShareRecipientCode } from './shareWords'
import { useSeriesCodes } from './useSeriesCodes'
import { useShareSession } from './useShareSession'

/** What one share is made of by now: its versions, and who can open it. */
export function SeriesDetail({ seriesId, visibility, readOnly }: { seriesId: string; visibility: string; readOnly: boolean }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const id = useId()
  const plain = useShareSession((s) => s.codes)
  const site = useShareSession((s) => s.sites[seriesId] ?? '')
  const setSite = useShareSession((s) => s.setSite)
  const share = useSeriesCodes(seriesId)
  const menu = useContextMenu<ShareRecipientCode>()
  const [label, setLabel] = useState('')
  const [revoking, setRevoking] = useState<ShareRecipientCode | null>(null)
  const versions = share.versions.data?.items ?? []
  const codes: ShareRecipientCode[] = share.codes.data?.items ?? []
  const nameOf = (code: ShareRecipientCode) => recipientName(code.label, zh) || t('monetize.shareDefaultRecipient')
  const badSite = site.trim() !== '' && !buildShareRecipientLink(site, 'x')

  const add = async (e: FormEvent) => {
    e.preventDefault()
    if (await share.add(label)) setLabel('')
  }
  const chosen = menu.menu.data
  const items: ContextMenuItem[] = []
  if (chosen) {
    const link = buildShareRecipientLink(site, plain[chosen.id] ?? '')
    if (link) items.push({ id: 'qr', label: t('monetize.shareQr'), icon: <QrCode size={16} />, onSelect: () => void share.toggleQr(chosen.id, link) })
    if (link && plain[chosen.id]) items.push({ id: 'code', label: zh ? '复制访问码' : 'Copy code', icon: <Copy size={16} />, onSelect: () => void share.copy(chosen.id, plain[chosen.id]) })
    if (!readOnly) items.push({ id: 'revoke', label: `${t('monetize.shareRevoke')}…`, icon: <Ban size={16} />, danger: true, onSelect: () => setRevoking(chosen) })
  }

  const trouble = (error: boolean, retry: () => void) => error && (
    <p className="weft-part-none" role="alert">{zh ? '没读出来。' : 'Could not be read.'} <button type="button" className="weft-tool" onClick={retry}>{t('monetize.retry')}</button></p>
  )

  return (
    <>
      <Part name={zh ? '版本' : 'Versions'} count={share.versions.data ? versions.length : undefined}>
        {trouble(share.versions.isError, () => void share.versions.refetch())}
        {share.versions.isPending && <p className="weft-part-none" aria-busy="true">{t('common.loading')}</p>}
        {share.versions.data && versions.length === 0 && <p className="weft-part-none">{zh ? '还没有导出过版本。' : 'No version has been exported yet.'}</p>}
        {versions.map((version) => (
          <div key={version.version} className="weft-line">
            <span className="weft-line-name">v{version.version}</span>
            <div className="weft-line-facts">
              {shortDay(version.exported_at, zh) && <span>{shortDay(version.exported_at, zh)}</span>}
              {version.asset_count !== undefined && <span>{zh ? `${version.asset_count} 件素材` : `${version.asset_count} ${version.asset_count === 1 ? 'asset' : 'assets'}`}</span>}
              {version.bytes !== undefined && <span>{fileSize(version.bytes)}</span>}
            </div>
          </div>
        ))}
      </Part>

      <Part name={t('monetize.shareRecipients')} count={share.codes.data && codes.length > 0 ? codes.length : undefined}
        note={visibility === 'sealed' ? (zh ? '每人一个码，关掉 Weft 以后就看不到了。新加和吊销的，都从下一版起算。' : 'One code each, readable until Weft is closed. Adding or revoking counts from the next version.') : undefined}>
        {visibility !== 'sealed' && codes.length === 0 ? (
          <p className="weft-part-none">{zh ? '这一份不用访问码，拿到文件或链接就能看。' : 'This one needs no code: the file or the link is enough.'}</p>
        ) : (
          <>
            <SetRow name={t('monetize.shareSiteUrl')} htmlFor={`${id}-site`} tall help={zh ? '导出的文件夹放在哪个网址，就填哪个。填了才有链接和二维码。' : 'Where the exported folder is published. Links and QR codes need it.'}>
              <Input id={`${id}-site`} value={site} invalid={badSite} onChange={(e) => setSite(seriesId, e.target.value)} placeholder={t('monetize.shareSiteUrlPlaceholder')} />
            </SetRow>
            {badSite && <p className="text-[12px] leading-[18px] text-[var(--danger)]">{zh ? '要用 https 开头的网址。' : 'The address has to begin with https.'}</p>}
            {!readOnly && (
              <form className="weft-add-recipient" onSubmit={(e) => void add(e)}>
                <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t('monetize.shareRecipientLabelPlaceholder')} aria-label={t('monetize.shareRecipientLabel')} />
                <Button type="submit" loading={share.adding} disabled={Boolean(share.revoking)}>{t('monetize.shareAddRecipient')}</Button>
              </form>
            )}
          </>
        )}
        {trouble(share.codes.isError, () => void share.codes.refetch())}
        {share.codes.isPending && <p className="weft-part-none" aria-busy="true">{t('common.loading')}</p>}
        {codes.map((code) => {
          const link = buildShareRecipientLink(site, plain[code.id] ?? '')
          const text = link || plain[code.id] || ''
          return (
            <div key={code.id}>
              <div className="weft-line" data-tall="" data-testid={`recipient-${code.id}`} data-off={code.revoked_at ? '' : undefined}
                onContextMenu={(e) => { if (!code.revoked_at) menu.openMenu(e, code) }}>
                <div className="weft-line-words">
                  <b>{nameOf(code)}{code.revoked_at && <em>{t('monetize.shareRevoked')}</em>}</b>
                  <small>{shortDay(code.created_at, zh)}</small>
                  {!code.revoked_at && plain[code.id] && <small data-wrap="" className="font-mono">{plain[code.id]}</small>}
                </div>
                {!code.revoked_at && (
                  <div className="weft-line-acts" data-on={share.copied === code.id || undefined}>
                    {text && (
                      <button type="button" className="weft-tool" onClick={() => void share.copy(code.id, text)}>
                        {share.copied === code.id ? <Check size={14} /> : link ? <Link2 size={14} /> : <Copy size={14} />}
                        <span>{share.copied === code.id ? t('common.copied') : link ? (zh ? '复制链接' : 'Copy link') : (zh ? '复制访问码' : 'Copy code')}</span>
                      </button>
                    )}
                    {(!readOnly || link) && (
                      <button type="button" className="weft-icon-btn" aria-haspopup="menu" aria-label={`${zh ? '更多' : 'More'} · ${nameOf(code)}`}
                        onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); menu.openAt(box.right - 208, box.bottom + 4, code) }}><Ellipsis size={16} /></button>
                    )}
                  </div>
                )}
              </div>
              {share.qr?.id === code.id && <img src={share.qr.dataUrl} alt={t('monetize.shareQrAlt')} className="weft-recipient-qr" />}
            </div>
          )
        })}
        {codes.length > 0 && <button type="button" className="weft-more" onClick={() => downloadShareCodes(codes)}><FileDown size={15} />{t('monetize.shareDownloadCsv')}</button>}
      </Part>

      <ContextMenu open={menu.menu.open && items.length > 0} x={menu.menu.x} y={menu.menu.y} items={items} onClose={menu.closeMenu} ariaLabel={chosen && nameOf(chosen)} testId="recipient-menu" />
      {revoking && (
        <Question testId="recipient-revoke" title={zh ? `吊销「${nameOf(revoking)}」的访问码？` : `Revoke the code of “${nameOf(revoking)}”?`} yes={t('monetize.shareRevoke')} onNo={() => setRevoking(null)}
          body={zh ? '以后导出的版本，对方就打不开了。已经发出去的版本还能打开。' : 'They cannot open versions exported from now on. Versions already sent still open.'}
          onYes={() => { const { id: codeId } = revoking; setRevoking(null); void share.revoke(codeId) }} />
      )}
    </>
  )
}
