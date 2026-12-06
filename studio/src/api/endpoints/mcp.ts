import { request } from '../client'
import type { MCPStatusResponse } from '../types.gen'

export function getMCPStatus(signal?: AbortSignal): Promise<MCPStatusResponse> {
  return request<MCPStatusResponse>('/api/v1/mcp/status', { signal })
}
