import { useQuery } from '@tanstack/react-query'
import { acpQueryKeys, listAcpAgents } from '../../api/endpoints/acp'
import { listSkills } from '../../api/endpoints/ai'
import { localizeSkillMeta, useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { agentName } from './agentLabels'
import type { WorkNames } from './ruleWords'

/** The skills and agents there are, and what each one is called. */
export function useWorkNames() {
  const { t } = useI18n()
  const skillsQuery = useQuery({ queryKey: queryKeys.skills, queryFn: ({ signal }) => listSkills(signal) })
  const agentsQuery = useQuery({ queryKey: acpQueryKeys.agents, queryFn: ({ signal }) => listAcpAgents(signal), staleTime: 15_000, retry: false })
  const skills = skillsQuery.data?.items ?? []
  const agents = agentsQuery.data?.items ?? []
  const names: WorkNames = {
    // A built-in skill has a name of its own even while the list is not there.
    skill: (id) => localizeSkillMeta(skills.find((skill) => skill.slug === id || skill.id === id) ?? { slug: id, name: id, description: '', builtin: true }, t).name,
    agent: (id) => {
      const found = agents.find((agent) => agent.slug === id || agent.id === id)
      return found ? agentName(found) : id === 'weft-byok' ? 'Weft' : id
    },
  }
  return { skillsQuery, skills, agents, names, loaded: skillsQuery.isSuccess && agentsQuery.isSuccess }
}
