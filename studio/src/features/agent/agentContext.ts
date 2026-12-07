import type { AgentProfileDTO } from '../../api/types.gen'

export const MCP_TOOL_NAMES = [
  'weft_asset_get',
  'weft_asset_ingest',
  'weft_asset_search',
  'weft_drama_compile_export',
  'weft_drama_get',
  'weft_drama_list',
  'weft_evidence_record',
  'weft_kit_resolve',
  'weft_remote_catalog',
  'weft_template_assets',
  'weft_template_demos',
  'weft_template_render',
  'weft_template_search',
  'weft_template_translate',
] as const

export const BUILTIN_FALLBACK_AGENTS: AgentProfileDTO[] = [
  {
    id: 'drama-director',
    slug: 'drama-director',
    name: '做剧导演 Agent',
    description: '读取剧集五阶段与设定集，辅助改写分场、补全镜头与诊断节奏',
    icon: 'clapperboard',
    accent_color: 'amber',
    system_prompt: 'You are the Weft Drama Director.',
    allowed_tools: ['weft_drama_get', 'weft_template_search', 'weft_template_render', 'weft_asset_search'],
    builtin: true,
    enabled: true,
    created_at: '',
    updated_at: '',
  },
  {
    id: 'prompt-refiner',
    slug: 'prompt-refiner',
    name: '提示词精修师',
    description: '按 Midjourney / Flux / 可灵 / Eikona 最佳实践优化模板变量与约束条款',
    icon: 'wand-2',
    accent_color: 'violet',
    system_prompt: 'You refine production prompts.',
    allowed_tools: ['weft_template_search', 'weft_template_render', 'weft_template_demos'],
    builtin: true,
    enabled: true,
    created_at: '',
    updated_at: '',
  },
  {
    id: 'template-translator',
    slug: 'template-translator',
    name: '模板翻译官',
    description: '专职多语言语义保真翻译，严格锁定 {{variable}} 占位符',
    icon: 'languages',
    accent_color: 'sky',
    system_prompt: 'You translate templates with strict placeholder fidelity.',
    allowed_tools: ['weft_template_search', 'weft_template_translate'],
    builtin: true,
    enabled: true,
    created_at: '',
    updated_at: '',
  },
  {
    id: 'darkroom-critic',
    slug: 'darkroom-critic',
    name: '暗房质检官',
    description: '审核角色定妆 9 槽位一致性与渲染证据缺陷',
    icon: 'aperture',
    accent_color: 'emerald',
    system_prompt: 'You audit character kits and visual evidence.',
    allowed_tools: ['weft_asset_search', 'weft_asset_get', 'weft_kit_resolve'],
    builtin: true,
    enabled: true,
    created_at: '',
    updated_at: '',
  },
]

export interface LiveAgentContext {
  contextKind: 'drama' | 'template' | 'vault' | 'overview'
  contextRef: string
  chipLabelZh: string
  chipLabelEn: string
  suggestedAgentId: string
  quickActions: Array<{
    id: string
    labelKey:
      | 'agent.quickRefineCard'
      | 'agent.quickTranslateTemplate'
      | 'agent.quickAuditKit'
      | 'agent.quickSuggestShots'
    agentId: string
    promptZh: string
    promptEn: string
  }>
}

