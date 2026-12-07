import { request } from '../client'
import type {
  MCPJsonRpcRequest,
  MCPJsonRpcResponse,
  MCPStatusResponse,
} from '../types.gen'

export function getMCPStatus(signal?: AbortSignal): Promise<MCPStatusResponse> {
  return request<MCPStatusResponse>('/api/v1/mcp/status', { signal })
}

let rpcSeq = 0

export async function callMcpJsonRpc(
  method: string,
  params?: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<{ response: MCPJsonRpcResponse; latencyMs: number }> {
  const payload: MCPJsonRpcRequest = {
    jsonrpc: '2.0',
    id: `studio-${Date.now()}-${++rpcSeq}`,
    method,
    ...(params !== undefined ? { params } : {}),
  }
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now()
  const response = await request<MCPJsonRpcResponse>('/api/v1/mcp', {
    method: 'POST',
    body: payload,
    signal,
  })
  const ended = typeof performance !== 'undefined' ? performance.now() : Date.now()
  return {
    response,
    latencyMs: Math.max(0, Math.round(ended - started)),
  }
}
