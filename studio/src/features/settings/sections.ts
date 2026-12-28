import type { ComponentType } from 'react'
import { AgentsIcon, type PlaceIconProps } from '../../components/icons/places'
import {
  AccountIcon, AppearanceIcon, ConflictsIcon, DevicesIcon, ExtensionsIcon, KeysIcon, ModelsIcon, PlugIcon, ResearchIcon, RulesIcon, RuntimeIcon, SkillsIcon,
} from '../../components/icons/settings'

export type SettingsId =
  | 'appearance' | 'shortcuts'
  | 'agents' | 'models' | 'skills' | 'research' | 'rules'
  | 'connections' | 'extensions'
  | 'account' | 'devices' | 'conflicts' | 'runtime'

type Words = { zh: string; en: string }

export interface SettingsInfo {
  id: SettingsId
  name: Words
  /** What it is for, in one sentence. */
  about: Words
  Icon: ComponentType<PlaceIconProps>
}

export interface SettingsGroup {
  id: string
  name: Words
  sections: readonly SettingsInfo[]
}

/** Everything that can be set in Weft, in one place. */
export const SETTINGS: readonly SettingsGroup[] = [
  {
    id: 'weft', name: { zh: '通用', en: 'General' }, sections: [
      { id: 'appearance', name: { zh: '外观与语言', en: 'Appearance' }, about: { zh: '颜色、文字和动画。只在这台设备上生效。', en: 'Colours, type and motion, on this device only.' }, Icon: AppearanceIcon },
      { id: 'shortcuts', name: { zh: '快捷键', en: 'Shortcuts' }, about: { zh: '不用鼠标也能做的事。在任何页面按 ? 也能看到。', en: 'What works without a mouse. Press ? on any page to see it.' }, Icon: KeysIcon },
    ],
  },
  {
    id: 'agent', name: { zh: 'Agent', en: 'Agent' }, sections: [
      { id: 'agents', name: { zh: 'Agent', en: 'Agents' }, about: { zh: '谁来替你做事，各自能动什么。', en: 'Who works for you, and what each of them may touch.' }, Icon: AgentsIcon },
      { id: 'models', name: { zh: '模型', en: 'Models' }, about: { zh: '接入你自己的模型。密钥只存在这台电脑上。', en: 'Your own models. Keys stay on this computer.' }, Icon: ModelsIcon },
      { id: 'skills', name: { zh: '技能', en: 'Skills' }, about: { zh: '写好的做法，点一下就跑一遍。', en: 'Written-down ways of doing things, run with one press.' }, Icon: SkillsIcon },
      { id: 'research', name: { zh: '链接调研', en: 'Link research' }, about: { zh: '贴了链接以后，谁去读，最多读多少。', en: 'Who reads a pasted link, and how much of it.' }, Icon: ResearchIcon },
      { id: 'rules', name: { zh: '自动化', en: 'Automation' }, about: { zh: '某件事发生时，自动做另一件事。', en: 'When one thing happens, do another by itself.' }, Icon: RulesIcon },
    ],
  },
  {
    id: 'connect', name: { zh: '连接', en: 'Connections' }, sections: [
      { id: 'connections', name: { zh: 'MCP', en: 'MCP' }, about: { zh: '让别的工具用上你的素材，也让 Agent 用上别的服务。', en: 'Lets other tools use your library, and your Agents use other services.' }, Icon: PlugIcon },
      { id: 'extensions', name: { zh: '扩展', en: 'Extensions' }, about: { zh: '插件和现成的风格参考。', en: 'Plugins and ready-made style guides.' }, Icon: ExtensionsIcon },
    ],
  },
  {
    id: 'account', name: { zh: '账号与设备', en: 'Account & devices' }, sections: [
      { id: 'account', name: { zh: '账号', en: 'Account' }, about: { zh: '你是谁，用哪种方式登录。', en: 'Who you are and how you sign in.' }, Icon: AccountIcon },
      { id: 'devices', name: { zh: '设备与同步', en: 'Devices & sync' }, about: { zh: '和你的另一台电脑或手机直接同步，不经过云端。', en: 'Syncs with your other computer or phone directly, without a cloud.' }, Icon: DevicesIcon },
      { id: 'conflicts', name: { zh: '同步冲突', en: 'Sync conflicts' }, about: { zh: '两边都改过的地方，由你决定留哪一份。', en: 'Changed on both sides. You decide what stays.' }, Icon: ConflictsIcon },
      { id: 'runtime', name: { zh: '运行与诊断', en: 'Running & diagnostics' }, about: { zh: 'Weft 跑在哪里，占了多少地方。', en: 'Where Weft runs and how much space it takes.' }, Icon: RuntimeIcon },
    ],
  },
]

const ALL = SETTINGS.flatMap((group) => group.sections)

export const settingsUrl = (id?: SettingsId) => (id ? `/settings/${id}` : '/settings')
export const settingsInfo = (id: SettingsId) => ALL.find((section) => section.id === id)!

/** The part an address stands for. `/settings` alone stands for none. */
export function settingsAt(pathname: string): SettingsInfo | undefined {
  return ALL.find((section) => pathname === settingsUrl(section.id))
}

const TABS: Record<string, SettingsId> = { skills: 'skills', agents: 'agents', rules: 'rules', providers: 'models', mcp: 'connections', extensions: 'extensions' }

/** The addresses of the two pages the settings used to be spread over still lead somewhere. */
export function movedSettingsUrl(pathname: string, search: string): string {
  if (pathname === '/sync') return settingsUrl('account')
  const params = new URLSearchParams(search)
  const view = params.get('view')
  const id = TABS[params.get('tab') ?? ''] ?? 'agents'
  return settingsUrl(id) + (id === 'connections' && view ? `?view=${encodeURIComponent(view)}` : '')
}
