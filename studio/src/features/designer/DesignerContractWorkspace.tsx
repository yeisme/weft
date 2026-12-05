import type { RoleDTO, SolutionKeyDTO } from '../../api/types.gen'
import { ConsistencyPanel } from './ConsistencyPanel'
import { ContractPanel } from './ContractPanel'
import { FixturePanel } from './FixturePanel'

interface DesignerContractWorkspaceProps {
  solutionKey: SolutionKeyDTO
  solutionEtag: string
  activeRole: RoleDTO
  activeLocale: string
  activeText: string
  focusedField?: string
  readOnly: boolean
  onApplied: () => void
  onSelectField: (fieldName: string) => void
  onLoadCaseVars: (vars: Record<string, string>, caseName: string) => void
}

export function DesignerContractWorkspace({
  solutionKey,
  solutionEtag,
  activeRole,
  activeLocale,
  activeText,
  focusedField,
  readOnly,
  onApplied,
  onSelectField,
  onLoadCaseVars,
}: DesignerContractWorkspaceProps) {
  return (
    <>
      <div className="min-w-0 flex-1 overflow-hidden">
        <ContractPanel
          key={`${solutionKey.id}:${activeRole.name}:${activeLocale}:${focusedField ?? ''}`}
          solutionKey={solutionKey}
          solutionEtag={solutionEtag}
          roleName={activeRole.name}
          locale={activeLocale}
          contract={activeRole.contract}
          focusedField={focusedField}
          readOnly={readOnly}
          onApplied={onApplied}
        />
      </div>
      <aside className="flex w-80 shrink-0 flex-col overflow-hidden border-l border-[var(--border-hairline)] bg-[var(--bg-panel)]">
        <ConsistencyPanel
          solutionKey={solutionKey}
          solutionEtag={solutionEtag}
          roleName={activeRole.name}
          locale={activeLocale}
          promptText={activeText}
          contract={activeRole.contract}
          serverConsistency={activeRole.consistency}
          readOnly={readOnly}
          onApplied={onApplied}
          onSelectField={onSelectField}
        />
        <FixturePanel
          solutionKey={solutionKey}
          roleName={activeRole.name}
          locale={activeLocale}
          fixtures={activeRole.fixtures}
          tutorials={activeRole.tutorials}
          onLoadCaseVars={onLoadCaseVars}
        />
      </aside>
    </>
  )
}
