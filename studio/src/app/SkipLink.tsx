import { useI18n } from '../i18n'
import { enterWall } from '../features/vault/useLibraryKeyboard'

/** The first stop of the Tab key. It passes the side bar and the bars on top. */
export function SkipLink() {
  const zh = useI18n().locale === 'zh-CN'
  return (
    <a href="#content" className="weft-skip" onClick={(e) => { e.preventDefault(); if (!enterWall()) document.getElementById('content')?.focus() }}>
      {zh ? '跳到内容' : 'Skip to the content'}
    </a>
  )
}
