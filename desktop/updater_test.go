package main

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/egoist/mygo"
)

func TestRestartGuardBlocksActiveJobsAndUnsavedDrafts(t *testing.T) {
	// 1. Daemon reports active_jobs > 0 -> CanRestart MUST return false.
	activeJobs := 2
	unsaved := false
	guard := &RestartGuard{
		ActiveJobs: func(_ context.Context) (int, error) {
			return activeJobs, nil
		},
		HasUnsavedDrafts: func() bool {
			return unsaved
		},
	}
	if guard.CanRestart() {
		t.Fatal("CanRestart() = true when active_jobs=2, want false")
	}
	relaunched := false
	if guard.TryRelaunch(func() { relaunched = true }) || relaunched {
		t.Fatal("TryRelaunch must not relaunch when active_jobs > 0")
	}

	// 2. ActiveJobs drops to 0, but Studio has unsaved drafts -> MUST return false.
	activeJobs = 0
	unsaved = true
	if guard.CanRestart() {
		t.Fatal("CanRestart() = true when HasUnsavedDrafts=true, want false")
	}

	// 3. Atomic SetUnsavedDrafts(true) also blocks restart.
	unsaved = false
	guard.SetUnsavedDrafts(true)
	if guard.CanRestart() {
		t.Fatal("CanRestart() = true when SetUnsavedDrafts(true), want false")
	}
	guard.SetUnsavedDrafts(false)

	// 4. Probe failure fails closed -> MUST return false.
	errGuard := &RestartGuard{
		ActiveJobs: func(_ context.Context) (int, error) {
			return 0, errors.New("daemon unreachable")
		},
	}
	if errGuard.CanRestart() {
		t.Fatal("CanRestart() must fail closed on ActiveJobs probe error")
	}

	// 5. Idle daemon (active_jobs == 0) + zero unsaved drafts -> CanRestart returns true.
	if !guard.CanRestart() {
		t.Fatal("CanRestart() = false when idle and clean, want true")
	}
	if !guard.TryRelaunch(func() { relaunched = true }) || !relaunched {
		t.Fatal("TryRelaunch should invoke relaunch when CanRestart() == true")
	}
}

