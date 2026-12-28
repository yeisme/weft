type Words = readonly [string, string]

/** Why the daemon decided as it did, by the code it sends. */
export const REASONS: Record<string, Words> = {
  r0_readonly_allowed: ['只是读，直接放行。', 'It only reads.'],
  r1_workspace_write_profile_allowed: ['改工作区里的文件，这里允许直接做。', 'It changes files in the workspace, which is allowed here.'],
  r1_requires_profile_or_approval: ['要改工作区里的文件，得你点头。', 'It changes files in the workspace, so you are asked.'],
  r2_external_or_shared_mutation: ['会动到外面或大家共用的东西。', 'It touches something outside or shared.'],
  r2_default_for_unclassified_tool: ['不认识的工具，按有风险处理。', 'An unknown tool is treated as risky.'],
  r3_high_risk_requires_stepup: ['高风险操作，每次都要单独确认。', 'High risk. Confirmed one at a time.'],
  policy_r4_forbidden: ['碰到了密钥或系统文件，一律拦下。', 'It reaches keys or system files, which is never allowed.'],
  agy_reverse_proxy_prohibited: ['AGY 只能在本机运行，不能经远程节点转发。', 'AGY runs on this computer only and is never forwarded.'],
  self_approval_forbidden: ['不能自己批准自己。', 'Nothing approves itself.'],
  audit_or_redaction_disable_forbidden: ['不能关掉记录或涂抹。', 'Records and redaction cannot be switched off.'],
  race_detector_forbidden_by_policy: ['这里不让跑竞态检测。', 'The race detector is not allowed here.'],
}

/** What each redaction rule looks for. */
export const RULES: Record<string, Words> = {
  pem_private_key: ['私钥', 'Private key'],
  auth_header: ['登录请求头', 'Authorization header'],
  cookie_header: ['Cookie', 'Cookie'],
  api_key_header: ['密钥请求头', 'API key header'],
  aigora_key: ['Aigora 密钥', 'Aigora key'],
  enrollment_token: ['配对令牌', 'Pairing token'],
  anthropic_key: ['Anthropic 密钥', 'Anthropic key'],
  openai_key: ['OpenAI 密钥', 'OpenAI key'],
  github_token: ['GitHub 令牌', 'GitHub token'],
  aws_access_key: ['AWS 密钥', 'AWS key'],
  gcp_api_key: ['Google 云密钥', 'Google Cloud key'],
  jwt_token: ['登录令牌', 'Sign-in token'],
  signed_url_param: ['带签名的链接', 'Signed link'],
  generic_secret_kv: ['其他密钥', 'Other secret'],
  hard_denied_path: ['不能发送的文件', 'Forbidden file'],
}