export function deriveLiveAgentContext(
  pathname: string,
  search: string,
  activeRepoId?: string,
): LiveAgentContext {
  const sp = new URLSearchParams(search)

  if (pathname === '/' || pathname.startsWith('/drama')) {
    const project = sp.get('project') || ''
    const stage = sp.get('stage') || 'story'
    const item = sp.get('item') || ''
    const ref = item ? `${project}:${item}` : project || 'drama'
    return {
      contextKind: 'drama',
      contextRef: ref,
      chipLabelZh: `做剧工坊 · ${stage}${project ? ` · ${project.slice(0, 10)}` : ''}`,
      chipLabelEn: `Drama · ${stage}${project ? ` · ${project.slice(0, 10)}` : ''}`,
      suggestedAgentId: 'drama-director',
      quickActions: [
        {
          id: 'refine-card',
          labelKey: 'agent.quickRefineCard',
          agentId: 'prompt-refiner',
          promptZh: '帮我精修当前剧集阶段卡片的镜头语言、光影层次与提示词约束，并给出可直接采纳的 Diff 提案。',
          promptEn: 'Refine the current drama stage card lighting, framing, and constraints with an actionable patch proposal.',
        },
        {
          id: 'suggest-shots',
          labelKey: 'agent.quickSuggestShots',
          agentId: 'drama-director',
          promptZh: '基于当前剧集上下文，补充 3 条高张力分镜运镜建议并标注景别与节奏。',
          promptEn: 'Propose 3 high-tension camera moves & shot beats matching the active drama context.',
        },
        {
          id: 'audit-kit',
          labelKey: 'agent.quickAuditKit',
          agentId: 'darkroom-critic',
          promptZh: '巡检当前剧集角色定妆 9 槽位一致性与参考资产覆盖情况。',
          promptEn: 'Audit character visual lock slots and reference asset coverage for consistency.',
        },
      ],
    }
  }

  if (pathname.startsWith('/s/') || pathname.startsWith('/templates') || pathname.startsWith('/library')) {
    const parts = pathname.split('/').filter(Boolean)
    const solRef =
      pathname.startsWith('/s/') && parts.length >= 4
        ? `${parts[1]}/${parts[2]}/${parts[3]}`
        : activeRepoId || 'official'
    return {
      contextKind: 'template',
      contextRef: solRef,
      chipLabelZh: `模板工坊 · ${solRef}`,
      chipLabelEn: `Templates · ${solRef}`,
      suggestedAgentId: 'prompt-refiner',
      quickActions: [
        {
          id: 'translate-tpl',
          labelKey: 'agent.quickTranslateTemplate',
          agentId: 'template-translator',
          promptZh: '为当前模板生成中英文占位符保真翻译草案，并检查 {{variable}} 完整度。',
          promptEn: 'Translate this template with strict {{variable}} placeholder fidelity verification.',
        },
        {
          id: 'refine-tpl',
          labelKey: 'agent.quickRefineCard',
          agentId: 'prompt-refiner',
          promptZh: '优化当前模板变量契约与多模型（Midjourney / 可灵 / Eikona）适配表达。',
          promptEn: 'Optimize this template contract and phrasing for Midjourney / Kling / Eikona.',
        },
        {
          id: 'audit-tpl',
          labelKey: 'agent.quickAuditKit',
          agentId: 'darkroom-critic',
          promptZh: '检查该模板关联的暗房资产与 Demo 覆盖情况并提出补齐建议。',
          promptEn: 'Audit linked darkroom assets and demo coverage for this template.',
        },
      ],
    }
  }

  if (pathname.startsWith('/vault') || pathname.startsWith('/kits')) {
    const ref = sp.get('asset') || sp.get('kit') || 'vault'
    return {
      contextKind: 'vault',
      contextRef: ref,
      chipLabelZh: `视觉暗房 · ${ref.slice(0, 14)}`,
      chipLabelEn: `Visual Vault · ${ref.slice(0, 14)}`,
      suggestedAgentId: 'darkroom-critic',
      quickActions: [
        {
          id: 'audit-kit',
          labelKey: 'agent.quickAuditKit',
          agentId: 'darkroom-critic',
          promptZh: '审核当前角色定妆套件的 9 槽位完备度、透明通道健康与色板一致性。',
          promptEn: 'Audit the active subject kit 9-slot completeness, alpha quality, and palette consistency.',
        },
        {
          id: 'refine-card',
          labelKey: 'agent.quickRefineCard',
          agentId: 'prompt-refiner',
          promptZh: '根据暗房视觉参考生成一段可用于 Eikona / Flux 的高一致性角色提示词。',
          promptEn: 'Draft a high-consistency Eikona / Flux prompt anchored to current darkroom assets.',
        },
      ],
    }
  }

  return {
    contextKind: 'overview',
    contextRef: activeRepoId || 'official',
    chipLabelZh: `暗房总览 · ${activeRepoId || 'official'}`,
    chipLabelEn: `Overview · ${activeRepoId || 'official'}`,
    suggestedAgentId: 'drama-director',
    quickActions: [
      {
        id: 'refine-card',
        labelKey: 'agent.quickRefineCard',
        agentId: 'drama-director',
        promptZh: '诊断当前活跃剧集的五阶段完备度，给出下一步最高优先级的创作清单。',
        promptEn: 'Diagnose active drama 5-stage readiness and list the highest-priority next steps.',
      },
      {
        id: 'translate-tpl',
        labelKey: 'agent.quickTranslateTemplate',
        agentId: 'template-translator',
        promptZh: '列出需要补充或同步双语镜像的模板，并给出批量翻译建议。',
        promptEn: 'Identify stale or missing bilingual template mirrors and suggest a translation batch.',
      },
      {
        id: 'audit-kit',
        labelKey: 'agent.quickAuditKit',
        agentId: 'darkroom-critic',
        promptZh: '巡检暗房资产 QA 状态与多模态 Demo 覆盖率。',
        promptEn: 'Audit darkroom asset QA pass rate and multimodal demo coverage.',
      },
    ],
  }
}

export function buildExternalMcpHandoffPrompt(params: {
  agentName: string
  contextKind: string
  contextRef: string
  userPrompt: string
}): string {
  return [
    `# Weft Studio External MCP Handoff`,
    `- Role: ${params.agentName}`,
    `- Context: ${params.contextKind} (${params.contextRef || 'studio'})`,
    `- MCP Endpoint: http://127.0.0.1:4173/api/v1/mcp (or stdio via \`weft mcp\`)`,
    ``,
    `## Task`,
    params.userPrompt || 'Inspect active Weft Studio drama/templates via MCP tools and propose improvements.',
  ].join('\n')
}
