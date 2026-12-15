package httpapi

import "net/http"

// registerShareRoutes is the Phase 0 HTTP seam. Lane B fills the handlers
// after the share contract and Lane A ledger are available.
func (s *Server) registerShareRoutes() {
	_ = s
}

func shareExportStub(w http.ResponseWriter, _ *http.Request) {
	http.Error(w, "share export is not implemented", http.StatusNotImplemented)
}
