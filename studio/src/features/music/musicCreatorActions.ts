import type { QueryClient } from '@tanstack/react-query'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import type { CreatorProjectDTO, ListProjectsResponse } from '../../api/types.gen'
import { host } from '../../host'
import type { M18MusicKey, M18MusicT } from '../../i18n/m18MusicCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { insertIntoBuildDocument } from '../build/buildDocInsert'
import { formatTrackLength } from './musicFormat'
import {
  classifyTrackRole,
  entityTracks,
  type CreativeRole,
  type MusicEntity,
  type TrackCreativeRole,
  type TrackIndex,
} from './musicLibrary'

const ROLE_BADGE_KEY: Record<TrackCreativeRole, M18MusicKey> = {
  bgm: 'roleBadgeBgm',
  sfx: 'roleBadgeSfx',
  voiceover: 'roleBadgeVoiceover',
  ambient: 'roleBadgeAmbient',
}

const ROLE_FILTER_KEY: Record<CreativeRole, M18MusicKey> = {
  all: 'roleAll',
  bgm: 'roleBgm',
  sfx: 'roleSfx',
  voiceover: 'roleVoiceover',
  ambient: 'roleAmbient',
}

export function roleBadgeKey(role: TrackCreativeRole): M18MusicKey {
  return ROLE_BADGE_KEY[role]
}

export function roleFilterKey(role: CreativeRole): M18MusicKey {
  return ROLE_FILTER_KEY[role]
}

export function formatAudioCueMarkdown(track: Pick<AudioTrackDTO, 'asset_id' | 'title'>): string {
  return `@[${track.title}](weft://asset/${track.asset_id})`
}

export function resolveEntityLeadTrack(
  entity: MusicEntity,
  index: TrackIndex,
): AudioTrackDTO | null {
  return entityTracks(entity, index)[0] ?? null
}

export function formatEntityCueMarkdown(entity: MusicEntity, index: TrackIndex): string {
  const lead = resolveEntityLeadTrack(entity, index)
  if (lead) return formatAudioCueMarkdown(lead)
  return `@[${entity.item.name}](weft://asset/${entity.item.id})`
}

function resolveCachedBuildProjectTitle(qc?: QueryClient): string | null {
  if (!qc) return null
  const entries = qc.getQueriesData<ListProjectsResponse>({ queryKey: queryKeys.projectsAll })
  const projects: CreatorProjectDTO[] = []
  for (const [, data] of entries) {
    if (data?.items?.length) projects.push(...data.items)
  }
  const active = projects.find((project) => project.stage === 'building') ?? projects[0]
  return active?.title?.trim() || null
}

/**
 * Inserts `@[Title](weft://asset/<id>)` straight into the open `/build` document when mounted,
 * or copies the cue to the clipboard with explicit toast feedback about where it landed.
 */
export async function insertOrCopyAudioCue(
  cue: string,
  label: string,
  { qc, t }: { qc?: QueryClient; t: M18MusicT },
): Promise<'inserted' | 'copied' | 'failed'> {
  const { activeBuildDocument, daemonReadonly, pushToast } = useUIStore.getState()
  if (activeBuildDocument && !daemonReadonly) {
    const result = insertIntoBuildDocument(cue)
    if (result === 'inserted') {
      pushToast({
        tone: 'success',
        title: t('insertedToDocToast', { title: activeBuildDocument.title.trim() || label }),
        description: cue,
      })
      return 'inserted'
    }
  }

  try {
    await host.copyText(cue)
    const projectTitle = activeBuildDocument?.title?.trim() || resolveCachedBuildProjectTitle(qc)
    pushToast({
      tone: 'success',
      title: projectTitle
        ? t('copiedCueProjectHint', { title: projectTitle })
        : t('copiedCueToast'),
      description: cue,
    })
    return 'copied'
  } catch {
    pushToast({ tone: 'error', title: t('copyCueFailedToast') })
    return 'failed'
  }
}

/** Puts a first sentence about the track into the Agent's box. Sending it, or changing it first, is up to the person. */
export function sendTrackToAgent(track: AudioTrackDTO, t: M18MusicT): void {
  useUIStore.getState().sendAssetToAgent(track.asset_id, t('agentScorePrompt', {
    track: formatAudioCueMarkdown(track),
    role: t(roleBadgeKey(classifyTrackRole(track))),
    duration: formatTrackLength(track.duration_ms),
  }))
}
