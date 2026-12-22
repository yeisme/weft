import { isWeftAPIError, type WeftAPIError } from './client'

export type ErrorLocale = 'zh-CN' | 'en'

export interface FormattedActionError {
  title: string
  description?: string
}

const LOCALE_STORAGE_KEY = 'weft-studio-locale'

const GENERIC_HTTP_MESSAGE_RE = /^(?:request failed with (?:http |status )?\d+|http[_ ]\d+)$/i

const NETWORK_ERROR_RE =
  /failed to fetch|load failed|networkerror|network request failed|fetch failed|econnrefused|err_connection_refused|enotfound|etimedout|net::err_|internet connection appears to be offline/i

const HOST_ERROR_MESSAGES: Record<string, { zh: string; en: string }> = {
  not_found: {
    zh: '未找到目标文件或素材，可能已被移动或删除。',
    en: 'The requested file or asset could not be found (it may have been moved or deleted).',
  },
  forbidden: {
    zh: '当前窗口无权执行此桌面操作，请确认在主应用内使用。',
    en: 'Permission denied by the desktop host for this window or action.',
  },
  clipboard_empty: {
    zh: '剪贴板为空，或未检测到可导入的图片与文件。',
    en: 'Clipboard is empty or contains no supported image or file.',
  },
  daemon_unavailable: {
    zh: '本地 Weft 服务暂不可用，请确认服务已启动后重试。',
    en: 'The local Weft daemon is unavailable. Make sure Weft is running and try again.',
  },
  unreachable: {
    zh: '无法连接目标 Weft 服务，请检查服务地址与运行状态。',
    en: 'Unable to reach the target Weft server. Check the endpoint and daemon status.',
  },
  path_denied: {
    zh: '文件路径受安全策略限制或格式不受支持，无法访问或导入。',
    en: 'File path was denied by security policy or uses an unsupported file type.',
  },
  unsupported_in_webview: {
    zh: '当前桌面视图暂不支持此操作。',
    en: 'This action is not supported in the desktop WebView.',
  },
  invalid_argument: {
    zh: '传入参数无效，请检查输入内容后重试。',
    en: 'Invalid argument. Check your input and try again.',
  },
  invalid_endpoint: {
    zh: '服务地址格式无效，请检查后重试。',
    en: 'Invalid server endpoint format. Check the address and try again.',
  },
  ingest_failed: {
    zh: '素材导入失败，请检查文件格式与服务状态。',
    en: 'Asset import failed. Check the file format and daemon status.',
  },
  clipboard_write_failed: {
    zh: '写入系统剪贴板失败，请重试。',
    en: 'Failed to write to the system clipboard. Please try again.',
  },
  asset_fetch_failed: {
    zh: '无法读取该素材的原始文件内容。',
    en: 'Failed to read the original asset content.',
  },
  asset_too_large: {
    zh: '素材体积超出剪贴板限制，无法复制。',
    en: 'Asset is too large to copy to the clipboard.',
  },
  unsupported_clipboard_image: {
    zh: '该素材不是受支持的剪贴板图片格式。',
    en: 'This asset cannot be copied as a clipboard image.',
  },
  reveal_failed: {
    zh: '无法在系统文件管理器中显示该文件。',
    en: 'Could not reveal this file in the system file manager.',
  },
  open_external_failed: {
    zh: '无法在系统浏览器中打开该外部链接。',
    en: 'Could not open this link in the external browser.',
  },
  incompatible_daemon: {
    zh: '目标 Weft 服务版本不兼容，请升级后重试。',
    en: 'The target Weft daemon version is incompatible.',
  },
  locked: {
    zh: '当前服务配置已被启动参数锁定，无法切换。',
    en: 'Server target is locked by launch configuration.',
  },
}

const HOST_CODE_LIST = Object.keys(HOST_ERROR_MESSAGES).join('|')
const HOST_ERROR_RE = new RegExp(`^(?:[\\w .-]+:\\s*)?(${HOST_CODE_LIST})$`, 'i')

function resolveLocale(fallbackTitle: string, explicit?: ErrorLocale): ErrorLocale {
  if (explicit === 'en' || explicit === 'zh-CN') return explicit
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(LOCALE_STORAGE_KEY)
      if (saved === 'en' || saved === 'zh-CN') return saved
    }
  } catch {
    // Ignore storage access failures.
  }
  if (typeof document !== 'undefined') {
    const lang = document.documentElement?.lang?.trim().toLowerCase() ?? ''
    if (lang === 'en' || lang.startsWith('en-')) return 'en'
    if (lang === 'zh' || lang.startsWith('zh-')) return 'zh-CN'
  }
  if (/[\u4e00-\u9fff]/.test(fallbackTitle)) return 'zh-CN'
  if (/[A-Za-z]{3,}/.test(fallbackTitle) && /\s/.test(fallbackTitle)) return 'en'
  return 'zh-CN'
}

