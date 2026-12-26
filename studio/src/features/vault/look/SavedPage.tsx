import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import type { AssetDTO } from '../../../api/types.gen'
import { WeftMarkdown } from '../../../components/markdown/WeftMarkdown'
import { Button } from '../../../components/ui/Button'
import { SegmentedPill } from '../../../components/ui/SegmentedPill'
import { Skeleton } from '../../../components/ui/Skeleton'
import { useI18n } from '../../../i18n'
import { LinkResearch } from '../../ai/layer/LinkResearch'
import { useAssetResearch } from '../../ai/layer/useResearchRuns'
import { extractDomain } from '../cardHelpers'
import { documentUrl, inTrash, pictureUrl } from '../media/mediaKind'
import { pageTitle } from '../objects/texts'
import { useFileActions } from '../useFileActions'
import { pageWords, shortAddress } from './pageWords'
import { useFileText } from './useFileText'
import './look.css'

type View = 'report' | 'words'

/** A page from the web: what it looks like, what it is called and where it is. Below that what the Agent found out, or its words. */
export function SavedPage({ asset, readOnly, onAssetClick }: { asset: AssetDTO; readOnly: boolean; onAssetClick?: (id: string) => void }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const file = useFileActions()
  const thrownAway = inTrash(asset)
  const research = useAssetResearch(asset.id)
  const text = useFileText(documentUrl(asset))
  const [picked, setPicked] = useState<View>()
  const view = thrownAway ? 'words' : picked ?? (research.data?.items.length ? 'report' : 'words')
  const cover = pictureUrl(asset, 'preview1024')
  const words = pageWords(text.data ?? '', asset.title)
  const visit = () => file.visit(asset.source_url!)
  const views = (
    <SegmentedPill<View> value={view} onChange={setPicked} ariaLabel={zh ? '看什么' : 'What to read'}
      options={[{ value: 'report', label: zh ? '调研' : 'Research' }, { value: 'words', label: zh ? '网页文字' : 'Text of the page' }]} />
  )
  return (
    <div className="weft-look-page" data-testid="saved-page">
      <article className="weft-look-saved">
        <header>
          {cover && <button type="button" tabIndex={-1} aria-hidden="true" onClick={visit}><img src={cover} alt="" draggable={false} /></button>}
          <div>
            <h1>{pageTitle(asset.title, extractDomain(asset.source_url, asset.source_label))}</h1>
            <p title={asset.source_url}>{shortAddress(asset.source_url!)}</p>
            <Button size="sm" variant="secondary" onClick={visit}><ArrowUpRight size={15} strokeWidth={1.9} />{zh ? '打开网页' : 'Open the page'}</Button>
          </div>
        </header>
        {view === 'words' && !thrownAway && views}
        {view === 'report' ? <LinkResearch asset={asset} readOnly={readOnly} heading={views} />
          : text.isPending || (research.isPending && !thrownAway) ? <div aria-busy="true"><Skeleton shape="line" lines={7} /></div>
            : text.isError ? <div className="weft-look-lost" role="status"><p>{zh ? '没能读出存下来的文字。' : 'The saved text could not be read.'}</p><Button size="sm" variant="secondary" onClick={() => void text.refetch()}>{t('common.refresh')}</Button></div>
              : words ? <div className="weft-look-prose"><WeftMarkdown key={asset.id} content={words} showToolbar={false} hideMeta uiMode="readonly" className="weft-look-md" onAssetClick={onAssetClick} /></div>
                : <p className="weft-look-none">{zh ? '这一页没有留下文字。' : 'No text was kept of this page.'}</p>}
      </article>
    </div>
  )
}
