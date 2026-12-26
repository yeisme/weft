import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pendingPreviews } from '../api/endpoints/vault'
import type { AssetDTO } from '../api/types.gen'
import { AssetPreviewPopover } from '../components/markdown/AssetPreviewPopover'
import { HoverDwellPreviewBody } from '../components/ui/HoverDwellPreviewBody'
import { AssetCardPreview } from '../features/vault/AssetCardPreview'
import { LookStrip } from '../features/vault/look/LookStrip'
import { tileAspectRatio } from '../features/vault/gridMetrics'
import { DocumentStage } from '../features/vault/media/DocumentStage'
import { queryKeys } from '../state/queryClient'
import { setStudioLocale } from '../i18n'
import { FileCard } from '../features/vault/FileCard'
import { FileStage } from '../features/vault/media/FileStage'
import { clipboardFiles, documentUrl, needsFileStage, pictureUrl } from '../features/vault/media/mediaKind'
import { familyOf, formats, labelFor } from './registry'

const file: AssetDTO = {
  id: 'file', title: 'Letter', original_name: 'Letter.docx', blob_sha256: 'a'.repeat(64),
  stage: 'spark', rating: 0, source_type: 'local', rights: 'internal', sensitivity: 'normal',
  qa_status: 'pending', revision: 1, created_at: '', updated_at: '', tags: [],
  blob: {
    sha256: 'a'.repeat(64), size: 4096, mime: 'application/octet-stream', created_at: '',
    media_kind: 'document', format: 'docx', preview: 'none', preview_note: 'encrypted',
    facts: { pages: 4 },
  },
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); setStudioLocale('en') })

describe('File previews', () => {
  it('shows the reason, facts and actions without loading a missing image', () => {
    setStudioLocale('en')
    render(<FileStage asset={file} />)
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByText('Protected with a password')).toBeTruthy()
    expect(screen.getByText('Pages')).toBeTruthy()
    expect(screen.getByRole('link').getAttribute('href')).toContain('download=1')
    expect(screen.getByText('Open in default app')).toBeTruthy()
  })

  it('uses the derived picture and handles a failed request', () => {
    setStudioLocale('zh-CN')
    render(<FileCard asset={{ ...file, blob: { ...file.blob!, preview: 'ready' } }} />)
    const image = screen.getByRole('img')
    expect(image.getAttribute('src')).toContain('thumb256')
    fireEvent.error(image)
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByText('封面没能载入')).toBeTruthy()
  })

  it('shows a cover whole with the way to the original, and leaves the facts to the inspector', () => {
    setStudioLocale('en')
    render(<FileStage asset={{ ...file, preview_url: '/cover', display_url: '/large', blob: { ...file.blob!, preview: 'ready' } }} />)
    expect(screen.getByRole('img').getAttribute('src')).toBe('/large')
    expect(screen.queryByText('Pages')).toBeNull()
    expect(screen.getByText('Open in default app')).toBeTruthy()
  })

  it('accepts a clipboard file without a web MIME type', () => {
    const raw = new File(['data'], 'image.nef')
    expect(clipboardFiles({ files: [raw] } as unknown as DataTransfer)).toEqual([raw])
    expect(familyOf('nef')).toBe('raw')
    expect(labelFor('jpeg')).toBe('JPG')
  })
})

function asset(format: string, preview: 'ready' | 'none' | 'pending' = 'none'): AssetDTO {
  const f = formats[format]
  return { ...file, id: format, content_url: '/original', thumb_url: '/thumb', preview_url: '/cover',
    excerpt: 'Readable excerpt', blob: { ...file.blob!, format, preview, mime: f.mime,
      media_kind: f.kind as NonNullable<AssetDTO['blob']>['media_kind'], has_text: f.text } }
}

it.each([
  ['md', 'paper-note-flip'], ['docx', 'paper-note-flip'], ['mp3', 'audio-card'],
  ['mp4', 'video-scrub-tile'], ['mov', 'video-scrub-tile'], ['code', 'code-stage-flip'],
  ['txt', 'bookmark-flip'],
])('preserves the %s card with format metadata', (id, testId) => {
  const a = asset(id)
  if (id === 'code') a.language = 'go'
  if (id === 'txt') a.source_type = 'web'
  render(<QueryClientProvider client={new QueryClient()}><AssetCardPreview asset={a} /></QueryClientProvider>)
  expect(screen.getByTestId(testId + '-' + id)).toBeTruthy()
})

it('keeps interactive cards, pending photos and unsupported films out of the wrong player', () => {
  const { rerender, container } = render(<AssetCardPreview asset={asset('html')} />)
  expect(screen.getByText('Readable excerpt')).toBeTruthy()
  rerender(<AssetCardPreview asset={asset('heic', 'pending')} />)
  expect(screen.getByRole('img')).toBeTruthy()
  rerender(<AssetCardPreview asset={asset('avi', 'ready')} />)
  expect(screen.getByRole('img', { name: 'Letter' }).className).toContain('object-cover')
  expect(container.querySelector('video')).toBeNull()
  expect(needsFileStage(asset('avi', 'ready'))).toBe(true)
  setStudioLocale('en')
  rerender(<FileStage asset={asset('avi', 'ready')} playback />)
  expect(screen.getByText('Browsers cannot play this film. Open it in another app.')).toBeTruthy()
})

