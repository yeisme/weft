## MODIFIED Requirements

### Requirement: M18-16 Darkroom lightbox 2.0

`AssetLightbox` SHALL tint its backdrop with a blurred ambient glow from the asset palette, show a bottom filmstrip of neighbouring assets, a zoom pill toggling `Fit` and `100%`, and an optional compare divider between two assets. On desktop it SHALL paint inside the page stage at `--z-lightbox-stage` (above the mini-player, below the Floating Agent bar) so the global right sidebar stays visible; below `768px` it SHALL paint above the dock stack as a full-screen overlay and its inspector rail MUST become a bottom sheet so the stage keeps the full width.

#### Scenario: Jump through the filmstrip

- **WHEN** a creator opens Quick Look and clicks the third thumbnail in `lightbox-filmstrip`
- **THEN** the stage shows that asset and the filmstrip scrolls it to the centre

#### Scenario: Keep the Agent reachable on desktop

- **WHEN** a creator opens Quick Look at 1440px
- **THEN** `asset-lightbox` does not cover `right-inspector`, and the filmstrip and action bar stay clear of the Floating Agent bar
