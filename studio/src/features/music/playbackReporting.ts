import { recordTrackPlay } from '../../api/endpoints/audio'

/** Minimum distance, in seconds, between two progress reports for the same track. */
export const PROGRESS_REPORT_INTERVAL_SEC = 15

type SendPlay = typeof recordTrackPlay

export interface PlayReporter {
  /** First audible frame of a track: counts as one play. Repeated calls for the same track are ignored. */
  start: (assetId: string) => void
  /** Called on every timeupdate; only sends when `PROGRESS_REPORT_INTERVAL_SEC` has passed. */
  tick: (assetId: string, positionSec: number) => void
  /** Pause / track change: persist where the listener stopped. */
  flush: (assetId: string, positionSec: number) => void
  /** Track finished; the next play of the same track counts again. */
  finish: () => void
}

/**
 * Throttled `POST /audio/tracks/{id}:play` reporting. Failures are swallowed on purpose:
 * playback must never depend on the stats endpoint being reachable.
 */
export function createPlayReporter(send: SendPlay = recordTrackPlay): PlayReporter {
  let startedFor: string | null = null
  let lastReportedSec = 0

  const post = (assetId: string, positionSec: number, incrementPlay: boolean) => {
    void send(assetId, {
      position_ms: Math.round(Math.max(0, positionSec) * 1000),
      increment_play: incrementPlay,
    }).catch(() => undefined)
  }

  return {
    start(assetId) {
      if (startedFor === assetId) return
      startedFor = assetId
      lastReportedSec = 0
      post(assetId, 0, true)
    },
    tick(assetId, positionSec) {
      if (Math.abs(positionSec - lastReportedSec) < PROGRESS_REPORT_INTERVAL_SEC) return
      lastReportedSec = positionSec
      post(assetId, positionSec, false)
    },
    flush(assetId, positionSec) {
      if (positionSec <= 0) return
      lastReportedSec = positionSec
      post(assetId, positionSec, false)
    },
    finish() {
      startedFor = null
      lastReportedSec = 0
    },
  }
}
