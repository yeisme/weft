package main

import (
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"errors"
	"fmt"
	"log"
	"net/url"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/plugins/updater"
)

const (
	defaultUpdaterCheckInterval = 24 * time.Hour
	defaultRestartGuardTimeout  = 1500 * time.Millisecond
)

// UpdaterConfig captures validated signed-update policy for Weft Desktop.
// Feeds MUST use HTTPS and updates MUST be verified with a 32-byte Ed25519 public key.
type UpdaterConfig struct {
	FeedURL                string
	PublicKey              string
	CurrentVersion         string
	Language               string
	CheckInterval          time.Duration
	DisableAutomaticChecks bool
}

// RestartGuard gates updater auto-relaunch so active daemon jobs or unsaved
// Studio drafts are never silently interrupted.
type RestartGuard struct {
	// ActiveJobs queries the active daemon job count (e.g. via /api/v1/health).
	// A non-zero count or probe error fails closed and blocks restart.
	ActiveJobs func(ctx context.Context) (int, error)
	// HasUnsavedDrafts reports whether Studio currently holds unsaved draft edits.
	HasUnsavedDrafts func() bool
	// Timeout bounds the ActiveJobs health probe (defaults to 1500ms).
	Timeout time.Duration

	unsavedFlag atomic.Bool
}

// SetUnsavedDrafts updates the in-process unsaved-draft flag consulted by CanRestart.
func (g *RestartGuard) SetUnsavedDrafts(dirty bool) {
	if g == nil {
		return
	}
	g.unsavedFlag.Store(dirty)
}

// CanRestart reports whether it is safe to relaunch the desktop host for an update.
// It fails closed (returns false) whenever:
//   - daemon reports active_jobs > 0 (or the active-jobs check fails), OR
//   - Studio reports unsaved drafts.
func (g *RestartGuard) CanRestart() bool {
	if g == nil {
		return false
	}
	if g.unsavedFlag.Load() {
		return false
	}
	if g.HasUnsavedDrafts != nil && g.HasUnsavedDrafts() {
		return false
	}
	if g.ActiveJobs != nil {
		timeout := g.Timeout
		if timeout <= 0 {
			timeout = defaultRestartGuardTimeout
		}
		ctx, cancel := context.WithTimeout(context.Background(), timeout)
		defer cancel()
		active, err := g.ActiveJobs(ctx)
		if err != nil || active > 0 {
			return false
		}
	}
	return true
}

// TryRelaunch invokes relaunch only when CanRestart permits a safe restart.
func (g *RestartGuard) TryRelaunch(relaunch func()) bool {
	if !g.CanRestart() {
		return false
	}
	if relaunch != nil {
		relaunch()
	}
	return true
}

// updaterController wraps MyGo's Sparkle-style updater plugin with Weft's
// restart guard, language normalization, and application menu wiring.
type updaterController struct {
	opts            updater.Options
	guard           *RestartGuard
	updateRelaunch  atomic.Bool
}

// configureUpdater initializes the MyGo plugins/updater integration and registers
// it with mygo.Use before App.Run. It also attaches a fail-closed restart guard
// backed by the live daemon health probe (active_jobs) and unsaved draft state.
func configureUpdater(cfg desktopConfig, handler *appHandler, getenv func(string) string) *updaterController {
	if getenv == nil {
		getenv = func(string) string { return "" }
	}
	guard := &RestartGuard{
		Timeout: defaultRestartGuardTimeout,
		ActiveJobs: func(ctx context.Context) (int, error) {
			if handler == nil {
				return 0, nil
			}
			_, cli := handler.snapshot()
			if cli == nil {
				return 0, nil
			}
			h, err := cli.Health(ctx)
			if err != nil {
				return 0, err
			}
			return h.ActiveJobs, nil
		},
	}

	// Validate optional env-configured feed/key eagerly for operator diagnostics.
	if feed := strings.TrimSpace(getenv("WEFT_UPDATE_URL")); feed != "" {
		if err := ValidateUpdaterConfig(UpdaterConfig{
			FeedURL:        feed,
			PublicKey:      strings.TrimSpace(getenv("WEFT_UPDATE_PUBLIC_KEY")),
			CurrentVersion: appVersion,
		}); err != nil {
			log.Printf("updater config rejected: %v", err)
		}
	}

	disableAuto := cfg.dev || strings.EqualFold(strings.TrimSpace(getenv("WEFT_UPDATER_DISABLE_AUTO")), "1") ||
		strings.EqualFold(strings.TrimSpace(getenv("WEFT_UPDATER_DISABLE_AUTO")), "true")
	opts := buildUpdaterOptions(resolveUpdaterLanguage(getenv), disableAuto)
	ctrl := &updaterController{
		opts:  opts,
		guard: guard,
	}

	mygo.Use(updater.New(opts))
	mygo.App.OnBeforeQuit(func(e *mygo.QuitEvent) {
		if e == nil {
			return
		}
		if ctrl.updateRelaunch.Load() && !ctrl.guard.CanRestart() {
			e.PreventDefault()
		}
	})
	return ctrl
}