function pick(locale: ErrorLocale, zh: string, en: string): string {
  return locale === 'en' ? en : zh
}

function isGenericHttpMessage(msg: string): boolean {
  return !msg || GENERIC_HTTP_MESSAGE_RE.test(msg.trim())
}

function formatNetworkHint(locale: ErrorLocale): string {
  return pick(
    locale,
    '无法连接本地 Weft 服务，请确认服务已启动或检查网络连接。',
    'Unable to reach the Weft daemon. Check that Weft is running or verify your connection.',
  )
}

function matchHostError(raw: string, locale: ErrorLocale): string | null {
  const match = HOST_ERROR_RE.exec(raw.trim())
  if (!match) return null
  const entry = HOST_ERROR_MESSAGES[match[1].toLowerCase()]
  return entry ? pick(locale, entry.zh, entry.en) : null
}

function formatStructuredApiError(
  status: number | undefined,
  code: string | undefined,
  rawMessage: string,
  fallbackTitle: string,
  locale: ErrorLocale,
): string {
  const msg = rawMessage.trim()
  const upperCode = (code ?? '').trim().toUpperCase()
  const meaningful =
    !isGenericHttpMessage(msg) && (!upperCode || msg.toUpperCase() !== upperCode) ? msg : ''

  if (upperCode === 'READONLY_MODE' || (status === 403 && /read[\s-]?only/i.test(meaningful))) {
    return pick(
      locale,
      '当前处于只读模式，无法修改或写入数据。',
      'Workspace is in read-only mode; changes cannot be saved.',
    )
  }

  if (status === 401 || upperCode === 'UNAUTHORIZED') {
    return meaningful
      ? pick(locale, `认证失效或未解锁：${meaningful}`, `Authentication required: ${meaningful}`)
      : pick(
          locale,
          '登录凭证失效或未解锁，请重新输入访问令牌。',
          'Authentication required or session expired. Unlock with your access token.',
        )
  }

  if (status === 403 || upperCode === 'FORBIDDEN_ORIGIN') {
    return meaningful
      ? pick(locale, `无权执行此操作：${meaningful}`, `Permission denied: ${meaningful}`)
      : pick(
          locale,
          '当前权限不足或处于只读限制，无法执行此操作。',
          'Permission denied or workspace is read-only.',
        )
  }

  if (status === 404 || upperCode === 'NOT_FOUND') {
    return meaningful
      ? pick(locale, `未找到目标内容：${meaningful}`, `Not found: ${meaningful}`)
      : pick(
          locale,
          '未找到目标资源，可能已被移动或删除。',
          'The requested item was not found or has been removed.',
        )
  }

  if (upperCode === 'HISTORY_CONFIRMATION_REQUIRED') {
    return pick(locale, '对话内容或接收方已变更，请重新发送并确认共享范围。', 'The conversation or destination changed. Send again to review history sharing.')
  }

  if (
    status === 409 ||
    status === 412 ||
    upperCode === 'REVISION_CONFLICT' ||
    upperCode === 'PRECONDITION_REQUIRED'
  ) {
    return meaningful
      ? pick(
          locale,
          `版本冲突，请刷新后重试：${meaningful}`,
          `Revision conflict — refresh and retry: ${meaningful}`,
        )
      : pick(
          locale,
          '内容已在别处更新（版本冲突），请刷新后重试。',
          'This item was modified elsewhere (revision conflict). Refresh and try again.',
        )
  }

  if (status === 400 || status === 422 || upperCode === 'INVALID_ARGUMENT') {
    return (
      meaningful ||
      pick(
        locale,
        '请求参数无效，请检查输入内容后重试。',
        'Invalid input. Please check the fields and try again.',
      )
    )
  }

  if (status === 413 || upperCode === 'PAYLOAD_TOO_LARGE') {
    return (
      meaningful ||
      pick(locale, '文件或请求内容超出大小限制。', 'The file or payload exceeds the size limit.')
    )
  }

  if (status !== undefined && status >= 500) {
    return meaningful
      ? pick(
          locale,
          `服务异常 (HTTP ${status})：${meaningful}`,
          `Server error (HTTP ${status}): ${meaningful}`,
        )
      : pick(
          locale,
          `本地 Weft 服务异常 (HTTP ${status})，请稍后重试。`,
          `Weft server error (HTTP ${status}). Please try again later.`,
        )
  }

  if (meaningful && meaningful !== fallbackTitle) {
    return meaningful
  }
  if (code && status !== undefined) return `${code} (HTTP ${status})`
  if (status !== undefined) return `HTTP ${status}`
  return meaningful
}