func TestUpdaterConfigValidationAndDowngradeProtection(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("ed25519.GenerateKey: %v", err)
	}
	validKeyB64 := base64.StdEncoding.EncodeToString(pub)

	// Valid HTTPS feed + valid 32-byte Ed25519 key passes.
	if err := ValidateUpdaterConfig(UpdaterConfig{
		FeedURL:        "https://releases.yeisme.example/weft/update-darwin-arm64.json",
		PublicKey:      validKeyB64,
		CurrentVersion: "0.2.0",
	}); err != nil {
		t.Fatalf("ValidateUpdaterConfig valid config failed: %v", err)
	}

	// Non-HTTPS feeds MUST be rejected.
	for _, badFeed := range []string{
		"",
		"http://releases.yeisme.example/update.json",
		"http://127.0.0.1:8080/update.json",
		"file:///tmp/update.json",
		"https://user:pass@releases.yeisme.example/update.json",
		"https:///missing-host",
	} {
		if err := ValidateUpdaterConfig(UpdaterConfig{
			FeedURL:   badFeed,
			PublicKey: validKeyB64,
		}); err == nil {
			t.Errorf("ValidateUpdaterConfig accepted non-HTTPS/invalid feed %q", badFeed)
		}
	}

	// Invalid Ed25519 public keys MUST be rejected.
	for _, badKey := range []string{
		"",
		"not-base64!!!",
		base64.StdEncoding.EncodeToString([]byte("too-short")),
		base64.StdEncoding.EncodeToString(make([]byte, 64)), // private key length, not 32-byte pubkey
	} {
		if err := ValidateUpdaterConfig(UpdaterConfig{
			FeedURL:   "https://releases.yeisme.example/weft/update.json",
			PublicKey: badKey,
		}); err == nil {
			t.Errorf("ValidateUpdaterConfig accepted invalid public key %q", badKey)
		}
	}

	// Candidate update validation: refuses downgrade, equal version, and HTTP download URLs.
	if err := ValidateCandidateUpdate("0.2.0", "0.3.0", "https://releases.yeisme.example/weft-0.3.0.tar.gz"); err != nil {
		t.Fatalf("valid upgrade rejected: %v", err)
	}
	if err := ValidateCandidateUpdate("0.2.0-beta.1", "0.2.0", "https://releases.yeisme.example/weft-0.2.0.tar.gz"); err != nil {
		t.Fatalf("beta->release upgrade rejected: %v", err)
	}
	for _, tc := range []struct {
		cur, cand, dl string
	}{
		{"0.3.0", "0.2.0", "https://releases.yeisme.example/weft.tar.gz"},
		{"0.3.0", "0.3.0", "https://releases.yeisme.example/weft.tar.gz"},
		{"0.3.0", "0.3.0-beta.1", "https://releases.yeisme.example/weft.tar.gz"},
		{"0.2.0", "0.3.0", "http://releases.yeisme.example/weft.tar.gz"},
	} {
		if err := ValidateCandidateUpdate(tc.cur, tc.cand, tc.dl); err == nil {
			t.Errorf("ValidateCandidateUpdate(%q -> %q, %q) unexpectedly succeeded", tc.cur, tc.cand, tc.dl)
		}
	}

	// Ed25519 digest signature verification.
	sum := sha256.Sum256([]byte("weft-release-archive"))
	sig := ed25519.Sign(priv, sum[:])
	sigB64 := base64.StdEncoding.EncodeToString(sig)
	if err := VerifyEd25519DigestSignature(validKeyB64, sum[:], sigB64); err != nil {
		t.Fatalf("VerifyEd25519DigestSignature valid failed: %v", err)
	}
	badSum := sha256.Sum256([]byte("tampered-archive"))
	if err := VerifyEd25519DigestSignature(validKeyB64, badSum[:], sigB64); err == nil {
		t.Fatal("VerifyEd25519DigestSignature accepted tampered digest")
	}

	// Language normalization for zh-CN / en and app menu inclusion.
	if got := normalizeUpdaterLanguage("zh-CN"); got != "zh-Hans" {
		t.Fatalf("normalizeUpdaterLanguage(zh-CN) = %q, want zh-Hans", got)
	}
	if got := normalizeUpdaterLanguage("en-US"); got != "en" {
		t.Fatalf("normalizeUpdaterLanguage(en-US) = %q, want en", got)
	}
	opts := buildUpdaterOptions("zh-CN", true)
	if opts.Language != "zh-Hans" || opts.Strings["zh-Hans"].MenuItem == "" || opts.Strings["en"].MenuItem == "" {
		t.Fatalf("unexpected updater options: %+v", opts)
	}
	menu := buildWeftAppMenu(&mygo.MenuItem{ID: "check-updates", Label: "Check for Updates…"})
	if menu == nil {
		t.Fatal("buildWeftAppMenu returned nil")
	}
}

