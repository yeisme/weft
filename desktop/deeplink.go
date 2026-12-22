package main

import (
	"errors"
	"fmt"
	"net/netip"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"

	"github.com/egoist/mygo"
)

const (
	weftDeepLinkScheme    = "weft"
	maxDeepLinkLength     = 8192
	maxDeepLinkQueryLen   = 512
	maxDeepLinkTextLen    = 4000
	maxDeepLinkTitleLen   = 200
	maxDeepLinkTags       = 16
	maxQueuedDeepLinks    = 8
)

var (
	errInvalidDeepLink = errors.New("invalid_deeplink")

	safeDeepLinkIDRe  = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$`)
	safePairChalIDRe  = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]{3,63}$`)
	safeRouteSegRe    = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`)
	safeDeepLinkTagRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_:./-]{0,47}$`)

	allowedDeepLinkRouteRoots = map[string]bool{
		"library":    true,
		"search":     true,
		"tags":       true,
		"tasks":      true,
		"topics":     true,
		"build":      true,
		"monetize":   true,
		"share":      true,
		"insights":   true,
		"ai":         true,
		"sync":       true,
		"music":      true,
		"prototypes": true,
		"playbook":   true,
	}

	cgnatPrefix = netip.MustParsePrefix("100.64.0.0/10")

	EventCapsuleDeepLinkCapture = mygo.NewEvent[DeepLinkCapturePayload]("capsule.deeplink_capture")
)

type DeepLinkKind string

const (
	DeepLinkOpen    DeepLinkKind = "open"
	DeepLinkSearch  DeepLinkKind = "search"
	DeepLinkCapture DeepLinkKind = "capture"
	DeepLinkPair    DeepLinkKind = "pair"
)

type DeepLinkCapturePayload struct {
	Kind         string   `json:"kind"` // "thought" | "url"
	Text         string   `json:"text,omitempty"`
	URL          string   `json:"url,omitempty"`
	Title        string   `json:"title,omitempty"`
	Tags         []string `json:"tags,omitempty"`
	CollectionID string   `json:"collection_id,omitempty"`
}

type DeepLinkAction struct {
	Action      DeepLinkKind
	StudioRoute string
	AssetID     string
	RegionID    string
	Query       string
	ChallengeID string
	Capture     *DeepLinkCapturePayload
}

func parseDeepLink(rawURL string) (DeepLinkAction, error) {
	raw := strings.TrimSpace(rawURL)
	if raw == "" || len(raw) > maxDeepLinkLength {
		return DeepLinkAction{}, fmt.Errorf("%w: empty or oversized", errInvalidDeepLink)
	}
	if hasControlChars(raw, false) {
		return DeepLinkAction{}, fmt.Errorf("%w: control characters rejected", errInvalidDeepLink)
	}
	if strings.Contains(strings.ToLower(raw), "%00") {
		return DeepLinkAction{}, fmt.Errorf("%w: encoded null rejected", errInvalidDeepLink)
	}

	u, err := url.Parse(raw)
	if err != nil {
		return DeepLinkAction{}, fmt.Errorf("%w: parse error", errInvalidDeepLink)
	}
	if !strings.EqualFold(u.Scheme, weftDeepLinkScheme) {
		return DeepLinkAction{}, fmt.Errorf("%w: unsupported scheme", errInvalidDeepLink)
	}
	if u.User != nil || u.Opaque != "" || u.Port() != "" {
		return DeepLinkAction{}, fmt.Errorf("%w: credentials, opaque, or port not allowed", errInvalidDeepLink)
	}
	if hasUnsafeURLPath(u) {
		return DeepLinkAction{}, fmt.Errorf("%w: unsafe path", errInvalidDeepLink)
	}
	if u.Path != "" && u.Path != "/" {
		return DeepLinkAction{}, fmt.Errorf("%w: unexpected path on action host", errInvalidDeepLink)
	}

	action := DeepLinkKind(strings.ToLower(strings.TrimSpace(u.Host)))
	q, err := url.ParseQuery(u.RawQuery)
	if err != nil {
		return DeepLinkAction{}, fmt.Errorf("%w: invalid query string", errInvalidDeepLink)
	}
	switch action {
	case DeepLinkOpen:
		return parseOpenDeepLink(q)
	case DeepLinkSearch:
		return parseSearchDeepLink(q)
	case DeepLinkCapture:
		return parseCaptureDeepLink(q)
	case DeepLinkPair:
		return parsePairDeepLink(q)
	default:
		return DeepLinkAction{}, fmt.Errorf("%w: disallowed action %q", errInvalidDeepLink, u.Host)
	}
}

