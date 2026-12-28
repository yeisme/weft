import { useRef, useState, type FormEvent } from 'react'
import { AlertCircle, Lock, Upload } from 'lucide-react'
import { formatActionError } from '../../api/errorMessage'
import { Say } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { ImportPreview } from '../monetize/MonetizeModals'
import { visibilityName } from './shareWords'
import { useOpenShare } from './useOpenShare'

/** What the reader of shares says, in the words of the page. */
function readerWords(message: string, zh: boolean): string {
  if (!zh) return message
  if (message === 'Invalid or revoked share code') return '访问码不对，或者已经被吊销。'
  if (message === 'Invalid share code') return '访问码的格式不对。'
  if (message.startsWith('Share URL')) return '链接要用 https 开头，并且不带账号密码。'
  if (message === 'Share archive is too large') return '文件太大了，最多 128 MB。'
  if (message === 'Share link could not be read') return '这个网站不让直接读。先把文件下载下来，再选它。'
  if (message.startsWith('Share download failed')) return `链接打不开${message.slice('Share download failed'.length)}。`
  if (message === 'Invalid share metadata' || message === 'Invalid sealed share archive' || message === 'Invalid share key metadata') return '这个文件不是完整的 Weft 分享。'
  return message
}

/** Opens what somebody sent, a file or a link. A code is asked for only when it is locked, and nothing is written before the import. */
export function OpenShareDialog({ readOnly, onClose }: { readOnly: boolean; onClose: () => void }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const share = useOpenShare()
  const picker = useRef<HTMLInputElement>(null)
  const [url, setUrl] = useState('')
  const [code, setCode] = useState('')
  const got = share.received
  const locked = got?.visibility === 'sealed' && !share.preview

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (url.trim()) void share.open(url)
  }
  const unlock = (e: FormEvent) => {
    e.preventDefault()
    if (code.trim()) void share.unlock(code)
  }
  const said = share.error ? formatActionError(share.error, t('monetize.shareOpenFailed')) : null

  return (
    <Modal open onClose={onClose} title={zh ? '打开别人给的' : 'Open a share'} widthClass="max-w-md">
      <div className="grid gap-4" data-testid="open-share-dialog">
        {!got && (
          <>
            <p className="text-[13px] leading-5 text-pretty text-[var(--ink-2)]">{zh ? '别人发来的分享，或者一个 .weftpack 作品包。先看里面有什么，再决定导不导入。' : 'A share somebody sent, or a .weftpack. You see what is in it before anything is added.'}</p>
            <Button className="justify-self-start" loading={share.busy} onClick={() => picker.current?.click()}>{!share.busy && <Upload size={14} />}{zh ? '选一个文件' : 'Choose a file'}</Button>
            <form onSubmit={submit} className="flex items-center gap-2">
              <Input value={url} onChange={(e) => setUrl(e.target.value)} disabled={share.busy} placeholder={zh ? '或者贴一个链接' : 'Or paste a link'} aria-label={t('monetize.shareUrl')} />
              <Button type="submit" disabled={!url.trim() || share.busy}>{zh ? '打开' : 'Open'}</Button>
            </form>
          </>
        )}
        {got && (
          <div data-testid="open-share-teaser">
            <p className="text-[17px] leading-[25px] font-semibold text-[var(--ink)]">{got.title || got.source.name}</p>
            {got.summary && <p className="mt-1 line-clamp-3 text-[14px] leading-[22px] text-[var(--ink-2)]">{got.summary}</p>}
            {got.visibility && <p className="mt-1 text-[12px] text-[var(--ink-3)]">{visibilityName(t, got.visibility)}</p>}
          </div>
        )}
        {locked && (
          <form onSubmit={unlock} className="grid gap-2">
            <Say icon={<Lock size={15} />}>{zh ? '这一份上了锁，用给你的访问码打开。' : 'This one is locked. Open it with the code you were given.'}</Say>
            <div className="flex items-center gap-2">
              <Input mono autoFocus value={code} onChange={(e) => setCode(e.target.value)} disabled={share.busy} placeholder={t('monetize.shareCodePlaceholder')} aria-label={t('monetize.shareCodePlaceholder')} />
              <Button type="submit" loading={share.busy} disabled={!code.trim()}>{zh ? '打开' : 'Unlock'}</Button>
            </div>
          </form>
        )}
        {share.busy && <Say role="status">{zh ? '正在读…' : 'Reading…'}</Say>}
        {said && (
          <Say tone="bad" role="alert" testId="open-share-error" icon={<AlertCircle size={15} />}>
            {said.title} {said.description && readerWords(said.description, zh)}
          </Say>
        )}
        {share.preview && (
          <ImportPreview preview={share.preview} blocked={readOnly ? (zh ? '现在是只读模式，只能看，不能导入。' : 'Read-only mode: you can look, but not import.') : undefined}
            onCancel={onClose} onConfirm={async () => { await share.take(); onClose() }} />
        )}
        {got && !share.preview && <button type="button" className="weft-tool -ml-3 justify-self-start" onClick={share.reset}>{zh ? '换一个' : 'Choose another'}</button>}
        {/* Last, so that the dialog does not try to give the keyboard to something that cannot be seen. */}
        <input ref={picker} type="file" accept=".weftpack,.zip" className="hidden" aria-hidden="true" tabIndex={-1} data-testid="open-share-file"
          onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void share.open(file) }} />
      </div>
    </Modal>
  )
}
