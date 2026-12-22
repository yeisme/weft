import type { ReactNode } from 'react'
import { ReadOnlyUi } from '../components/markdown/ReadOnlyUi'
import { sourceAt, isUiLanguage } from '../components/markdown/uiSource'
import { readUiSpecs } from '../components/markdown/uiDocument'

function inline(text: string): ReactNode[] {
  const parts = text.split(/(\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g)
  return parts.map((part, index) => {
    const match = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/)
    return match ? <a key={index} href={match[2]} target="_blank" rel="noreferrer">{match[1]}</a> : <span key={index}>{part}</span>
  })
}

export function ShareMarkdown({ content, locale = 'zh-CN' }: { content: string; locale?: string }) {
  const lines = content.replace(/\r\n?/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let paragraph: string[] = []
  let list: string[] = []
  const flushParagraph = () => { if (paragraph.length) { blocks.push(<p key={blocks.length}>{inline(paragraph.join(' '))}</p>); paragraph = [] } }
  const flushList = () => { if (list.length) { blocks.push(<ul key={blocks.length}>{list.map((item, index) => <li key={index}>{inline(item)}</li>)}</ul>); list = [] } }
  for (let row = 0; row < lines.length; row++) {
    const line = lines[row]
    const source = sourceAt(lines, row)
    if (source) {
      flushParagraph()
      flushList()
      if (isUiLanguage(source.lang)) {
        const specs = readUiSpecs(source)
        blocks.push(specs.length
          ? <ReadOnlyUi key={blocks.length} specs={specs} locale={locale} />
          : <p key={blocks.length} role="note">{locale === 'zh-CN' ? '这段内容暂时无法显示。' : 'This block could not be displayed.'}</p>)
      } else {
        blocks.push(<pre key={blocks.length}><code>{source.code}</code></pre>)
      }
      row = source.end
      continue
    }
    if (!line.trim()) { flushParagraph(); flushList(); continue }
    const heading = line.match(/^(#{1,3})\s+(.+)$/)
    if (heading) {
      flushParagraph()
      flushList()
      const Tag = `h${heading[1].length}` as 'h1' | 'h2' | 'h3'
      blocks.push(<Tag key={blocks.length}>{inline(heading[2])}</Tag>)
      continue
    }
    const bullet = line.match(/^\s*[-*+]\s+(.+)$/)
    if (bullet) { flushParagraph(); list.push(bullet[1]); continue }
    flushList()
    paragraph.push(line.trim())
  }
  flushParagraph()
  flushList()
  return <div className="share-markdown">{blocks}</div>
}