func TestBuildInsideOutSigningOrder(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("node is not available in PATH")
	}

	type planStep struct {
		Name    string   `json:"name"`
		Command string   `json:"command"`
		Args    []string `json:"args"`
	}

	runDrySign := func(extraArgs ...string) []planStep {
		t.Helper()
		args := append([]string{"build.mjs", "--dry-run-sign", "--target", "darwin/arm64", "--sign", "Developer ID Application: Yeisme Test (TEAM123)"}, extraArgs...)
		cmd := exec.Command("node", args...)
		cmd.Env = append(os.Environ(), "WEFT_NOTARIZE_PROFILE=", "WEFT_NOTARIZE_KEYCHAIN=", "WEFT_ENTITLEMENTS=")
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("node %v failed: %v\n%s", args, err, string(out))
		}
		var steps []planStep
		if err := json.Unmarshal(out, &steps); err != nil {
			t.Fatalf("decode signing plan JSON: %v\nraw: %s", err, string(out))
		}
		return steps
	}

	steps := runDrySign("--notarize-profile", "weft-notary-profile")

	// Assert ZERO --deep anywhere in the signing pipeline!
	for _, st := range steps {
		if slices.Contains(st.Args, "--deep") {
			t.Fatalf("step %s illegally uses --deep: %v", st.Name, st.Args)
		}
	}

	idxOf := func(name string) int {
		for i, st := range steps {
			if st.Name == name {
				return i
			}
		}
		return -1
	}

	idxReg := idxOf("sign-template-registry")
	idxWeft := idxOf("sign-weft")
	idxDesktop := idxOf("sign-weft-desktop")
	idxBundle := idxOf("sign-app-bundle")
	idxNotarize := idxOf("notarize-submit")
	idxStaple := idxOf("notarize-staple")
	idxVerify := idxOf("verify-signature")

	for name, idx := range map[string]int{
		"sign-template-registry": idxReg,
		"sign-weft":              idxWeft,
		"sign-weft-desktop":      idxDesktop,
		"sign-app-bundle":        idxBundle,
		"notarize-submit":        idxNotarize,
		"notarize-staple":        idxStaple,
		"verify-signature":       idxVerify,
	} {
		if idx < 0 {
			t.Fatalf("missing required signing step %q in plan: %+v", name, steps)
		}
	}

	// Strict inside-out order: nested Resources/bin/* BEFORE MacOS/weft-desktop BEFORE Weft.app BEFORE notarize/staple/verify.
	if !(idxReg < idxDesktop && idxWeft < idxDesktop && idxDesktop < idxBundle && idxBundle < idxNotarize && idxNotarize < idxStaple && idxStaple < idxVerify) {
		t.Fatalf("signing order violated inside-out invariant: reg=%d weft=%d desktop=%d bundle=%d notarize=%d staple=%d verify=%d",
			idxReg, idxWeft, idxDesktop, idxBundle, idxNotarize, idxStaple, idxVerify)
	}

	// Verify exact codesign flags & targets for each signing step.
	assertSignStep := func(st planStep, wantSuffix string) {
		t.Helper()
		if st.Command != "codesign" {
			t.Fatalf("%s command=%q want codesign", st.Name, st.Command)
		}
		for _, flag := range []string{"--force", "--options", "runtime", "--timestamp", "--sign"} {
			if !slices.Contains(st.Args, flag) {
				t.Fatalf("%s missing flag %q: %v", st.Name, flag, st.Args)
			}
		}
		last := filepath.ToSlash(st.Args[len(st.Args)-1])
		if !strings.HasSuffix(last, wantSuffix) {
			t.Fatalf("%s target=%q want suffix %q", st.Name, last, wantSuffix)
		}
	}

	assertSignStep(steps[idxReg], "Weft.app/Contents/Resources/bin/template-registry")
	assertSignStep(steps[idxWeft], "Weft.app/Contents/Resources/bin/weft")
	assertSignStep(steps[idxDesktop], "Weft.app/Contents/MacOS/weft-desktop")
	assertSignStep(steps[idxBundle], "Weft.app")

	// Verify notarytool submit --wait and stapler staple arguments.
	if steps[idxNotarize].Command != "xcrun" || !slices.Contains(steps[idxNotarize].Args, "notarytool") || !slices.Contains(steps[idxNotarize].Args, "--wait") {
		t.Fatalf("unexpected notarize step: %+v", steps[idxNotarize])
	}
	if steps[idxStaple].Command != "xcrun" || !slices.Contains(steps[idxStaple].Args, "stapler") || !slices.Contains(steps[idxStaple].Args, "staple") {
		t.Fatalf("unexpected staple step: %+v", steps[idxStaple])
	}

	// Verify strict codesign verification step.
	if steps[idxVerify].Command != "codesign" || !slices.Contains(steps[idxVerify].Args, "--verify") || !slices.Contains(steps[idxVerify].Args, "--strict") || !slices.Contains(steps[idxVerify].Args, "--verbose=2") {
		t.Fatalf("unexpected verify step: %+v", steps[idxVerify])
	}

	// Without notarize profile, notarization steps are omitted while inside-out signing & verify remain.
	noNotarySteps := runDrySign()
	for _, st := range noNotarySteps {
		if st.Name == "notarize-submit" || st.Name == "notarize-staple" {
			t.Fatalf("unexpected notarize step %q when WEFT_NOTARIZE_PROFILE is unset", st.Name)
		}
	}

	// Also verify desktop/main.go stays <= 150 lines and mygo.config.ts configures signing, resources, and updates.
	mainRaw, err := os.ReadFile("main.go")
	if err != nil {
		t.Fatalf("read main.go: %v", err)
	}
	if lines := strings.Count(strings.TrimRight(string(mainRaw), "\n"), "\n") + 1; lines > 150 {
		t.Fatalf("desktop/main.go has %d lines, exceeds 150-line budget", lines)
	}
	cfgRaw, err := os.ReadFile("mygo.config.ts")
	if err != nil {
		t.Fatalf("read mygo.config.ts: %v", err)
	}
	cfgText := string(cfgRaw)
	for _, required := range []string{"signingIdentity", "notarize", "resources", "updates", "publicKey", "deltas: 3"} {
		if !strings.Contains(cfgText, required) {
			t.Errorf("desktop/mygo.config.ts missing %q", required)
		}
	}
}
