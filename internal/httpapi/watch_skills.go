package httpapi

import (
	"net/http"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

func (s *Server) watchSkills(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	ctx := r.Context()
	id := r.PathValue("id")
	if r.Method == "DELETE" {
		studioResult(w, map[string]bool{"deleted": true}, st.DeleteWatchSkill(ctx, id))
		return
	}
	items, err := st.WatchSkills(ctx)
	if err != nil {
		WriteError(w, err)
		return
	}
	if r.Method == "GET" {
		WriteJSON(w, 200, map[string]any{"items": items})
		return
	}
	var b domain.WatchSkillBinding
	if id != "" {
		for _, item := range items {
			if item.ID == id {
				b = item
				break
			}
		}
		if b.ID == "" {
			WriteError(w, domain.NewError(domain.ErrNotFound, "binding not found"))
			return
		}
	}
	if strings.HasSuffix(r.URL.Path, "/dry-run") {
		v, err := st.PreviewSkill(ctx, b, nil)
		studioResult(w, v, err)
		return
	}
	if !decodeOrErr(w, r, &b) {
		return
	}
	b.ID = id
	v, err := st.SaveWatchSkill(ctx, b)
	studioResult(w, v, err)
}
