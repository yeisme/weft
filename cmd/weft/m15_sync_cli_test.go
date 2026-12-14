package main

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"
)

func TestM15SyncCLIAndDoctor(t *testing.T) {
	t.Setenv("WEFT_DATA", t.TempDir())
	cmd := func(args ...string) map[string]any {
		t.Helper()
		var out, err bytes.Buffer
		if run(t.Context(), args, &out, &err) != 0 {
			t.Fatal(args, err.String())
		}
		var v map[string]any
		if json.Unmarshal(out.Bytes(), &v) != nil {
			t.Fatal(out.String())
		}
		return v
	}
	v := cmd("sync", "status", "--json", "--no-daemon")
	if v["mode"] != "embedded" || v["device_id"] == "" || v["lan_sync_enabled"] != false {
		t.Fatal(v)
	}
	pair := cmd("sync", "pair", "--no-daemon", "--json", "--public-url", "https://example.test")
	if code, ok := pair["pair_code"].(string); !ok || len(code) != 6 {
		t.Fatal("invalid pairing code")
	}
	cs := cmd("sync", "conflicts", "--json", "--no-daemon")
	if cs["open_count"] != float64(0) {
		t.Fatal(cs)
	}
	doc := cmd("doctor", "--json")
	if doc["schema_version"] != float64(12) || doc["runtime_mode"] != "embedded" || doc["sync_peers"] != float64(0) {
		t.Fatal(doc)
	}
	var out, err bytes.Buffer
	if run(t.Context(), []string{"sync", "now", "--json", "--no-daemon"}, &out, &err) != 0 || strings.TrimSpace(out.String()) != "[]" {
		t.Fatal(out.String(), err.String())
	}
}
