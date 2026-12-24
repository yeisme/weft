package httpapi

import (
	"net/http"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) requireWritable(w http.ResponseWriter) bool {
	if s.vaultSvc != nil && s.vaultSvc.ReadOnly() {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault is running in read-only mode; leader daemon required for mutations", nil)
		return false
	}
	return true
}

func (s *Server) enrichTrackCoverURL(r *http.Request, tr *apitypes.AudioTrackDTO) {
	if tr.CoverURL != "" || s.vaultSvc == nil || s.vaultSvc.CAS() == nil {
		return
	}
	asset, err := s.vaultSvc.GetAsset(r.Context(), tr.AssetID)
	if err != nil || asset.BlobSHA256 == "" {
		return
	}
	if f, _, _, openErr := s.vaultSvc.CAS().OpenDerived(asset.BlobSHA256, "thumb256"); openErr == nil {
		_ = f.Close()
		tr.CoverURL = store.DerivedURL(tr.AssetID, "thumb256")
	}
}

func (s *Server) handleAudioLibrary(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	lib, err := st.ListAudioLibrary(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	trackCovers := make(map[string]string, len(lib.Tracks))
	for i := range lib.Tracks {
		s.enrichTrackCoverURL(r, &lib.Tracks[i])
		if lib.Tracks[i].CoverURL != "" {
			trackCovers[lib.Tracks[i].AssetID] = lib.Tracks[i].CoverURL
		}
	}
	for i := range lib.Albums {
		if lib.Albums[i].CoverURL == "" {
			for _, tid := range lib.Albums[i].TrackIDs {
				if c := trackCovers[tid]; c != "" {
					lib.Albums[i].CoverURL = c
					break
				}
			}
		}
	}
	for i := range lib.Artists {
		if lib.Artists[i].CoverURL == "" {
			for _, tid := range lib.Artists[i].TrackIDs {
				if c := trackCovers[tid]; c != "" {
					lib.Artists[i].CoverURL = c
					break
				}
			}
		}
	}
	for i := range lib.Playlists {
		if lib.Playlists[i].CoverURL == "" {
			for _, tid := range lib.Playlists[i].TrackIDs {
				if c := trackCovers[tid]; c != "" {
					lib.Playlists[i].CoverURL = c
					break
				}
			}
		}
	}
	WriteJSON(w, http.StatusOK, lib)
}

func (s *Server) handlePatchAudioTrack(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.PatchAudioTrackRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	tr, err := st.PatchAudioTrack(r.Context(), r.PathValue("asset_id"), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.enrichTrackCoverURL(r, &tr)
	s.publishEvent(r.Context(), domain.EventAudioUpdated, map[string]string{"op": "track_updated", "asset_id": tr.AssetID})
	WriteJSON(w, http.StatusOK, tr)
}

func (s *Server) handleAudioTrackAction(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	assetID, action, hasColon := strings.Cut(r.PathValue("asset_id"), ":")
	if !hasColon || strings.TrimSpace(assetID) == "" || action != "play" {
		writeErrorCode(w, domain.ErrNotFound, "unknown audio track action", nil)
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.RecordTrackPlayRequest
	_ = decodeJSONBody(r, &req)
	tr, err := st.RecordAudioTrackPlay(r.Context(), assetID, req)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.enrichTrackCoverURL(r, &tr)
	s.publishEvent(r.Context(), domain.EventAudioUpdated, map[string]string{"op": "track_played", "asset_id": tr.AssetID})
	WriteJSON(w, http.StatusOK, tr)
}

func (s *Server) handleListAudioPlaylists(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	pls, err := st.ListAudioPlaylists(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{"items": pls})
}

func (s *Server) handleCreateAudioPlaylist(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.CreateAudioPlaylistRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	pl, err := st.CreateAudioPlaylist(r.Context(), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventAudioUpdated, map[string]string{"op": "playlist_created", "id": pl.ID})
	WriteJSON(w, http.StatusCreated, pl)
}

func (s *Server) handlePatchAudioPlaylist(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.PatchAudioPlaylistRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	pl, err := st.PatchAudioPlaylist(r.Context(), r.PathValue("id"), req)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventAudioUpdated, map[string]string{"op": "playlist_updated", "id": pl.ID})
	WriteJSON(w, http.StatusOK, pl)
}

func (s *Server) handleDeleteAudioPlaylist(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if err := st.DeleteAudioPlaylist(r.Context(), id); err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventAudioUpdated, map[string]string{"op": "playlist_deleted", "id": id})
	WriteJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

func (s *Server) handleReplacePlaylistItems(w http.ResponseWriter, r *http.Request) {
	if !s.requireWritable(w) {
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.ReplacePlaylistItemsRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	pl, err := st.ReplaceAudioPlaylistItems(r.Context(), r.PathValue("id"), req.TrackIDs)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventAudioUpdated, map[string]string{"op": "playlist_items_updated", "id": pl.ID})
	WriteJSON(w, http.StatusOK, pl)
}
