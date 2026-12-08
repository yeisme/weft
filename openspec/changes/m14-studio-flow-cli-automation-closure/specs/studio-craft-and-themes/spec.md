## ADDED Requirements

### Requirement: Library Spacebar Quick Look, multi-select Batch Dock, full-window Finder drop and Similar Assets

Studio Library (`/library`) SHALL provide four native macOS-grade workflows while keeping every non-test `.tsx <= 400` lines and zero native `<select>`:

- **Spacebar Quick Look & Lightbox keyboard controls:** Pressing `Space` on `/library` while an asset is selected (and focus is outside `<input>`, `<textarea>`, `[contenteditable]` or `<button>`) SHALL toggle `AssetLightbox`. `AssetLightbox` SHALL support `←`/`→` stepping across visible assets and `1`–`5` quick star ratings.
- **Floating Multi-Select Batch Action Dock (`LibraryBatchDock`):** Selecting `>= 2` assets SHALL display a centered floating dock cleanly offset above `FloatingAgentBar` with selection count pill, opaque popovers for **Batch Tag** and **Batch Stage**, **Batch Send to Spatial Canvas** (creating staggered cards via `createCanvasNode` + toast), **Batch Delete** (with confirmation and undo notice) and **Clear Selection**.
- **Full-Window Drag-and-Drop Ingest (`LibraryDropOverlay`):** Dragging local files from Finder over `/library` SHALL show a translucent drop overlay and ingest dropped files sequentially via the file-capture API, invalidating vault queries and showing a summary toast.
- **Visual & Tag Similar Assets (`AssetSimilarSection`):** `AssetInspector` SHALL call `GET /api/v1/vault/assets/{id}/similar?limit=6` and render a compact thumbnail strip with similarity percentage badge, localized reason (`visual_phash`, `shared_tags`, `same_kind_palette`) and click-to-select navigation.

#### Scenario: Quick Look with Spacebar and batch-send selected assets to Spatial Canvas

- **WHEN** a creator selects an asset in `/library` and presses `Space`, then selects 3 assets and clicks **Send to Spatial Canvas** in `LibraryBatchDock`
- **THEN** `AssetLightbox` opens immediately (supporting `←`/`→` and `1`–`5` star ratings) and the batch dock creates staggered asset cards on the Spatial Canvas without overlapping `FloatingAgentBar`

### Requirement: Insights v2 Studio Pulse Bento and AI session/slash flow

- `InsightsPage` SHALL render `StudioPulseSection` at the top of `/insights`, presenting 4 click-through Bento metric cards backed by `GET /api/v1/insights` `studio_pulse`:
  1. Spatial Canvas & Tasks (`tasks_done / tasks_total`, `canvas_nodes`, `canvas_edges`) -> `/tasks`
  2. Scheduled Research Radar (`research_watches_active`, `research_unread` badge) -> `/topics`
  3. Remote ACP Security Shield (`remote_acp_online / remote_acp_nodes`, cumulative `remote_acp_redactions`) -> `/ai`
  4. Dynamic Engine 7-Day Executions (`automation_runs_7d`) -> `/ai`
- `AgentThreadView` SHALL embed `AgentSessionBar` (opaque popover session switcher, New Session, Delete Session) and offer a 1-click **Save to Canvas** action on every assistant message bubble (creating an undoable sticky `note` on board `default`).
- `FloatingAgentBar` SHALL support direct `/canvas` (dropping the typed note straight onto board `default` with toast + undo) and `/research` (opening `QuickCreateModal('url')` or prefilling a research watch prompt).

#### Scenario: Navigate from Insights Studio Pulse and save an Agent reply to Spatial Canvas

- **WHEN** a creator clicks the Spatial Canvas & Tasks card in `StudioPulseSection` or clicks **Save to Canvas** on an assistant reply in `AgentThreadView`
- **THEN** Insights routes directly to `/tasks`, and **Save to Canvas** creates a sticky `note` card on board `default` registered in global undo (`⌘Z`)
