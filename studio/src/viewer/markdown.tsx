import type { ReactNode } from 'react'

function inline(text: string): ReactNode[] {
  const parts = text.split(/(\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g)
  return parts.map((part, index) => {
    const match = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/)
    return match ? <a key={index} href={match[2]} target="_blank" rel="noreferrer">{match[1]}</a> : <span key={index}>{part}</span>
  })
}

export function ShareMarkdown({ content }: { content: string }) {
  const lines = content.replace(/\r\n?/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let paragraph: string[] = []
  let list: string[] = []
  let code: string[] | null = null
  const flushParagraph = () => { if (paragraph.length) { blocks.push(<p key={blocks.length}>{inline(paragraph.join(' '))}</p>); paragraph = [] } }
  const flushList = () => { if (list.length) { blocks.push(<ul key={blocks.length}>{list.map((item, index) => <li key={index}>{inline(item)}</li>)}</ul>); list = [] } }
  lines.forEach((line) => {
    if (code) { if (line.trimStart().startsWith('```')) { blocks.push(<pre key={blocks.length}><code>{code.join('\n')}</code></pre>); code = null } else code.push(line); return }
    if (line.trimStart().startsWith('```')) { flushParagraph(); flushList(); code = []; return }
    if (!line.trim()) { flushParagraph(); flushList(); return }
    const heading = line.match(/^(#{1,3})\s+(.+)$/)
    if (heading) { flushParagraph(); flushList(); const Tag = `h${heading[1].length}` as 'h1' | 'h2' | 'h3'; blocks.push(<Tag key={blocks.length}>{inline(heading[2])}</Tag>); return }
    const bullet = line.match(/^\s*[-*+]\s+(.+)$/)
    if (bullet) { flushParagraph(); list.push(bullet[1]); return }
    flushList(); paragraph.push(line.trim())
  })
  if (code !== null) { const remainingCode = code as string[]; blocks.push(<pre key={blocks.length}><code>{remainingCode.join('\n')}</code></pre>) }
  flushParagraph(); flushList()
  return <div className="share-markdown">{blocks}</div>
}
