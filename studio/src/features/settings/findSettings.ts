import { SETTINGS, type SettingsId } from './sections'

/** Single settings by the words somebody would look for. The names of the parts themselves are found without being listed. */
const LINES: readonly [SettingsId, string, string, string?][] = [
  ['appearance', '颜色主题', 'Colour theme', '深色 浅色 暗色 皮肤 夜间 dark light mode sage sand midnight'],
  ['appearance', '语言', 'Language', '中文 英文 english chinese locale'],
  ['appearance', '字体', 'Typeface', '衬线 无衬线 文字 font serif sans'],
  ['appearance', '减弱动画', 'Reduce motion', '动效 晕 animation'],
  ['shortcuts', '键盘快捷键', 'Keyboard shortcuts', '按键 热键 keys hotkeys'],
  ['agents', '默认 Agent', 'Default agent', 'claude codex 内置'],
  ['agents', 'Agent 的权限', 'What an agent may do', '只读 协作 审阅 权限 permission read-only'],
  ['agents', '本机的命令行工具', 'Command-line tools on this computer', 'cli claude codex 扫描 发现'],
  ['agents', '远程 Agent', 'Remote agents', '节点 服务器 另一台 node acp'],
  ['models', 'API 密钥', 'API key', '密钥 token key secret'],
  ['models', '接入模型', 'Connect a model', 'openai anthropic gemini 接口 地址 base url provider 供应商'],
  ['skills', '新建技能', 'New skill', '提示词 prompt'],
  ['skills', '最近做过的改动', 'Recent changes', '撤销 undo 记录'],
  ['research', '贴了链接就自动去读', 'Read links as soon as they are pasted', '自动 网页 link 调研'],
  ['research', '调研最多读几页', 'Pages per research', '上限 花费 限制 limit cost'],
  ['rules', '自动化规则', 'Automation rules', '触发 自动 trigger'],
  ['connections', '连接到 Cursor、Claude 等工具', 'Connect Cursor, Claude and others', 'mcp 客户端 client host'],
  ['connections', '外部 MCP 服务', 'External MCP servers', '搜索 figma notion github'],
  ['extensions', '插件', 'Plugins', '扩展 plugin'],
  ['extensions', '风格参考', 'Style guides', '设计 风格 design'],
  ['account', '登录', 'Sign in', 'github google 飞书 oauth 退出 登出 sign out'],
  ['account', '工作区', 'Workspace', '切换用户 user'],
  ['devices', '配对新设备', 'Pair a device', '手机 电脑 局域网 pairing lan sync 同步'],
  ['devices', '浏览器扩展和手机', 'Browser extension and phone', 'companion 剪藏'],
  ['conflicts', '解决冲突', 'Resolve conflicts', '合并 merge'],
  ['runtime', '服务器地址', 'Server address', '服务 headless docker hub'],
  ['runtime', '缓存与占用', 'Cache and space', '存储 空间 清理 诊断 storage cache'],
]

export interface FoundSetting {
  section: SettingsId
  name: string
  /** Where it is. */
  under: string
}

/** What matches, single settings first. Every word has to be somewhere in the name, its part or what it is also called. */
export function findSettings(raw: string, zh: boolean): FoundSetting[] {
  const words = raw.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const sections = SETTINGS.flatMap((group) => group.sections)
  const has = (text: string) => words.every((word) => text.toLowerCase().includes(word))
  const lines = LINES.flatMap(([id, cn, en, more = '']) => {
    const section = sections.find((item) => item.id === id)!
    return has(`${cn} ${en} ${more} ${section.name.zh} ${section.name.en}`) ? [{ section: id, name: zh ? cn : en, under: zh ? section.name.zh : section.name.en }] : []
  })
  const parts = sections.filter((section) => has(`${section.name.zh} ${section.name.en} ${section.about.zh} ${section.about.en}`))
    .map((section) => ({ section: section.id, name: zh ? section.name.zh : section.name.en, under: zh ? section.about.zh : section.about.en }))
  return [...parts, ...lines]
}
