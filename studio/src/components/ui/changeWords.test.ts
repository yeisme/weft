import { describe, expect, it } from 'vitest'
import { sayActor, sayChange } from './changeWords'

describe('what the history says', () => {
  it.each([
    ['Moved folder 旧方案 to the trash', '把文件夹「旧方案」移到回收站'],
    ['Moved folder my folder "to the trash" to the trash', '把文件夹「my folder "to the trash"」移到回收站'],
    ['Moved smart folder High Rated to the trash', '把智能文件夹「High Rated」移到回收站'],
    ['Moved 1 assets to the trash', '把 1 个素材移到回收站'],
    ['Moved 3 folders to the trash', '把 3 个文件夹移到回收站'],
    ['Moved 4 things to the trash', '把 4 项移到回收站'],
    ['Deleted 2 assets', '把 2 个素材移到回收站'],
    ['Deleted folder 7 days', '删除文件夹「7 days」'],
    ['Deleted smart folder Old', '删除智能文件夹「Old」'],
    ['Deleted 3 folders', '删除 3 个文件夹'],
    ['Deleted 5 things', '删除 5 项'],
    ['Put back 2 assets', '放回 2 个素材'],
    ['Put back 1 folders', '放回 1 个文件夹'],
    ['Put back 2 assets and 1 folders', '放回 2 个素材和 1 个文件夹'],
    ['Moved 1 folder', '移动 1 个文件夹'],
    ['Moved 2 smart folders', '调整 2 个智能文件夹的位置'],
    ['Pinned 3 folders', '置顶 3 个文件夹'],
    ['Unpinned 1 folder', '取消置顶 1 个文件夹'],
    ['Updated 12 assets', '修改 12 个素材'],
    ['Renamed #a to b to #c (4 assets)', '把标签 #a to b 改名为 #c · 4 个素材'],
    ['Merged 3 tags into #蓝色 (9 assets)', '把 3 个标签合并为 #蓝色 · 9 个素材'],
    ['Deleted #from here from 2 assets', '从 2 个素材去掉标签 #from here'],
    ['Updated region 门把手', '修改标注「门把手」'],
    ['Deleted region 门把手', '删除标注「门把手」'],
  ])('%s', (said, words) => expect(sayChange(said, true)).toBe(words))

  it('leaves what somebody wrote alone', () => {
    expect(sayChange('  放进「参考」 ', true)).toBe('放进「参考」')
    expect(sayChange('Tidy up the bronze folder', true)).toBe('Tidy up the bronze folder')
  })

  it('counts one thing as one in English, and touches no name', () => {
    expect(sayChange('Moved 1 assets to the trash', false)).toBe('Moved 1 asset to the trash')
    expect(sayChange('Put back 1 folders', false)).toBe('Put back 1 folder')
    expect(sayChange('Moved 11 assets to the trash', false)).toBe('Moved 11 assets to the trash')
    expect(sayChange('Deleted folder 1 assets', false)).toBe('Deleted folder 1 assets')
  })

  it('names who did it', () => {
    expect(['user', 'cli', 'mcp', 'engine:rule_1', 'skill:auto-tagger', 'somebody'].map((actor) => sayActor(actor, true))).toEqual(['你', '命令行', '外部 Agent', '自动规则', 'Skill · auto-tagger', 'somebody'])
  })
})
