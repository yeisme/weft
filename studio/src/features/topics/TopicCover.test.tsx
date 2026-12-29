import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { TopicDTO } from '../../api/endpoints/topics'
import { TopicCover } from './TopicCover'

const topic = (parts: Partial<TopicDTO>) => ({ id: 'top_1', name: 'Paper', modules: [], ...parts }) as unknown as TopicDTO
const shown = () => [...screen.getByTestId('topic-cover-top_1').querySelectorAll('img')].map((img) => img.getAttribute('src'))

describe('TopicCover', () => {
  it('shows a picture once, also when it is the cover and lies in a module as well', () => {
    render(<TopicCover topic={topic({ cover_asset_id: 'ast_a', modules: [{ asset_ids: ['ast_a', 'ast_b'] }] as unknown as TopicDTO['modules'] })} />)
    expect(shown()).toHaveLength(2)
    expect(shown()[0]).toContain('/assets/ast_a/')
    expect(shown()[1]).toContain('/assets/ast_b/')
  })

  it('knows two sizes of one picture as the same', () => {
    render(<TopicCover topic={topic({ cover_asset_id: 'ast_a' })} thumbnails={['/api/v1/vault/assets/ast_a/content?variant=thumb256&v=5', '/api/v1/vault/assets/ast_b/content?variant=thumb256&v=5']} />)
    expect(shown()).toHaveLength(2)
  })
})
