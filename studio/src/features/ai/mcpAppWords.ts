/** What each small app is, in the person's own language. The service says it in English, for the programs that list them. */
const APPS: Partial<Record<string, { zh: readonly [string, string]; en: readonly [string, string] }>> = {
  'prototype-stage': {
    zh: ['原型', '原型跑起来的样子：换界面、换状态、调参数。点画面里的一处，模型就知道说的是哪里。'],
    en: ['Prototype', 'A prototype as it runs, with its screens, states and settings. Press a part of it and the model knows which part you mean.'],
  },
  'library-picker': {
    zh: ['素材库', '看着图挑素材，挑中的直接交给模型。私密的不会出现在里面。'],
    en: ['Library', 'Choose assets by their pictures and hand them to the model. Private ones never appear in it.'],
  },
  'asset-compare': {
    zh: ['对比', '2 到 6 份素材并排，看得出哪里不一样，选一份交给模型。'],
    en: ['Compare', 'Two to six assets side by side with what differs between them. Choose one for the model.'],
  },
  'playbook-spec': {
    zh: ['设计规范', '颜色、字体和常用的做法，按一下就让模型照着做。'],
    en: ['Design system', 'Colours, letters and patterns. One press asks the model to build with them.'],
  },
}

/** An app this does not know keeps the name and the words it came with. */
export function sayMcpApp(app: { id: string; name: string; description: string }, zh: boolean): { name: string; about: string } {
  const own = APPS[app.id]?.[zh ? 'zh' : 'en']
  return own ? { name: own[0], about: own[1] } : { name: app.name.replace(/^Weft\s+/, ''), about: app.description }
}
