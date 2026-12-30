import {WatchSkills} from './WatchSkills'
import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ellipsis, Play, RotateCcw, Trash2 } from 'lucide-react'
import { deleteSkill, listSkillRuns } from '../../api/endpoints/ai'
import { listChanges, undoChange } from '../../api/endpoints/changes'
import type { CreatorSkillDTO } from '../../api/types.gen'
import { Part } from '../../components/page/Part'
import { Question } from '../../components/page/Question'
import { sayActor, sayChange } from '../../components/ui/changeWords'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { localizeSkillMeta, useI18n } from '../../i18n'
import { ago } from '../../i18n/ago'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { SettingsSection } from '../settings/SettingsSection'
import { PartLoading, QueryError } from './PartStates'
import { Shortened } from './Shortened'
import { SkillCreateModal, SkillRunModal } from './SkillModals'
import { SkillRunLine } from './SkillRunLine'
import { useAfterLibraryChange } from './useAfterLibraryChange'
import { useWorkNames } from './useWorkNames'

/** Ways of doing things that were written down: what there is, what ran lately, and what can be taken back. */
export function SkillsPanel() {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const [running, setRunning] = useState<CreatorSkillDTO | null>(null)
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<CreatorSkillDTO | null>(null)
  const [openRun, setOpenRun] = useState<string | null>(null)
  const arrivedRef = useRef<string | null>(null)
  const menu = useContextMenu<CreatorSkillDTO>()
  const afterChange = useAfterLibraryChange()
  const { skillsQuery, skills, names, loaded } = useWorkNames()
  const runsQuery = useQuery({ queryKey: queryKeys.skillRunsAll, queryFn: ({ signal }) => listSkillRuns({ limit: 15 }, signal) })
  const changesQuery = useQuery({ queryKey: queryKeys.changes, queryFn: ({ signal }) => listChanges(20, signal) })
  const runs = runsQuery.data?.items ?? []
  const changes = changesQuery.data?.items ?? []
  const chosen = menu.menu.data

  // A run belongs to a skill, or to the Agent that was asked in a conversation.
  const runName = (id: string) => {
    if (id === 'mcp') return sayActor(id, zh)
    const name = names.skill(id) === id ? names.agent(id) : names.skill(id)
    return loaded && name === id && /_[0-9A-Z]{26}$/.test(id) ? (zh ? '已经删掉的技能或 Agent' : 'A deleted skill or Agent') : name
  }
  const actorName = (actor: string) => (actor.startsWith('skill:') ? `${zh ? '技能' : 'Skill'} · ${names.skill(actor.slice(6))}` : sayActor(actor, zh))
  const remove = async (skill: CreatorSkillDTO) => {
    setDeleting(null)
    try {
      await deleteSkill(skill.id)
      void qc.invalidateQueries({ queryKey: queryKeys.skills })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }
  const undo = async (id: string) => {
    try {
      const res = await undoChange(id)
      afterChange()
      pushToast({ tone: 'success', title: t('library.undoApplied', { count: res.restored_count }) })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  return (
    <SettingsSection id="skills" main={readOnly ? undefined : { label: t('ai.newSkill'), onClick: () => setCreating(true), testId: 'skill-add' }}>
      <Part name={zh ? '能用的' : 'Ready to use'} count={skills.length || undefined}>
        {skillsQuery.isError ? <QueryError testId="skills-query-error" onRetry={() => void skillsQuery.refetch()} />
          : skillsQuery.isPending ? <PartLoading />
          : !skills.length ? <p className="weft-part-none">{zh ? '还没有技能。' : 'No skills yet.'}</p>
          : skills.map((skill) => {
            const meta = localizeSkillMeta(skill, t)
            const own = !skill.builtin && !readOnly
            return (
              <div key={skill.id} className="weft-line" data-tall="" data-testid={`skill-${skill.slug}`} onContextMenu={(e) => { if (own) menu.openMenu(e, skill) }}>
                <div className="weft-line-words">
                  <b>{meta.name}{skill.builtin && <em>{t('ai.builtin')}</em>}</b>
                  <small data-wrap="" className="line-clamp-2">{meta.description || skill.system_prompt}</small>
                </div>
                {!readOnly && (
                  <div className="weft-line-acts">
                    <button type="button" className="weft-tool" data-testid={`skill-open-${skill.slug}`} aria-label={`${t('ai.runSkill')} · ${meta.name}`} title={t('ai.runSkill')} onClick={() => setRunning(skill)}>
                      <Play size={14} /><span className="@max-[520px]:sr-only">{t('ai.runSkill')}</span>
                    </button>
                    {own && (
                      <button type="button" className="weft-icon-btn" aria-haspopup="menu" aria-label={`${zh ? '更多' : 'More'} · ${meta.name}`}
                        onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); menu.openAt(box.right - 208, box.bottom + 4, skill) }}><Ellipsis size={16} /></button>
                    )}
                  </div>
                )}
              </div>
            )
          })}
      </Part>

      <WatchSkills readOnly={readOnly}/>
      <Part name={zh ? '最近跑过的' : 'Recent runs'}>
        {runsQuery.isError ? <QueryError testId="skill-runs-query-error" onRetry={() => void runsQuery.refetch()} />
          : runsQuery.isPending ? <PartLoading />
          : !runs.length ? <p className="weft-part-none">{zh ? '还没跑过。' : 'Nothing has run yet.'}</p>
          : (
            <Shortened items={runs} first={5}>
              {(run) => <SkillRunLine key={run.id} run={run} name={runName(run.skill_id)} open={openRun === run.id} arrivedRef={arrivedRef} onToggle={() => setOpenRun((now) => (now === run.id ? null : run.id))} />}
            </Shortened>
          )}
      </Part>

      <Part name={zh ? '最近做过的改动' : 'Recent changes'} note={zh ? '改错了可以在这里撤销。' : 'Take back what went wrong.'}>
        {changesQuery.isError ? <QueryError testId="changes-query-error" onRetry={() => void changesQuery.refetch()} />
          : changesQuery.isPending ? <PartLoading />
          : !changes.length ? <p className="weft-part-none">{zh ? '还没有改动。' : 'No changes yet.'}</p>
          : (
            <Shortened items={changes} first={6}>
              {(change) => (
                <div key={change.id} className="weft-line" data-tall="" data-off={change.undone || undefined} data-testid={`change-${change.id}`}>
                  <div className="weft-line-words">
                    <b className={change.undone ? 'line-through' : undefined}>{sayChange(change.summary, zh)}</b>
                    <small>{[actorName(change.actor), zh ? `${change.affected_count} 项` : `${change.affected_count} ${change.affected_count === 1 ? 'item' : 'items'}`, ago(change.created_at, zh)].filter(Boolean).join(' · ')}</small>
                  </div>
                  {change.undone ? <div className="weft-line-facts"><span>{t('common.undone')}</span></div> : !readOnly && (
                    <div className="weft-line-acts">
                      <button type="button" className="weft-tool" onClick={() => void undo(change.id)}><RotateCcw size={14} /><span>{t('common.undo')}</span></button>
                    </div>
                  )}
                </div>
              )}
            </Shortened>
          )}
      </Part>

      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={chosen?.name} testId="skill-menu" items={chosen ? [
        { id: 'delete', label: t('common.delete'), icon: <Trash2 size={16} />, danger: true, onSelect: () => setDeleting(chosen) },
      ] : []} />
      {deleting && (
        <Question testId="skill-delete" title={zh ? `删除「${deleting.name}」？` : `Delete “${deleting.name}”?`} yes={t('common.delete')} onNo={() => setDeleting(null)} onYes={() => void remove(deleting)}
          body={zh ? '写好的做法会一起删掉，跑过的记录还在。' : 'Its instructions go with it. Past runs stay.'} />
      )}
      {running && <SkillRunModal skill={running} onClose={() => setRunning(null)} onRan={(run) => { arrivedRef.current = run.id; setOpenRun(run.id) }} />}
      {creating && <SkillCreateModal onClose={() => setCreating(false)} />}
    </SettingsSection>
  )
}
