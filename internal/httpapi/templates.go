package httpapi

import (
	"net/http"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/templates"
	"github.com/yeisme/weft/internal/vault/store"
)

func (s *Server) templates(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	ctx := r.Context()
	id := r.PathValue("id")
	if r.Method == "DELETE" {
		studioResult(w, map[string]bool{"deleted": true}, st.DeleteTemplate(ctx, id))
		return
	}
	if strings.HasSuffix(r.URL.Path, "/undo") {
		studioResult(w, map[string]bool{"undone": true}, st.UndoTemplate(ctx, id))
		return
	}
	var in struct {
		domain.WorkspaceTemplate
		Board   string `json:"board_id"`
		Project string `json:"project_id"`
		Topic   string `json:"topic_id"`
	}
	if r.Method == "POST" {
		if (id == "" || r.ContentLength != 0) && !decodeOrErr(w, r, &in) {
			return
		}
		if id == "" {
			v, err := st.CaptureTemplate(ctx, in.WorkspaceTemplate, in.Board, in.Project, in.Topic)
			studioResult(w, v, err)
			return
		}
	}
	packs, err := s.ensurePluginMgr().Packs().LoadTemplates()
	if err != nil {
		WriteError(w, err)
		return
	}
	users, err := st.UserTemplates(ctx)
	if err != nil {
		WriteError(w, err)
		return
	}
	q := r.URL.Query()
	items := []domain.WorkspaceTemplate{}
	for _, t := range append(templates.Library(packs), users...) {
		if !store.ValidTemplate(t) {
			continue
		}
		if id != "" && id == t.ID {
			result, err := st.Instantiate(ctx, t, in.Title)
			studioResult(w, result, err)
			return
		}
		if k := q.Get("kind"); k != "" && k != string(t.Kind) {
			continue
		}
		if l := q.Get("locale"); l != "" && t.Locale != "" && l != t.Locale {
			continue
		}
		if matchesText(q.Get("q"), append([]string{t.Title, t.Summary}, t.Tags...)) {
			items = append(items, t)
		}
	}
	if id != "" {
		WriteError(w, domain.NewError(domain.ErrNotFound, "template not found"))
		return
	}
	WriteJSON(w, 200, map[string]any{"items": items, "total": len(items)})
}
