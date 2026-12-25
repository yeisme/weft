import { useRef, useState } from 'react'
import { Ellipsis } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Popover } from '../../components/ui/Popover'
import { Tooltip } from '../../components/ui/Tooltip'
import { useI18n } from '../../i18n'
import { isPage, MAIN_PAGES, MORE_PAGES } from './pages'

/** The parts of Weft in one line at the top of the side bar. The one you are in says its name, the others are a picture. */
export function RailPages({ counts }: { counts: Record<string, number | undefined> }) {
  const zh = useI18n().locale === 'zh-CN'
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const moreRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const other = MORE_PAGES.find((page) => isPage(page, pathname))

  return (
    <div className="weft-rail-pages" role="group" aria-label={zh ? '页面' : 'Pages'}>
      {MAIN_PAGES.map((page) => {
        const here = isPage(page, pathname)
        const label = zh ? page.full.zh : page.full.en
        return (
          <Tooltip key={page.path} label={label} side="bottom" disabled={here}>
            <button type="button" data-testid={`rail-page-${page.path.slice(1)}`} aria-label={label} aria-current={here ? 'true' : undefined} onClick={() => navigate(page.path)}>
              <page.Icon size={17} />
              {here && <span>{zh ? page.zh : page.en}</span>}
            </button>
          </Tooltip>
        )
      })}
      <Tooltip label={zh ? '更多页面' : 'More pages'} side="bottom" disabled={open || Boolean(other)}>
        <button ref={moreRef} type="button" data-testid="rail-page-more" aria-label={other ? (zh ? other.full.zh : other.full.en) : zh ? '更多页面' : 'More pages'}
          aria-haspopup="menu" aria-expanded={open} aria-current={other ? 'true' : undefined} onClick={() => setOpen((was) => !was)}>
          {other ? <><other.Icon size={17} /><span>{zh ? other.zh : other.en}</span></> : <Ellipsis size={16} />}
        </button>
      </Tooltip>
      <Popover open={open} anchorRef={moreRef} onClose={() => setOpen(false)} name="rail-pages" label={zh ? '更多页面' : 'More pages'} role="menu" align="start" width={208} className="p-1.5">
        {MORE_PAGES.map((page) => (
          <button key={page.path} type="button" role="menuitem" className="weft-menu-row" aria-current={page === other ? 'page' : undefined} onClick={() => { setOpen(false); navigate(page.path) }}>
            <page.Icon size={18} />
            <span className="min-w-0 flex-1 truncate">{zh ? page.full.zh : page.full.en}</span>
            {Boolean(counts[page.path]) && <span className="weft-rail-count">{counts[page.path]!.toLocaleString()}</span>}
          </button>
        ))}
      </Popover>
    </div>
  )
}