func parseOpenDeepLink(q url.Values) (DeepLinkAction, error) {
	routeParam := strings.TrimSpace(q.Get("route"))
	if routeParam == "" {
		routeParam = "/library"
	}
	cleanRoute, err := sanitizeDeepLinkRoute(routeParam)
	if err != nil {
		return DeepLinkAction{}, err
	}

	params := url.Values{}
	assetID := strings.TrimSpace(q.Get("asset"))
	if assetID != "" {
		if !safeAssetIDRe.MatchString(assetID) {
			return DeepLinkAction{}, fmt.Errorf("%w: invalid asset id", errInvalidDeepLink)
		}
		params.Set("asset", assetID)
	}
	regionID := strings.TrimSpace(q.Get("region"))
	if regionID != "" {
		if !safeDeepLinkIDRe.MatchString(regionID) {
			return DeepLinkAction{}, fmt.Errorf("%w: invalid region id", errInvalidDeepLink)
		}
		params.Set("region", regionID)
	}
	searchQ := strings.TrimSpace(q.Get("q"))
	if searchQ != "" {
		if len(searchQ) > maxDeepLinkQueryLen || hasControlChars(searchQ, false) {
			return DeepLinkAction{}, fmt.Errorf("%w: invalid query", errInvalidDeepLink)
		}
		params.Set("q", searchQ)
	}

	fullRoute := cleanRoute
	if enc := params.Encode(); enc != "" {
		fullRoute += "?" + enc
	}
	return DeepLinkAction{
		Action:      DeepLinkOpen,
		StudioRoute: fullRoute,
		AssetID:     assetID,
		RegionID:    regionID,
		Query:       searchQ,
	}, nil
}

func parseSearchDeepLink(q url.Values) (DeepLinkAction, error) {
	searchQ := strings.TrimSpace(q.Get("q"))
	if len(searchQ) > maxDeepLinkQueryLen || hasControlChars(searchQ, false) {
		return DeepLinkAction{}, fmt.Errorf("%w: invalid search query", errInvalidDeepLink)
	}
	route := "/library"
	if searchQ != "" {
		params := url.Values{}
		params.Set("q", searchQ)
		route += "?" + params.Encode()
	}
	return DeepLinkAction{
		Action:      DeepLinkSearch,
		StudioRoute: route,
		Query:       searchQ,
	}, nil
}

func parseCaptureDeepLink(q url.Values) (DeepLinkAction, error) {
	kind := strings.ToLower(strings.TrimSpace(q.Get("kind")))
	if kind != "thought" && kind != "url" {
		return DeepLinkAction{}, fmt.Errorf("%w: capture kind must be thought or url", errInvalidDeepLink)
	}

	title := strings.TrimSpace(q.Get("title"))
	if len(title) > maxDeepLinkTitleLen || hasControlChars(title, false) {
		return DeepLinkAction{}, fmt.Errorf("%w: invalid capture title", errInvalidDeepLink)
	}

	collectionID := strings.TrimSpace(q.Get("collection_id"))
	if collectionID != "" && !safeDeepLinkIDRe.MatchString(collectionID) {
		return DeepLinkAction{}, fmt.Errorf("%w: invalid collection_id", errInvalidDeepLink)
	}

	tags, err := parseDeepLinkTags(q.Get("tags"))
	if err != nil {
		return DeepLinkAction{}, err
	}

	payload := &DeepLinkCapturePayload{
		Kind:         kind,
		Title:        title,
		Tags:         tags,
		CollectionID: collectionID,
	}

	if kind == "thought" {
		text := strings.TrimSpace(q.Get("text"))
		if text == "" || len(text) > maxDeepLinkTextLen || hasControlChars(text, true) {
			return DeepLinkAction{}, fmt.Errorf("%w: invalid thought text", errInvalidDeepLink)
		}
		payload.Text = text
	} else {
		cleanURL, err := validatePublicCaptureURL(q.Get("url"))
		if err != nil {
			return DeepLinkAction{}, err
		}
		payload.URL = cleanURL
	}

	return DeepLinkAction{
		Action:  DeepLinkCapture,
		Capture: payload,
	}, nil
}