// buildAppMenu constructs the application menu including the updater's
// "Check for Updates…" / "检查更新…" entry right after About.
func (c *updaterController) buildAppMenu() *mygo.Menu {
	return buildWeftAppMenu(updater.MenuItem())
}

func buildWeftAppMenu(checkUpdatesItem *mygo.MenuItem) *mygo.Menu {
	appItems := []*mygo.MenuItem{
		{Role: mygo.RoleAbout},
	}
	if checkUpdatesItem != nil {
		appItems = append(appItems, checkUpdatesItem)
	}
	appItems = append(appItems,
		mygo.Separator(),
		&mygo.MenuItem{Role: mygo.RoleHide},
		&mygo.MenuItem{Role: mygo.RoleHideOthers},
		&mygo.MenuItem{Role: mygo.RoleUnhide},
		mygo.Separator(),
		&mygo.MenuItem{Role: mygo.RoleQuit},
	)
	return mygo.NewMenu([]*mygo.MenuItem{
		{Label: "Weft", Submenu: appItems},
		{Role: mygo.RoleEditMenu},
		{Role: mygo.RoleViewMenu},
		{Role: mygo.RoleWindowMenu},
	})
}

func resolveUpdaterLanguage(getenv func(string) string) string {
	if getenv == nil {
		return ""
	}
	for _, key := range []string{"WEFT_LANG", "WEFT_LOCALE"} {
		if raw := strings.TrimSpace(getenv(key)); raw != "" {
			return normalizeUpdaterLanguage(raw)
		}
	}
	return ""
}

// normalizeUpdaterLanguage maps zh-CN/zh_CN/zh-Hans and en/* to MyGo updater BCP-47 tags.
func normalizeUpdaterLanguage(raw string) string {
	norm := strings.ToLower(strings.ReplaceAll(strings.TrimSpace(raw), "_", "-"))
	switch {
	case norm == "":
		return ""
	case norm == "zh" || norm == "zh-cn" || norm == "zh-hans" || strings.HasPrefix(norm, "zh-hans-") || strings.HasPrefix(norm, "zh-cn-"):
		return "zh-Hans"
	case norm == "zh-tw" || norm == "zh-hk" || norm == "zh-hant" || strings.HasPrefix(norm, "zh-hant-"):
		return "zh-Hant"
	case norm == "en" || strings.HasPrefix(norm, "en-"):
		return "en"
	default:
		return strings.TrimSpace(raw)
	}
}

func buildUpdaterOptions(lang string, disableAuto bool) updater.Options {
	return updater.Options{
		Interval:               defaultUpdaterCheckInterval,
		DisableAutomaticChecks: disableAuto,
		Icon:                   weftTrayIconPNG(),
		Language:               normalizeUpdaterLanguage(lang),
		Strings: map[string]updater.Strings{
			"en": {
				MenuItem: "Check for Updates…",
			},
			"zh-Hans": {
				MenuItem: "检查更新…",
			},
		},
	}
}

// ValidateUpdaterConfig enforces strict security invariants on updater feeds and keys:
//   - FeedURL MUST be a valid https:// URL with a host and no embedded credentials.
//   - PublicKey MUST decode from base64 to an exact 32-byte Ed25519 public key.
//   - CurrentVersion (when set) MUST be a valid semantic version.
func ValidateUpdaterConfig(cfg UpdaterConfig) error {
	if err := validateHTTPSURL(cfg.FeedURL, "feed URL"); err != nil {
		return err
	}
	if _, err := ParseEd25519PublicKey(cfg.PublicKey); err != nil {
		return err
	}
	if strings.TrimSpace(cfg.CurrentVersion) != "" {
		if _, err := parseUpdaterSemver(cfg.CurrentVersion); err != nil {
			return fmt.Errorf("invalid current version: %w", err)
		}
	}
	return nil
}

// ValidateCandidateUpdate verifies that an advertised release uses HTTPS and is
// strictly newer than currentVersion (downgrades and same-version replays are refused).
func ValidateCandidateUpdate(currentVersion, candidateVersion, downloadURL string) error {
	if err := validateHTTPSURL(downloadURL, "download URL"); err != nil {
		return err
	}
	cmp, err := compareUpdaterSemver(candidateVersion, currentVersion)
	if err != nil {
		return err
	}
	if cmp <= 0 {
		return fmt.Errorf("refusing update from %s to %s: downgrade or equal version is forbidden", currentVersion, candidateVersion)
	}
	return nil
}

