package httpapi

import (
	"net/http"

	"github.com/yeisme/weft/internal/domain"
)

// handleVaultSummary answers what lies in the place the parameters describe, from the index, without touching the
// database. It takes the filters of GET /vault/assets, deep included.
func (s *Server) handleVaultSummary(w http.ResponseWriter, r *http.Request) {
	if s.index == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault index unavailable", nil)
		return
	}
	req := assetFilter(r.URL.Query())
	req.Limit, req.Cursor, req.Sort = 0, "", "" // the whole place, whatever the page
	WriteJSON(w, http.StatusOK, s.index.Summarize(req))
}