func parsePairDeepLink(q url.Values) (DeepLinkAction, error) {
	challenge := strings.TrimSpace(q.Get("challenge"))
	if !safePairChalIDRe.MatchString(challenge) {
		return DeepLinkAction{}, fmt.Errorf("%w: invalid pair challenge", errInvalidDeepLink)
	}
	params := url.Values{}
	params.Set("pair_challenge", challenge)
	return DeepLinkAction{
		Action:      DeepLinkPair,
		ChallengeID: challenge,
		StudioRoute: "/sync?" + params.Encode(),
	}, nil
}

func sanitizeDeepLinkRoute(raw string) (string, error) {
	r := strings.TrimSpace(raw)
	if r == "" {
		return "/library", nil
	}
	if len(r) > 256 || !strings.HasPrefix(r, "/") || strings.HasPrefix(r, "//") || hasControlChars(r, false) {
		return "", fmt.Errorf("%w: invalid route", errInvalidDeepLink)
	}
	if strings.ContainsAny(r, `\?#`) {
		return "", fmt.Errorf("%w: route must be a clean path", errInvalidDeepLink)
	}
	lower := strings.ToLower(r)
	if strings.Contains(lower, "%2e") || strings.Contains(lower, "%2f") || strings.Contains(lower, "%5c") || strings.Contains(lower, "%00") {
		return "", fmt.Errorf("%w: encoded traversal rejected", errInvalidDeepLink)
	}
	if r == "/" {
		return "/", nil
	}
	trimmed := strings.Trim(r, "/")
	if trimmed == "" {
		return "/", nil
	}
	segs := strings.Split(trimmed, "/")
	if len(segs) > 4 {
		return "", fmt.Errorf("%w: route too deep", errInvalidDeepLink)
	}
	root := strings.ToLower(segs[0])
	if !allowedDeepLinkRouteRoots[root] {
		return "", fmt.Errorf("%w: route root %q not allowlisted", errInvalidDeepLink, segs[0])
	}
	for _, seg := range segs {
		if seg == "" || seg == "." || seg == ".." || !safeRouteSegRe.MatchString(seg) {
			return "", fmt.Errorf("%w: invalid route segment", errInvalidDeepLink)
		}
	}
	return "/" + strings.Join(segs, "/"), nil
}

func parseDeepLinkTags(raw string) ([]string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, nil
	}
	parts := strings.Split(trimmed, ",")
	if len(parts) > maxDeepLinkTags {
		return nil, fmt.Errorf("%w: too many tags", errInvalidDeepLink)
	}
	out := make([]string, 0, len(parts))
	seen := make(map[string]bool, len(parts))
	for _, p := range parts {
		tag := strings.TrimSpace(p)
		if tag == "" {
			continue
		}
		if !safeDeepLinkTagRe.MatchString(tag) {
			return nil, fmt.Errorf("%w: invalid tag %q", errInvalidDeepLink, tag)
		}
		key := strings.ToLower(tag)
		if !seen[key] {
			seen[key] = true
			out = append(out, tag)
		}
	}
	return out, nil
}