// ParseEd25519PublicKey decodes a base64-encoded 32-byte Ed25519 public key
// (matching `mygo keygen` and mygo/internal/update.ParsePublicKey).
func ParseEd25519PublicKey(raw string) (ed25519.PublicKey, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, errors.New("updater Ed25519 public key is required")
	}
	decoded, err := base64.StdEncoding.DecodeString(trimmed)
	if err != nil || len(decoded) != ed25519.PublicKeySize {
		return nil, errors.New("updater public key must be a base64-encoded 32-byte Ed25519 key")
	}
	return ed25519.PublicKey(decoded), nil
}

// VerifyEd25519DigestSignature verifies a base64 Ed25519 signature over a digest.
func VerifyEd25519DigestSignature(pubKeyB64 string, digest []byte, sigB64 string) error {
	pub, err := ParseEd25519PublicKey(pubKeyB64)
	if err != nil {
		return err
	}
	sig, err := base64.StdEncoding.DecodeString(strings.TrimSpace(sigB64))
	if err != nil || len(sig) != ed25519.SignatureSize {
		return errors.New("invalid Ed25519 update signature encoding")
	}
	if !ed25519.Verify(pub, digest, sig) {
		return errors.New("Ed25519 update signature verification failed")
	}
	return nil
}

func validateHTTPSURL(raw, label string) error {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return fmt.Errorf("updater %s is required", label)
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return fmt.Errorf("invalid updater %s: %w", label, err)
	}
	if !strings.EqualFold(u.Scheme, "https") {
		return fmt.Errorf("updater %s must use https (got %q)", label, u.Scheme)
	}
	if u.Hostname() == "" || u.User != nil || u.Opaque != "" || u.Fragment != "" {
		return fmt.Errorf("updater %s must have a valid host without credentials or fragments", label)
	}
	return nil
}

type updaterSemver struct {
	major int
	minor int
	patch int
	pre   string
}

func parseUpdaterSemver(raw string) (updaterSemver, error) {
	s := strings.TrimPrefix(strings.TrimSpace(raw), "v")
	if s == "" {
		return updaterSemver{}, errors.New("version is empty")
	}
	// Strip build metadata (+...) per SemVer 2.0.0.
	if plus := strings.IndexByte(s, '+'); plus >= 0 {
		s = s[:plus]
	}
	core := s
	pre := ""
	if dash := strings.IndexByte(s, '-'); dash >= 0 {
		core = s[:dash]
		pre = s[dash+1:]
	}
	parts := strings.Split(core, ".")
	if len(parts) < 2 || len(parts) > 3 {
		return updaterSemver{}, fmt.Errorf("invalid semver %q", raw)
	}
	maj, err := strconv.Atoi(parts[0])
	if err != nil || maj < 0 {
		return updaterSemver{}, fmt.Errorf("invalid major version in %q", raw)
	}
	min, err := strconv.Atoi(parts[1])
	if err != nil || min < 0 {
		return updaterSemver{}, fmt.Errorf("invalid minor version in %q", raw)
	}
	pat := 0
	if len(parts) == 3 {
		pat, err = strconv.Atoi(parts[2])
		if err != nil || pat < 0 {
			return updaterSemver{}, fmt.Errorf("invalid patch version in %q", raw)
		}
	}
	return updaterSemver{major: maj, minor: min, patch: pat, pre: pre}, nil
}

func compareUpdaterSemver(aRaw, bRaw string) (int, error) {
	a, err := parseUpdaterSemver(aRaw)
	if err != nil {
		return 0, err
	}
	b, err := parseUpdaterSemver(bRaw)
	if err != nil {
		return 0, err
	}
	if a.major != b.major {
		return cmpUpdaterInt(a.major, b.major), nil
	}
	if a.minor != b.minor {
		return cmpUpdaterInt(a.minor, b.minor), nil
	}
	if a.patch != b.patch {
		return cmpUpdaterInt(a.patch, b.patch), nil
	}
	if a.pre == b.pre {
		return 0, nil
	}
	// Release version > prerelease version.
	if a.pre == "" {
		return 1, nil
	}
	if b.pre == "" {
		return -1, nil
	}
	ap := strings.Split(a.pre, ".")
	bp := strings.Split(b.pre, ".")
	for i := 0; i < len(ap) && i < len(bp); i++ {
		if ap[i] == bp[i] {
			continue
		}
		ai, aErr := strconv.Atoi(ap[i])
		bi, bErr := strconv.Atoi(bp[i])
		switch {
		case aErr == nil && bErr == nil:
			return cmpUpdaterInt(ai, bi), nil
		case aErr == nil:
			return -1, nil
		case bErr == nil:
			return 1, nil
		default:
			if ap[i] < bp[i] {
				return -1, nil
			}
			return 1, nil
		}
	}
	return cmpUpdaterInt(len(ap), len(bp)), nil
}

func cmpUpdaterInt(a, b int) int {
	if a < b {
		return -1
	}
	if a > b {
		return 1
	}
	return 0
}