it('keeps PDF frames and audio controls in hover and markdown previews', () => {
  const client = new QueryClient()
  client.setQueryData(queryKeys.vaultAsset('pdf'), asset('pdf', 'ready'))
  const { container } = render(<QueryClientProvider client={client}>
    <HoverDwellPreviewBody asset={asset('pdf', 'ready')} zh={false} />
    <HoverDwellPreviewBody asset={asset('mp3')} zh={false} />
    <AssetPreviewPopover assetId="pdf" placement={{ left: 0, top: 0, width: 200 }}
      previewProps={{ onMouseEnter: vi.fn(), onMouseLeave: vi.fn() }} />
  </QueryClientProvider>)
  expect(container.querySelectorAll('iframe[src="/original"]')).toHaveLength(2)
  expect(screen.getByTestId('hover-preview-audio-play-mp3')).toBeTruthy()
})

it('selects document readers and uses UTF-8 text only below the limit', async () => {
  for (const id of ['pdf', 'md', 'json', 'code', 'txt', 'csv', 'tsv']) expect(needsFileStage(asset(id))).toBe(false)
  for (const id of ['epub', 'rtf', 'docx', 'mhtml', 'xlsx', 'pptx']) expect(needsFileStage(asset(id))).toBe(true)
  expect(documentUrl(asset('pdf'))).toBe('/original')
  const a = asset('csv')
  const fetchText = vi.fn(async () => new Response('中文'))
  vi.stubGlobal('fetch', fetchText)
  render(<QueryClientProvider client={new QueryClient()}><DocumentStage src={documentUrl(a)} mime={a.blob?.mime} title="csv" /></QueryClientProvider>)
  expect(await screen.findByText('中文')).toBeTruthy()
  expect(fetchText).toHaveBeenCalledWith(expect.stringContaining('?variant=text'), expect.anything())
  a.blob!.size = 2 * 1024 ** 2
  expect(documentUrl(a)).toBe('/original')
  a.blob!.size = 1
  a.blob!.has_text = false
  expect(documentUrl(a)).toBe('/original')
})

it('opens extracted text directly or switches from a cover to a reader', async () => {
  setStudioLocale('en')
  vi.stubGlobal('fetch', vi.fn(async () => new Response('Inside the book')))
  const client = new QueryClient()
  const stage = (a: AssetDTO) => <QueryClientProvider client={client}><FileStage key={a.id} asset={a} /></QueryClientProvider>
  const { rerender } = render(stage(asset('epub', 'ready')))
  expect(screen.getByRole('img').getAttribute('src')).toBe('/cover')
  fireEvent.click(screen.getByText('Text'))
  expect(await screen.findByText('Inside the book')).toBeTruthy()
  fireEvent.click(screen.getByText('Cover'))
  expect(screen.queryByText('Inside the book')).toBeNull()
  rerender(stage(asset('rtf')))
  expect(await screen.findByText('Inside the book')).toBeTruthy()
  expect(screen.queryByText('Cover')).toBeNull()
})

it('uses available pictures in the strip and fits the cover to a document tile', () => {
  const book = asset('pdf', 'ready')
  Object.assign(book.blob!, { width: 100, height: 300, preview_width: 600, preview_height: 400 })
  expect(tileAspectRatio(book)).toBe(1.5)
  book.blob!.preview_width = 1200
  expect(tileAspectRatio(book)).toBe(2.1)
  expect(pictureUrl(asset('pdf'))).toBeUndefined()
  expect(pictureUrl(asset('png'))).toBe('/original')
  expect(pictureUrl(asset('woff2', 'ready'), 'preview1024')).toBe('/cover')
  expect(pictureUrl(asset('glb', 'ready'))).toBe('/thumb')
  const { rerender, container } = render(<LookStrip items={[book, asset('docx')]} currentIndex={0} onSelect={vi.fn()} />)
  expect(container.querySelectorAll('img[src="/thumb"]')).toHaveLength(1)
  rerender(<AssetCardPreview asset={book} />)
  expect(screen.getByRole('img', { name: 'Letter' }).className).toContain('object-contain')
  expect(screen.getByText('PDF')).toBeTruthy()
  expect(container.querySelector('[data-mat-window]')).toBeTruthy()
  expect(container.querySelector('.weft-card-foot')).toBeTruthy()
})

it('requests the two painter capabilities before limiting the queue', async () => {
  const fetchQueue = vi.fn(async () => new Response('{"items":[]}'))
  vi.stubGlobal('fetch', fetchQueue)
  await pendingPreviews(new AbortController().signal)
  expect(fetchQueue).toHaveBeenCalledWith(expect.stringContaining('for=video,woff2'), expect.anything())
})

it('keeps Lottie, compact notes and legacy previews', () => {
  const a = asset('json')
  a.title = 'motion.lottie.json'
  const { rerender } = render(<AssetCardPreview asset={a} />)
  expect(screen.getByTestId('lottie-lazy-tile-json')).toBeTruthy()
  rerender(<AssetCardPreview asset={asset('md')} density="compact" />)
  expect(screen.getByText('Letter')).toBeTruthy()
  const legacy = asset('mov')
  delete legacy.blob!.format
  expect(pictureUrl(legacy)).toBe('/thumb')
  expect(needsFileStage(legacy)).toBe(false)
  rerender(<AssetCardPreview asset={legacy} />)
  expect(screen.getByTestId('video-scrub-tile-mov')).toBeTruthy()
})
