/**
 * Lane-private visual constants that have no global token yet (index.css is Wave 0 owned).
 * Values come straight from docs/archive/m18-50-details-blueprint.md §1.B.
 */

/** `--font-serif` stack from the design system §3.1 for the paper note card (#11). */
export const EDITORIAL_SERIF =
  'ui-serif, "New York", "Iowan Old Style", "Charter", Georgia, "Songti SC", "Noto Serif SC", "Source Han Serif SC", "STSong", serif'

/**
 * Rating star on the dark media scrim (#10). Derived from the theme's `--star` and lifted toward
 * white so the gold still clears contrast on a near-black image, with no literal hex in this lane.
 */
export const STAR_ON_SCRIM = 'color-mix(in srgb, var(--star) 55%, white)'

/** Hover caption scrim for full-bleed image and video cards (#10). */
export const CAPTION_SCRIM = 'linear-gradient(to top, rgba(10, 10, 9, 0.72), transparent 60%)'

/** Near-black stage behind video posters so letterboxing never flashes paper white. */
export const VIDEO_STAGE_BG = '#141413'

/** Dog-ear fold in the top-right corner of a paper note card (#11). */
export const DOG_EAR_GRADIENT = 'linear-gradient(225deg, var(--bg-canvas) 50%, var(--line-strong) 50%)'

/** Paper tint of a note card: 5% of `--star` mixed into the surface (#11). */
export const PAPER_NOTE_BG = 'color-mix(in srgb, var(--star) 5%, var(--bg-surface))'

/** Cover tint of the audio card: 8% of the clamped accent mixed into the surface (#22). */
export const AUDIO_TINT_BG = 'color-mix(in srgb, var(--music-accent) 8%, var(--bg-surface))'

/** Darkroom veil of Quick Look: a 60% dark field under the ambient colour glow (#16). */
export const LIGHTBOX_VEIL = 'rgba(10, 10, 9, 0.6)'
