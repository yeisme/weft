import type {
  CommandResult,
  CompileResponse,
  DependencyItem,
  Project,
  ProjectHealth,
  SolutionDetail,
  SolutionSummary,
} from './types'

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `HTTP ${res.status}`)
  }
  return data as T
}

export const api = {
  health: () => req<{ status: string; service: string }>('/api/health'),
  dependencies: () => req<{ items: DependencyItem[] }>('/api/dependencies'),
  listProjects: () => req<{ items: Project[] }>('/api/projects'),
  createProject: (body: {
    id: string
    name: string
    description: string
    root_path: string
    repo_path?: string
    remote_host?: string
    remote_path?: string
    scaffold: boolean
    init_git: boolean
  }) => req<Project>('/api/projects', { method: 'POST', body: JSON.stringify(body) }),
  deleteProject: (id: string) => req<{ deleted: string }>(`/api/projects/${id}`, { method: 'DELETE' }),
  projectHealth: (id: string, remote = false) =>
    req<ProjectHealth>(`/api/projects/${id}/health${remote ? '?remote=1' : ''}`),
  validateProject: (id: string) => req<CommandResult>(`/api/projects/${id}/validate`, { method: 'POST' }),
  buildCatalog: (id: string) => req<CommandResult>(`/api/projects/${id}/build-catalog`, { method: 'POST' }),
  syncProject: (id: string, direction: 'pull' | 'push' | 'sync-remote') =>
    req<CommandResult>(`/api/projects/${id}/sync`, {
      method: 'POST',
      body: JSON.stringify({ direction }),
    }),
  listSolutions: (id: string, params?: { q?: string; category?: string; tag?: string }) => {
    const sp = new URLSearchParams()
    if (params?.q) sp.set('q', params.q)
    if (params?.category) sp.set('category', params.category)
    if (params?.tag) sp.set('tag', params.tag)
    const qs = sp.toString()
    return req<{ total: number; items: SolutionSummary[] }>(
      `/api/projects/${id}/solutions${qs ? `?${qs}` : ''}`,
    )
  },
  getSolution: (projectId: string, category: string, solutionId: string) =>
    req<SolutionDetail>(`/api/projects/${projectId}/solutions/${category}/${solutionId}`),
  saveSolution: (
    projectId: string,
    category: string,
    solutionId: string,
    body: {
      category: string
      id: string
      raw_json: string
      contracts: { name: string; content: string }[]
      prompts: { name: string; content: string }[]
      docs: { name: string; content: string }[]
      rebuild_after: boolean
    },
  ) =>
    req<{ detail: SolutionDetail; build_result?: CommandResult }>(
      `/api/projects/${projectId}/solutions/${category}/${solutionId}`,
      { method: 'PUT', body: JSON.stringify(body) },
    ),
  deleteSolution: (projectId: string, category: string, solutionId: string) =>
    req<{ deleted: string; build_result?: CommandResult }>(
      `/api/projects/${projectId}/solutions/${category}/${solutionId}`,
      { method: 'DELETE' },
    ),
  compile: (prompt_content: string, variables: Record<string, string>) =>
    req<CompileResponse>('/api/compile', {
      method: 'POST',
      body: JSON.stringify({ prompt_content, variables }),
    }),
}
