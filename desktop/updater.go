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

type UpdaterConfig struct {
	FeedURL, PublicKey, CurrentVersion, Language string
	CheckInterval                                time.Duration
	DisableAutomaticChecks                       bool
}

type RestartGuard struct {
	ActiveJobs       func(ctx context.Context) (int, error)
	HasUnsavedDrafts func() bool
	Timeout          time.Duration
	unsavedFlag      atomic.Bool
}

func (g *RestartGuard) SetUnsavedDrafts(dirty bool) {
	if g != nil {
		g.unsavedFlag.Store(dirty)
	}
}

func (g *RestartGuard) CanRestart() bool {
	if g == nil || g.unsavedFlag.Load() || (g.HasUnsavedDrafts != nil && g.HasUnsavedDrafts()) {
		return false
	}
	if g.ActiveJobs != nil {
		timeout := g.Timeout
		if timeout <= 0 {
			timeout = defaultRestartGuardTimeout
		}
		ctx, cancel := context.WithTimeout(context.Background(), timeout)
		defer cancel()
		if active, err := g.ActiveJobs(ctx); err != nil || active > 0 {
			return false
		}
	}
	return true
}

func (g *RestartGuard) TryRelaunch(relaunch func()) bool {
	if !g.CanRestart() {
		return false
	}
	if relaunch != nil {
		relaunch()
	}
	return true
}

type updaterController struct {
	opts           updater.Options
	guard          *RestartGuard
	updateRelaunch atomic.Bool
}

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
			return h.ActiveJobs, err
		},
	}
	if feed := strings.TrimSpace(getenv("WEFT_UPDATE_URL")); feed != "" {
		if err := ValidateUpdaterConfig(UpdaterConfig{FeedURL: feed, PublicKey: strings.TrimSpace(getenv("WEFT_UPDATE_PUBLIC_KEY")), CurrentVersion: appVersion}); err != nil {
			log.Printf("updater config rejected: %v", err)
		}
	}
	rawDis := strings.TrimSpace(getenv("WEFT_UPDATER_DISABLE_AUTO"))
	opts := buildUpdaterOptions(resolveUpdaterLanguage(getenv), cfg.dev || strings.EqualFold(rawDis, "1") || strings.EqualFold(rawDis, "true"))
	ctrl := &updaterController{opts: opts, guard: guard}
	mygo.Use(updater.New(opts))
	mygo.App.OnBeforeQuit(func(e *mygo.QuitEvent) {
		if e != nil && ctrl.updateRelaunch.Load() && !ctrl.guard.CanRestart() {
			e.PreventDefault()
		}
	})
	return ctrl
}

func (c *updaterController) buildAppMenu() *mygo.Menu { return buildWeftAppMenu(updater.MenuItem()) }

func buildWeftAppMenu(checkUpdatesItem *mygo.MenuItem) *mygo.Menu {
	appItems := []*mygo.MenuItem{{Role: mygo.RoleAbout}}
	if checkUpdatesItem != nil {
		appItems = append(appItems, checkUpdatesItem)
	}
	appItems = append(appItems, mygo.Separator(), &mygo.MenuItem{Role: mygo.RoleHide}, &mygo.MenuItem{Role: mygo.RoleHideOthers}, &mygo.MenuItem{Role: mygo.RoleUnhide}, mygo.Separator(), &mygo.MenuItem{Role: mygo.RoleQuit})
	return mygo.NewMenu([]*mygo.MenuItem{{Label: "Weft", Submenu: appItems}, {Role: mygo.RoleEditMenu}, {Role: mygo.RoleViewMenu}, {Role: mygo.RoleWindowMenu}})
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
		Interval: defaultUpdaterCheckInterval, DisableAutomaticChecks: disableAuto,
		Icon: weftTrayIconPNG(), Language: normalizeUpdaterLanguage(lang),
		Strings: map[string]updater.Strings{"en": {MenuItem: "Check for Updates…"}, "zh-Hans": {MenuItem: "检查更新…"}},
	}
}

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
	major, minor, patch int
	pre                 string
}

func parseUpdaterSemver(raw string) (updaterSemver, error) {
	s := strings.TrimPrefix(strings.TrimSpace(raw), "v")
	if s == "" {
		return updaterSemver{}, errors.New("version is empty")
	}
	s, _, _ = strings.Cut(s, "+")
	core, pre, _ := strings.Cut(s, "-")
	parts := strings.Split(core, ".")
	if len(parts) < 2 || len(parts) > 3 {
		return updaterSemver{}, fmt.Errorf("invalid semver %q", raw)
	}
	nums := [3]int{}
	for i, p := range parts {
		n, err := strconv.Atoi(p)
		if err != nil || n < 0 {
			return updaterSemver{}, fmt.Errorf("invalid version component in %q", raw)
		}
		nums[i] = n
	}
	return updaterSemver{major: nums[0], minor: nums[1], patch: nums[2], pre: pre}, nil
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
	if a.pre == "" {
		return 1, nil
	}
	if b.pre == "" {
		return -1, nil
	}
	ap, bp := strings.Split(a.pre, "."), strings.Split(b.pre, ".")
	for i := 0; i < len(ap) && i < len(bp); i++ {
		if ap[i] == bp[i] {
			continue
		}
		ai, aErr := strconv.Atoi(ap[i])
		bi, bErr := strconv.Atoi(bp[i])
		if aErr == nil && bErr == nil {
			return cmpUpdaterInt(ai, bi), nil
		}
		if aErr == nil {
			return -1, nil
		}
		if bErr == nil {
			return 1, nil
		}
		return strings.Compare(ap[i], bp[i]), nil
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
