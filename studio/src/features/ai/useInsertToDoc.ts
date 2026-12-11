import { useCallback, useEffect, useRef, useState } from 'react'
import type { AgentMessageDTO } from '../../api/endpoints/acp'
import { useAgentT } from '../../i18n/m18AgentCopy'
import { useUIStore } from '../../state/ui'
import { insertIntoBuildDocument } from '../build/buildDocInsert'
import { cleanAgentMarkdown } from './agentEntities'

/**
 * "Insert to doc" for assistant replies. Available while `/build` has a document open
 * (`activeBuildDocument`, published by `ProjectEditor`); the reply — SVG, `weft-ui` cards and LaTeX
 * included — is appended to it as one undo step through the editor's own `commitDoc`.
 */
export function useInsertToDoc() {
  const agentT = useAgentT()
  const doc = useUIStore((s) => s.activeBuildDocument)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const [insertedId, setInsertedId] = useState<string | null>(null)
  const resetRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (resetRef.current) clearTimeout(resetRef.current)
    },
    [],
  )

  const title = doc?.title.trim() || ''
  const insert = useCallback(
    (msg: AgentMessageDTO) => {
      // Insert what the thread shows (legacy HTML excerpts stripped), never the raw wire text.
      const markdown = cleanAgentMarkdown(msg.content_markdown || '').trim()
      if (!markdown) return
      const result = insertIntoBuildDocument(markdown)
      if (result !== 'inserted') {
        pushToast({ tone: 'error', title: result === 'readonly' ? agentT('insertReadonly') : agentT('insertUnavailable') })
        return
      }
      setInsertedId(msg.id)
      pushToast({ tone: 'success', title: agentT('inserted', { title }) })
      if (resetRef.current) clearTimeout(resetRef.current)
      resetRef.current = setTimeout(() => setInsertedId((cur) => (cur === msg.id ? null : cur)), 1800)
    },
    [agentT, pushToast, title],
  )

  return { available: Boolean(doc) && !daemonReadonly, title, insertedId, insert }
}
