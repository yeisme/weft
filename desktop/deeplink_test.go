package main

import (
	"errors"
	"strings"
	"testing"
)

func TestParseDeepLinkValidRoutes(t *testing.T) {
	t.Run("open with route asset region", func(t *testing.T) {
		act, err := parseDeepLink("weft://open?route=/library&asset=ast_01ABC&region=reg_99")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if act.Action != DeepLinkOpen || act.AssetID != "ast_01ABC" || act.RegionID != "reg_99" {
			t.Fatalf("unexpected action: %+v", act)
		}
		if act.StudioRoute != "/library?asset=ast_01ABC&region=reg_99" {
			t.Fatalf("StudioRoute=%q", act.StudioRoute)
		}
	})

	t.Run("open defaults to /library", func(t *testing.T) {
		act, err := parseDeepLink("weft://open")
		if err != nil || act.StudioRoute != "/library" {
			t.Fatalf("open default = (%+v, %v)", act, err)
		}
	})

	t.Run("search encodes query", func(t *testing.T) {
		act, err := parseDeepLink("weft://search?q=stage:spark+color:%23a8482a")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if act.Action != DeepLinkSearch || act.Query != "stage:spark color:#a8482a" {
			t.Fatalf("unexpected search action: %+v", act)
		}
		if !strings.HasPrefix(act.StudioRoute, "/library?q=") {
			t.Fatalf("StudioRoute=%q", act.StudioRoute)
		}
	})

	t.Run("capture thought with tags", func(t *testing.T) {
		act, err := parseDeepLink("weft://capture?kind=thought&text=Warm+paper+grid&tags=ui,editorial,ui&title=Layout")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if act.Action != DeepLinkCapture || act.Capture == nil {
			t.Fatalf("unexpected action: %+v", act)
		}
		if act.Capture.Kind != "thought" || act.Capture.Text != "Warm paper grid" || act.Capture.Title != "Layout" {
			t.Fatalf("unexpected capture payload: %+v", act.Capture)
		}
		if len(act.Capture.Tags) != 2 || act.Capture.Tags[0] != "ui" || act.Capture.Tags[1] != "editorial" {
			t.Fatalf("tags=%v, want [ui editorial]", act.Capture.Tags)
		}
	})

	t.Run("capture public https url", func(t *testing.T) {
		act, err := parseDeepLink("weft://capture?kind=url&url=https://eooo.me/lab&tags=inspo/ui")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if act.Capture == nil || act.Capture.Kind != "url" || act.Capture.URL != "https://eooo.me/lab" {
			t.Fatalf("unexpected capture payload: %+v", act.Capture)
		}
	})

	t.Run("pair challenge routes to /sync", func(t *testing.T) {
		act, err := parseDeepLink("weft://pair?challenge=chg_abc12345")
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if act.Action != DeepLinkPair || act.ChallengeID != "chg_abc12345" || act.StudioRoute != "/sync?pair_challenge=chg_abc12345" {
			t.Fatalf("unexpected pair action: %+v", act)
		}
	})

	t.Run("open allows all real Studio routes", func(t *testing.T) {
		for _, r := range []string{"/library", "/search", "/tags", "/tasks", "/topics", "/build", "/monetize", "/share", "/insights", "/ai", "/sync", "/music", "/prototypes", "/playbook"} {
			act, err := parseDeepLink("weft://open?route=" + r)
			if err != nil || act.StudioRoute != r {
				t.Fatalf("route %q => (%+v, %v)", r, act, err)
			}
		}
	})
}

