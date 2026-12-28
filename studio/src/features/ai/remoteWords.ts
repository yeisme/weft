import type { AllowedRemoteRiskTier } from '../../api/endpoints/remoteAcp'

/** The levels R0 to R3: a short name and what each one covers. Weft records the choice; the remote computer's own policy rules. */
export const RISK_TIERS: Record<AllowedRemoteRiskTier, { zh: [string, string]; en: [string, string] }> = {
  R0: { zh: ['只读', '这一档只看，不改东西。'], en: ['Read', 'This level only reads.'] },
  R1: { zh: ['改文件', '这一档还包括改工作区里的文件。'], en: ['Edit', 'This level includes changing files in the workspace.'] },
  R2: { zh: ['对外操作', '这一档还包括推送代码、安装软件。'], en: ['Reach out', 'This level includes pushing code and installing things.'] },
  R3: { zh: ['高风险', '这一档还包括部署和改密钥。'], en: ['High risk', 'This level includes deploys and key changes.'] },
}

export const riskName = (tier: string, zh: boolean) => RISK_TIERS[tier as AllowedRemoteRiskTier]?.[zh ? 'zh' : 'en'][0] ?? tier