function tryFormatJsonEnvelope(
  raw: string,
  fallbackTitle: string,
  locale: ErrorLocale,
): string | null {
  const trimmed = raw.trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>
    return extractObjectDescription(parsed, fallbackTitle, locale)
  } catch {
    return null
  }
}

function formatTextReason(raw: string, fallbackTitle: string, locale: ErrorLocale): string | undefined {
  const trimmed = raw.trim()
  if (!trimmed) return undefined

  const unwrapped = tryFormatJsonEnvelope(trimmed, fallbackTitle, locale)
  if (unwrapped) return unwrapped === fallbackTitle ? undefined : unwrapped

  if (NETWORK_ERROR_RE.test(trimmed)) {
    return formatNetworkHint(locale)
  }

  const hostMapped = matchHostError(trimmed, locale)
  if (hostMapped) return hostMapped

  return trimmed === fallbackTitle ? undefined : trimmed
}

function extractObjectDescription(
  obj: Record<string, unknown>,
  fallbackTitle: string,
  locale: ErrorLocale,
): string | null {
  const status = typeof obj.status === 'number' ? obj.status : undefined
  const code = typeof obj.code === 'string' ? obj.code : undefined

  if (obj.error && typeof obj.error === 'object') {
    const nested = obj.error as Record<string, unknown>
    const nestedCode = typeof nested.code === 'string' ? nested.code : code
    const nestedMsg = typeof nested.message === 'string' ? nested.message : ''
    if (nestedCode || nestedMsg || status !== undefined) {
      const text = formatStructuredApiError(status, nestedCode, nestedMsg, fallbackTitle, locale)
      return text || null
    }
  }

  if (typeof obj.error === 'string' && obj.error.trim()) {
    if (status !== undefined || code) {
      const text = formatStructuredApiError(status, code, obj.error, fallbackTitle, locale)
      return text || null
    }
    return formatTextReason(obj.error, fallbackTitle, locale) ?? null
  }

  if (typeof obj.message === 'string' && obj.message.trim()) {
    if (status !== undefined || code) {
      const text = formatStructuredApiError(status, code, obj.message, fallbackTitle, locale)
      return text || null
    }
    return formatTextReason(obj.message, fallbackTitle, locale) ?? null
  }

  if (status !== undefined || code) {
    const text = formatStructuredApiError(status, code, '', fallbackTitle, locale)
    return text || null
  }

  return null
}

function formatWeftApiError(
  err: WeftAPIError,
  fallbackTitle: string,
  locale: ErrorLocale,
): FormattedActionError {
  const description = formatStructuredApiError(
    err.status,
    typeof err.code === 'string' ? err.code : undefined,
    err.message ?? '',
    fallbackTitle,
    locale,
  )
  return description && description !== fallbackTitle
    ? { title: fallbackTitle, description }
    : { title: fallbackTitle }
}

/**
 * Formats an action error into a concise, human-readable toast title + optional detail,
 * avoiding opaque generic failures when the daemon, network, or host bridge returned an actionable reason.
 */
export function formatActionError(
  err: unknown,
  fallbackTitle: string,
  locale?: ErrorLocale,
): FormattedActionError {
  const activeLocale = resolveLocale(fallbackTitle, locale)

  if (isWeftAPIError(err)) {
    return formatWeftApiError(err, fallbackTitle, activeLocale)
  }

  if (err instanceof Error) {
    const raw = err.message?.trim() ?? ''
    if (err instanceof TypeError && (!raw || NETWORK_ERROR_RE.test(raw))) {
      return { title: fallbackTitle, description: formatNetworkHint(activeLocale) }
    }
    const description = formatTextReason(raw, fallbackTitle, activeLocale)
    if (description) {
      return { title: fallbackTitle, description }
    }
    if (!raw && err.name && err.name !== 'Error' && err.name !== fallbackTitle) {
      return { title: fallbackTitle, description: err.name }
    }
    return { title: fallbackTitle }
  }

  if (typeof err === 'string') {
    const description = formatTextReason(err, fallbackTitle, activeLocale)
    return description ? { title: fallbackTitle, description } : { title: fallbackTitle }
  }

  if (err && typeof err === 'object') {
    const description = extractObjectDescription(
      err as Record<string, unknown>,
      fallbackTitle,
      activeLocale,
    )
    if (description && description !== fallbackTitle) {
      return { title: fallbackTitle, description }
    }
  }

  return { title: fallbackTitle }
}