func TestParseDeepLinkRejectsInjectionTraversalAndSSRF(t *testing.T) {
	badURLs := []struct {
		name string
		raw  string
	}{
		{"wrong scheme", "https://open?route=/library"},
		{"javascript scheme", "javascript:alert(1)"},
		{"disallowed action", "weft://admin?route=/library"},
		{"extra path on action", "weft://open/extra?route=/library"},
		{"credentials in deeplink", "weft://user:pass@open?route=/library"},
		{"port in deeplink", "weft://open:8080?route=/library"},
		{"protocol relative route", "weft://open?route=//evil.example/phish"},
		{"route traversal", "weft://open?route=/library/../admin"},
		{"encoded route traversal", "weft://open?route=/library/%2e%2e/secret"},
		{"route non-allowlisted root", "weft://open?route=/api/v1/admin"},
		{"route removed settings root", "weft://open?route=/settings"},
		{"route query smuggling", "weft://open?route=/library?evil=1"},
		{"route backslash", `weft://open?route=/library\evil`},
		{"null byte raw", "weft://search?q=ok\x00bad"},
		{"null byte encoded", "weft://search?q=ok%00bad"},
		{"newline control char in search", "weft://search?q=ok%0Abad"},
		{"invalid asset id", "weft://open?route=/library&asset=../etc/passwd"},
		{"invalid region id", "weft://open?route=/library&region=bad;id"},
		{"pair missing challenge", "weft://pair"},
		{"pair bad challenge", "weft://pair?challenge=../evil"},
		{"capture unsupported kind", "weft://capture?kind=file&url=file:///etc/passwd"},
		{"capture empty thought", "weft://capture?kind=thought&text=%20%20"},
		{"capture ssrf localhost", "weft://capture?kind=url&url=http://localhost:17788/api/v1/admin"},
		{"capture ssrf 127.0.0.1", "weft://capture?kind=url&url=http://127.0.0.1:8080/"},
		{"capture ssrf ipv6 loopback", "weft://capture?kind=url&url=http://[::1]:8080/"},
		{"capture ssrf ipv4-mapped ipv6", "weft://capture?kind=url&url=http://[::ffff:127.0.0.1]/"},
		{"capture ssrf metadata ip", "weft://capture?kind=url&url=http://169.254.169.254/latest/meta-data/"},
		{"capture ssrf rfc1918 10.x", "weft://capture?kind=url&url=http://10.0.0.1/secret"},
		{"capture ssrf rfc1918 192.168", "weft://capture?kind=url&url=http://192.168.1.1/"},
		{"capture ssrf cgnat", "weft://capture?kind=url&url=http://100.64.0.1/"},
		{"capture ssrf decimal ip", "weft://capture?kind=url&url=http://2130706433/"},
		{"capture ssrf hex ip", "weft://capture?kind=url&url=http://0x7f000001/"},
		{"capture ssrf octal ip", "weft://capture?kind=url&url=http://0177.0.0.1/"},
		{"capture ssrf .local", "weft://capture?kind=url&url=https://nas.local/"},
		{"capture ssrf .internal", "weft://capture?kind=url&url=https://metadata.google.internal/"},
		{"capture ssrf bare host", "weft://capture?kind=url&url=http://intranet/"},
		{"capture file scheme", "weft://capture?kind=url&url=file:///etc/passwd"},
		{"capture url with credentials", "weft://capture?kind=url&url=https://user:pass@example.com/"},
		{"capture bad tag", "weft://capture?kind=thought&text=ok&tags=<script>"},
	}

	for _, tc := range badURLs {
		t.Run(tc.name, func(t *testing.T) {
			if act, err := parseDeepLink(tc.raw); err == nil {
				t.Fatalf("expected error for %q, got action=%+v", tc.raw, act)
			} else if !errors.Is(err, errInvalidDeepLink) {
				t.Fatalf("expected errInvalidDeepLink for %q, got %v", tc.raw, err)
			}
		})
	}
}

func TestDeepLinkDispatcherQueuesUntilReady(t *testing.T) {
	d := newDeepLinkDispatcher()
	if err := d.HandleRawURL("weft://search?q=paper"); err != nil {
		t.Fatalf("HandleRawURL queued err: %v", err)
	}
	if err := d.HandleRawURL("weft://evil?x=1"); err == nil {
		t.Fatal("expected invalid deep link rejected even before ready")
	}

	var received []DeepLinkAction
	d.SetHandler(func(act DeepLinkAction) {
		received = append(received, act)
	})
	if len(received) != 1 || received[0].Action != DeepLinkSearch || received[0].Query != "paper" {
		t.Fatalf("flushed actions=%+v, want 1 search(paper)", received)
	}

	if err := d.HandleRawURL("weft://pair?challenge=chg_ready01"); err != nil {
		t.Fatalf("HandleRawURL live err: %v", err)
	}
	if len(received) != 2 || received[1].Action != DeepLinkPair {
		t.Fatalf("live actions=%+v, want pair second", received)
	}
}
