package httpapi

import "net/http"

const activeMediaCSP = "sandbox allow-scripts; default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'"

func setMediaSecurity(w http.ResponseWriter, m string) {
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if m == "text/html" || m == "image/svg+xml" {
		w.Header().Set("Content-Security-Policy", activeMediaCSP)
	}
}
