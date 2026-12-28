import { useState, type FormEvent } from 'react'
import type { upsertMcpClient } from '../../api/endpoints/mcpClients'
import { Choice } from '../../components/page/PageBar'
import { Button } from '../../components/ui/Button'
import { Field, Input, PasswordInput } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useI18nStore } from '../../i18n'

/**
 * A service that is not among the presets, written in by hand. No field asks for the focus itself: the dialog
 * takes the first one, and can then give the focus back to what opened it.
 */
export function McpServiceDialog({ saving, onClose, onSave }: { saving: boolean; onClose: () => void; onSave: (body: Parameters<typeof upsertMcpClient>[0]) => void }) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const [transport, setTransport] = useState<'http' | 'stdio'>('http')
  const [id, setId] = useState('')
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [command, setCommand] = useState('')
  const [argsText, setArgsText] = useState('')
  const [envText, setEnvText] = useState('')
  const [token, setToken] = useState('')
  const http = transport === 'http'
  const ready = Boolean(id.trim() && (http ? url.trim() : command.trim()))

  const save = (e: FormEvent) => {
    e.preventDefault()
    const cleanId = id.trim().toLowerCase()
    if (!ready || saving) return
    onSave({
      id: cleanId,
      name: name.trim() || cleanId,
      transport,
      url: http ? url.trim() : undefined,
      command: http ? undefined : command.trim(),
      args: http ? undefined : argsText.split(/\s+/).filter(Boolean),
      env_allowlist: envText.split(',').map((s) => s.trim()).filter(Boolean),
      bearer_token: token.trim() || undefined,
      enabled: true,
    })
  }

  return (
    <Modal open onClose={onClose} title={zh ? '添加服务' : 'Add a service'} widthClass="max-w-md">
      <form onSubmit={save} className="grid gap-4" data-testid="external-mcp-form">
        <Choice wide label={zh ? '怎么连' : 'How to reach it'} value={transport} onChange={setTransport}
          options={[{ value: 'http', label: zh ? '网址（HTTP）' : 'Address (HTTP)' }, { value: 'stdio', label: zh ? '本机命令（stdio）' : 'Command (stdio)' }]} />
        <div className="grid grid-cols-2 gap-3">
          <Field label={zh ? '代号' : 'ID'}><Input value={id} onChange={(e) => setId(e.target.value)} placeholder="figma-local" /></Field>
          <Field label={zh ? '名称' : 'Name'}><Input value={name} onChange={(e) => setName(e.target.value)} placeholder={zh ? '可以不填' : 'Optional'} /></Field>
        </div>
        {http ? (
          <>
            <Field label={zh ? '网址' : 'Address'}><Input mono type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://127.0.0.1:3845/mcp" /></Field>
            <Field label={zh ? '令牌（可以不填）' : 'Token (optional)'} hint={zh ? '只存在这台电脑上。' : 'Stays on this computer.'}>
              <PasswordInput mono value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" aria-label={zh ? '令牌' : 'Token'} />
            </Field>
          </>
        ) : (
          <>
            <Field label={zh ? '命令' : 'Command'}><Input mono value={command} onChange={(e) => setCommand(e.target.value)} placeholder="npx" /></Field>
            <Field label={zh ? '参数' : 'Arguments'} hint={zh ? '用空格分开。' : 'Separated by spaces.'}>
              <Input mono value={argsText} onChange={(e) => setArgsText(e.target.value)} placeholder="-y firecrawl-mcp" />
            </Field>
            <Field label={zh ? '让它看到哪些环境变量' : 'Environment variables it may see'} hint={zh ? '写变量名，用英文逗号分开。' : 'Names only, separated by commas.'}>
              <Input mono value={envText} onChange={(e) => setEnvText(e.target.value)} placeholder="FIRECRAWL_API_KEY" />
            </Field>
          </>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{zh ? '取消' : 'Cancel'}</Button>
          <Button type="submit" variant="primary" loading={saving} disabled={!ready}>{zh ? '保存' : 'Save'}</Button>
        </div>
      </form>
    </Modal>
  )
}
