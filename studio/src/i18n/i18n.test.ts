import { afterEach, describe, expect, it } from 'vitest'
import { en } from './en'
import {
  formatTranslation,
  loadInitialLocale,
  localizeSkillMeta,
  localizeSmartFolderName,
  setStudioLocale,
  useI18nStore,
} from './index'
import { zhCN } from './zh-CN'

afterEach(() => {
  localStorage.clear()
  setStudioLocale('zh-CN')
})

describe('Bilingual i18n (zh-CN default + EN toggle + de-AI-slop & de-dramatization guard)', () => {
  it('defaults to zh-CN when localStorage has no saved locale', () => {
    localStorage.clear()
    expect(loadInitialLocale()).toBe('zh-CN')
    expect(useI18nStore.getState().locale).toBe('zh-CN')
  })

  it('maintains 100% key parity between zh-CN and en dictionaries with zero drama/AI-slop buzzwords', () => {
    const enKeys = Object.keys(en).sort()
    const zhKeys = Object.keys(zhCN).sort()
    expect(zhKeys).toEqual(enKeys)
    const bannedRe = /\b(drama|storyboard|promptrepo|subject_kit)\b|剧本|分镜|短剧|定妆|模板市场/i
    const aiSlopRe = /赋能|全链路|一站式|无缝协同|解锁创意|自动为您/
    for (const key of enKeys) {
      const zhVal = zhCN[key as keyof typeof zhCN]
      const enVal = en[key as keyof typeof en]
      if (/^(sync|mdx|backlinks|revisions|trash|undo)\./.test(key)) {
        expect(zhVal.match(/\{\w+\}/g)?.sort()).toEqual(enVal.match(/\{\w+\}/g)?.sort())
      }
      expect(zhVal.trim().length).toBeGreaterThan(0)
      expect(enVal.trim().length).toBeGreaterThan(0)
      expect(bannedRe.test(zhVal)).toBe(false)
      expect(bannedRe.test(enVal)).toBe(false)
      expect(aiSlopRe.test(zhVal)).toBe(false)
    }
  })

  it('names each permission mode in agent settings the way the session bar does', () => {
    const pairs = [
      ['agentMgr.sandboxReadOnly', 'permission.readOnly'],
      ['agentMgr.sandboxConfirmAll', 'permission.review'],
      ['agentMgr.sandboxWorkspaceWrite', 'permission.collab'],
    ] as const
    for (const [setting, bar] of pairs) {
      for (const dict of [zhCN, en]) expect(dict[setting].startsWith(dict[bar]), `${setting}: ${dict[setting]}`).toBe(true)
    }
    expect(pairs.map(([setting]) => zhCN[setting])).toEqual(['只读', '审阅：改动先给你确认', '协作：可直接修改'])
    expect(pairs.map(([setting]) => en[setting])).toEqual(['Read-only', 'Review: confirm changes first', 'Collaborate: edit directly'])
  })

  it('toggles locale, persists to localStorage, and interpolates parameters cleanly', () => {
    setStudioLocale('zh-CN')
    expect(formatTranslation('zh-CN', 'library.selectedCount', { count: 12 })).toBe('已选 12 项')
    expect(formatTranslation('en', 'library.selectedCount', { count: 12 })).toBe('12 selected')

    useI18nStore.getState().toggleLocale()
    expect(useI18nStore.getState().locale).toBe('en')
    expect(localStorage.getItem('weft-studio-locale')).toBe('en')

    useI18nStore.getState().toggleLocale()
    expect(useI18nStore.getState().locale).toBe('zh-CN')
  })

  it('localizes builtin smart folders and builtin skills cleanly while respecting custom names', () => {
    const tZh = (key: keyof typeof en, params?: Record<string, string | number>) =>
      formatTranslation('zh-CN', key, params)

    expect(
      localizeSmartFolderName({ id: 'col_smart_high_rated', name: 'High Rated' }, tZh),
    ).toBe('高分精选')
    expect(
      localizeSmartFolderName({ id: 'col_smart_untagged', name: 'Untagged' }, tZh),
    ).toBe('待打标')
    expect(
      localizeSmartFolderName({ id: 'col_smart_ai_captures', name: 'AI Captures' }, tZh),
    ).toBe('AI 采集')
    expect(
      localizeSmartFolderName({ id: 'col_smart_ready_monetize', name: 'Ready to Monetize' }, tZh),
    ).toBe('待打包交付')
    expect(
      localizeSmartFolderName({ id: 'col_smart_high_rated', name: '我的置顶参考' }, tZh),
    ).toBe('我的置顶参考')

    const builtinSkill = localizeSkillMeta(
      { slug: 'auto-tagger', name: 'Auto-Tagger', description: 'English desc', builtin: true },
      tZh,
    )
    expect(builtinSkill.name).toBe('建议标签')
    expect(builtinSkill.description).toContain('未打标')

    const customSkill = localizeSkillMeta(
      { slug: 'auto-tagger', name: 'My Custom', description: 'Custom desc', builtin: false },
      tZh,
    )
    expect(customSkill.name).toBe('My Custom')

    // Verify M11 shell, agent island, quick test, live event feed, and MCP keys exist in both locales
    expect(formatTranslation('zh-CN', 'agentBar.quickCurate')).toBe('整理')
    expect(formatTranslation('en', 'agentBar.quickCurate')).toBe('Curate')
    expect(formatTranslation('zh-CN', 'agentMgr.quickTest')).toBe('试一下')
    expect(formatTranslation('zh-CN', 'rules.liveFeedTitle')).toBe('实时事件流')
    expect(formatTranslation('zh-CN', 'ai.mcpCopyConfig')).toBe('复制配置')
    expect(formatTranslation('zh-CN', 'query.cardScale')).toBe('卡片缩放')

    // Verify M12 tasks, topics, cross-entity tags & cloud deploy keys exist cleanly in both locales
    expect(formatTranslation('zh-CN', 'nav.tasks')).toBe('任务中心')
    expect(formatTranslation('en', 'nav.tasks')).toBe('Tasks')
    expect(formatTranslation('zh-CN', 'nav.topics')).toBe('话题与模块')
    expect(formatTranslation('en', 'nav.topics')).toBe('Topics & Modules')
    expect(formatTranslation('zh-CN', 'tasks.runAgent')).toBe('派发 Agent 执行')
    expect(formatTranslation('zh-CN', 'monetize.tabDeploy')).toBe('云端部署')
    expect(formatTranslation('en', 'monetize.tabDeploy')).toBe('Cloud Deploy')
    expect(formatTranslation('zh-CN', 'deploy.browserLogin')).toBe('浏览器快速登录')
    expect(formatTranslation('zh-CN', 'deploy.pasteToken')).toBe('粘贴 Token 快速连接')

    // Verify M13 symmetrical drawer, global undo, Alt+N quick create, /search, and Remote ACP keys
    expect(formatTranslation('zh-CN', 'nav.search')).toBe('全局搜索')
    expect(formatTranslation('en', 'nav.search')).toBe('Search')
    expect(formatTranslation('zh-CN', 'drawer.leftPin')).toBe('固定左侧栏 (⌘B)')
    expect(formatTranslation('zh-CN', 'quickCreate.title')).toBe('全局快速新建')
    expect(formatTranslation('en', 'quickCreate.title')).toBe('Quick Create')
    expect(formatTranslation('zh-CN', 'remoteAcp.agyLocalOnly')).toBe('仅限本机 · 禁止远程反代')
    expect(formatTranslation('en', 'remoteAcp.agyLocalOnly')).toBe('Local Only · No Remote Proxy')

    // Verify M14 Library Batch Dock, Similar Assets, Studio Pulse, Security Lab, Session Bar & M13 Rules keys
    expect(formatTranslation('zh-CN', 'library.batchSendToCanvas')).toBe('送到空间画布')
    expect(formatTranslation('en', 'library.batchSendToCanvas')).toBe('Send to Canvas')
    expect(formatTranslation('zh-CN', 'library.dropTitle')).toBe('松开即刻采集至素材库')
    expect(formatTranslation('zh-CN', 'similar.reasonVisual')).toBe('视觉相似')
    expect(formatTranslation('zh-CN', 'pulse.canvasTasksTitle')).toBe('空间画布与任务')
    expect(formatTranslation('zh-CN', 'remoteLab.presetAgyBlock')).toBe('测试 AGY 远程拦截')
    expect(formatTranslation('zh-CN', 'dock.saveToCanvas')).toBe('存到画布')
    expect(formatTranslation('zh-CN', 'rules.eventResearchDigest')).toBe('调研简报生成')
    expect(formatTranslation('en', 'rules.actionAddCanvasNode')).toBe('Add to Spatial Canvas')
  })

  it('ships the M17 Notion x Obsidian Markdown, backlinks, revisions, server undo and trash copy in both locales', () => {
    const t = (locale: 'zh-CN' | 'en', key: keyof typeof en, params?: Record<string, string | number>) =>
      formatTranslation(locale, key, params)

    // / slash menu, block gutter & selection bubble
    expect(t('zh-CN', 'mdx.slash.h1')).toBe('一级标题')
    expect(t('en', 'mdx.slash.h1')).toBe('Heading 1')
    expect(t('zh-CN', 'mdx.slash.toggle')).toBe('折叠块')
    expect(t('en', 'mdx.slash.toggle')).toBe('Collapsible toggle')
    expect(t('zh-CN', 'mdx.gutter.turnInto')).toBe('转换为')
    expect(t('en', 'mdx.gutter.moveDown')).toBe('Move down')
    expect(t('zh-CN', 'mdx.bubble.polish')).toBe('让 Agent 润色')
    expect(t('en', 'mdx.bubble.polish')).toBe('Ask Agent to polish')
    expect(t('en', 'mdx.bubble.polishPrompt', { text: 'draft' })).toContain('draft')
    expect(t('zh-CN', 'mdx.bubble.polishPrompt', { text: '草稿' })).toContain('草稿')
    expect(t('zh-CN', 'mdx.undo.edit', { n: 3 })).toBe('编辑文本 · 第 3 块')
    expect(t('en', 'mdx.undo.edit', { n: 3 })).toBe('Edit text · block 3')

    // backlinks
    expect(t('zh-CN', 'backlinks.title')).toBe('反向链接')
    expect(t('en', 'backlinks.title')).toBe('Backlinks')
    expect(t('zh-CN', 'backlinks.relationWikilink')).toBe('双链')
    expect(t('en', 'backlinks.relationSharedAsset')).toBe('Shared asset')

    // revisions
    expect(t('zh-CN', 'revisions.open')).toBe('历史版本')
    expect(t('en', 'revisions.open')).toBe('History')
    expect(t('zh-CN', 'revisions.diffSummary', { added: 2, removed: 1, total: 3 })).toBe('+2 −1 行 · 共 3 行')
    expect(t('en', 'revisions.diffSummary', { added: 2, removed: 1, total: 3 })).toBe('+2 −1 lines · 3 lines')

    // unified history popover + trash
    expect(t('zh-CN', 'undo.tabOps')).toBe('操作历史')
    expect(t('en', 'undo.tabOps')).toBe('Actions')
    expect(t('zh-CN', 'trash.tab', { count: 3 })).toBe('回收站 (3)')
    expect(t('en', 'trash.tab', { count: 3 })).toBe('Trash (3)')
    expect(t('zh-CN', 'trash.retention', { days: 12 })).toBe('剩余 12 天')
    expect(t('en', 'trash.retention', { days: 12 })).toBe('12 days left')
    for (const scope of ['Vault', 'Markdown', 'Canvas', 'Audio', 'Tasks', 'System'] as const) {
      const key = `undo.scope${scope}` as keyof typeof en
      expect(t('zh-CN', key)).not.toBe(t('en', key))
    }

    // every M17 string is genuinely translated, not an English placeholder copied into zh-CN
    const m17Keys = (Object.keys(en) as Array<keyof typeof en>).filter((key) =>
      /^(mdx|backlinks|revisions|trash)\.|^undo\.(tab|scope|server|synced)/.test(key),
    )
    expect(m17Keys.length).toBeGreaterThan(110)
    for (const key of m17Keys) {
      expect(zhCN[key]).not.toBe(en[key])
    }
  })
})
