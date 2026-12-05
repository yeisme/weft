export interface Project {
  id: string
  name: string
  description?: string
  root_path: string
  repo_path: string
  remote_host?: string
  remote_path?: string
  git_branch?: string
  created_at: string
  updated_at: string
}

export interface ProjectHealth {
  project_id: string
  exists: boolean
  catalog_exists: boolean
  solution_count: number
  git_branch?: string
  git_head?: string
  git_dirty: boolean
  changed_files?: string[]
  remote_host?: string
  remote_head?: string
  in_sync: boolean
  validation_ok: boolean
  validation_note?: string
}

export interface LocaleMeta {
  title: string
  summary: string
  usage?: string
  aliases?: string[]
}

export interface TemplateRef {
  role: string
  locale: string
  path: string
}

export interface SolutionSummary {
  id: string
  package_id: string
  version: string
  digest?: string
  category: string
  tags: string[]
  capabilities: string[]
  rights: string
  maturity: string
  locales: Record<string, LocaleMeta>
  templates: TemplateRef[]
  dir_path: string
}

export interface ContractFile {
  name: string
  path: string
  content: Record<string, unknown>
  raw: string
}

export interface PromptFile {
  name: string
  path: string
  content: string
}

export interface SolutionDetail {
  summary: SolutionSummary
  raw_json: string
  contracts: ContractFile[]
  prompts: PromptFile[]
  docs: PromptFile[]
}

export interface CompileResponse {
  rendered: string
  placeholders: string[]
  missing: string[]
}

export interface DependencyItem {
  name: string
  found: boolean
  path?: string
  version?: string
}

export interface CommandResult {
  ok: boolean
  command: string
  stdout: string
  stderr?: string
  exit_code: number
}
