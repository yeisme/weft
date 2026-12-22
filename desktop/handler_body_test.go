package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAPIProxyMyGoBody(t *testing.T) {
	for _, tc := range []struct{ name, method, path, contentType, body string }{
		{"prompt", "POST", "/api/v1/agent/sessions/s1:prompt", "application/json", `{"prompt":"你好"}`},
		{"patch", "PATCH", "/api/v1/assets/a1", "application/json", `{"title":"updated"}`},
		{"upload", "POST", "/api/v1/assets", "multipart/form-data; boundary=b", "--b\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.bin\"\r\n\r\n\x00\xff\r\n--b--\r\n"},
		{"empty", "POST", "/api/v1/empty", "", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != tc.method || r.URL.Path != tc.path || r.Header.Get("Content-Type") != tc.contentType {
					t.Errorf("unexpected upstream request %s %s %q", r.Method, r.URL.Path, r.Header.Get("Content-Type"))
				}
				if _, err := io.Copy(w, r.Body); err != nil {
					t.Error(err)
				}
			}))
			defer upstream.Close()
			h := newAppHandler(nil, upstream.URL, "test-token")
			// MyGo supplies a ReadCloser but leaves ContentLength at zero when WebKit omits the header.
			req := httptest.NewRequest(tc.method, "mygo://localhost"+tc.path, nil)
			req.Body = io.NopCloser(strings.NewReader(tc.body))
			req.Header.Set("Content-Type", tc.contentType)
			w := httptest.NewRecorder()
			h.ServeHTTP(w, req)
			if w.Code != http.StatusOK || w.Body.String() != tc.body {
				t.Fatalf("upstream echo %d %q, want 200 %q", w.Code, w.Body.String(), tc.body)
			}
		})
	}
}