// validatePublicCaptureURL enforces strict HTTP(S)-only and anti-SSRF host rules
// so untrusted weft://capture links cannot target loopback, LAN, or metadata IPs.
func validatePublicCaptureURL(raw string) (string, error) {
	s := strings.TrimSpace(raw)
	if s == "" || len(s) > 2048 || hasControlChars(s, false) {
		return "", fmt.Errorf("%w: invalid capture url", errInvalidDeepLink)
	}
	u, err := url.Parse(s)
	if err != nil || u.User != nil || u.Opaque != "" {
		return "", fmt.Errorf("%w: invalid capture url", errInvalidDeepLink)
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "https" && scheme != "http" {
		return "", fmt.Errorf("%w: capture url must use http or https", errInvalidDeepLink)
	}
	host := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(u.Hostname()), "."))
	if host == "" {
		return "", fmt.Errorf("%w: missing capture url host", errInvalidDeepLink)
	}
	if isForbiddenSSRFHost(host) {
		return "", fmt.Errorf("%w: private or local capture url blocked", errInvalidDeepLink)
	}
	return u.String(), nil
}

func isForbiddenSSRFHost(host string) bool {
	if host == "localhost" ||
		strings.HasSuffix(host, ".localhost") ||
		strings.HasSuffix(host, ".local") ||
		strings.HasSuffix(host, ".internal") ||
		strings.HasSuffix(host, ".home.arpa") ||
		host == "metadata.google.internal" {
		return true
	}

	if addr, err := netip.ParseAddr(host); err == nil {
		addr = addr.Unmap()
		if addr.IsLoopback() ||
			addr.IsPrivate() ||
			addr.IsLinkLocalUnicast() ||
			addr.IsLinkLocalMulticast() ||
			addr.IsMulticast() ||
			addr.IsUnspecified() ||
			cgnatPrefix.Contains(addr) {
			return true
		}
		return false
	}

	// Reject obfuscated single-integer, hex, or octal IPv4 literals (e.g. 2130706433, 0x7f000001, 0177.0.0.1).
	if isNumericOrObfuscatedHost(host) {
		return true
	}

	// Require a public dotted domain (reject bare intranet hostnames like "intranet" or "metadata").
	return !strings.Contains(host, ".")
}

func isNumericOrObfuscatedHost(host string) bool {
	if strings.HasPrefix(host, "0x") || strings.HasPrefix(host, "0X") {
		if _, err := strconv.ParseUint(host[2:], 16, 64); err == nil {
			return true
		}
	}
	if _, err := strconv.ParseUint(host, 10, 64); err == nil {
		return true
	}
	parts := strings.Split(host, ".")
	if len(parts) >= 2 && len(parts) <= 4 {
		allNumeric := true
		for _, p := range parts {
			if p == "" {
				allNumeric = false
				break
			}
			if _, err := strconv.ParseUint(p, 0, 32); err != nil {
				allNumeric = false
				break
			}
		}
		if allNumeric {
			return true
		}
	}
	return false
}

func hasControlChars(s string, allowNewlineTab bool) bool {
	for _, r := range s {
		if r == 0x7f {
			return true
		}
		if r < 0x20 {
			if allowNewlineTab && (r == '\n' || r == '\t') {
				continue
			}
			return true
		}
	}
	return false
}

// deepLinkDispatcher buffers deep links arriving during cold launch before windows
// are ready and replays them in order once setHandler is invoked.
type deepLinkDispatcher struct {
	mu      sync.Mutex
	handler func(DeepLinkAction)
	queued  []DeepLinkAction
}

func newDeepLinkDispatcher() *deepLinkDispatcher {
	return &deepLinkDispatcher{}
}

func (d *deepLinkDispatcher) HandleRawURL(rawURL string) error {
	act, err := parseDeepLink(rawURL)
	if err != nil {
		return err
	}
	d.mu.Lock()
	h := d.handler
	if h == nil {
		if len(d.queued) < maxQueuedDeepLinks {
			d.queued = append(d.queued, act)
		}
		d.mu.Unlock()
		return nil
	}
	d.mu.Unlock()
	h(act)
	return nil
}

func (d *deepLinkDispatcher) SetHandler(fn func(DeepLinkAction)) {
	d.mu.Lock()
	d.handler = fn
	pending := d.queued
	d.queued = nil
	d.mu.Unlock()
	if fn == nil {
		return
	}
	for _, act := range pending {
		fn(act)
	}
}
