package main

import (
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/license"
)

func runLicense(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageErr(stderr, "weft license <status|activate|trial|keygen|issue>")
	}
	fs := flag.NewFlagSet("license", flag.ContinueOnError)
	fs.SetOutput(stderr)
	jsonOut, noDaemon := fs.Bool("json", false, ""), fs.Bool("no-daemon", false, "")
	privFile := fs.String("privkey-file", "", "")
	plan, edition, product := fs.String("plan", "pro", ""), fs.String("edition", "", ""), fs.String("product", "weft", "")
	holder, email := fs.String("holder", "", ""), fs.String("email", "", "")
	seats := fs.Int("seats", 1, "")
	expires := fs.String("expires", "", "")
	if err := fs.Parse(reorderFlags(args[1:], map[string]bool{"privkey-file": true, "plan": true, "edition": true, "product": true, "holder": true, "email": true, "seats": true, "expires": true})); err != nil {
		return flagExit(err)
	}
	_ = *noDaemon
	paths, err := app.ResolvePaths("")
	if err != nil {
		return failErr(stderr, err)
	}
	mgr := license.NewManager(paths.DataDir)
	switch args[0] {
	case "status":
		e, err := mgr.Entitlements(time.Now().UTC(), license.Usage{})
		if err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, e, fmt.Sprintf("tier=%s source=%s trial_days_left=%d\n", e.Tier, e.Source, e.TrialDaysLeft))
	case "activate":
		if fs.NArg() == 0 {
			return usageErr(stderr, "weft license activate <license-key>")
		}
		if _, err := mgr.Activate(fs.Arg(0), time.Now().UTC()); err != nil {
			return failErr(stderr, err)
		}
		e, err := mgr.Entitlements(time.Now().UTC(), license.Usage{})
		if err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, e, "license activated\n")
	case "trial":
		if _, err := mgr.StartTrial(time.Now().UTC()); err != nil {
			return failErr(stderr, err)
		}
		e, err := mgr.Entitlements(time.Now().UTC(), license.Usage{})
		if err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, e, "trial started\n")
	case "keygen":
		pub, priv, err := license.Keygen()
		if err != nil {
			return failErr(stderr, err)
		}
		out := map[string]string{"public_key": hex.EncodeToString(pub), "private_key": base64.RawURLEncoding.EncodeToString(priv)}
		return printAny(stdout, stderr, *jsonOut, out, fmt.Sprintf("public_key=%s\nprivate_key=%s\n", out["public_key"], out["private_key"]))
	case "issue":
		if *privFile == "" {
			return usageErr(stderr, "--privkey-file is required")
		}
		raw, err := os.ReadFile(*privFile)
		if err != nil {
			return failErr(stderr, err)
		}
		priv, err := parsePrivateKey(strings.TrimSpace(string(raw)))
		if err != nil {
			return failErr(stderr, err)
		}
		key, err := license.Issue(priv, license.Payload{Plan: *plan, Edition: *edition, Product: *product, Holder: *holder, Email: *email, Seats: *seats, ExpiresAt: *expires, KeyID: "key_" + time.Now().UTC().Format("20060102150405")})
		if err != nil {
			return failErr(stderr, err)
		}
		return printAny(stdout, stderr, *jsonOut, map[string]string{"license_key": key}, key+"\n")
	default:
		return usageErr(stderr, "weft license <status|activate|trial|keygen|issue>")
	}
}

func parsePrivateKey(raw string) (ed25519.PrivateKey, error) {
	if b, err := base64.RawURLEncoding.DecodeString(raw); err == nil && len(b) == ed25519.PrivateKeySize {
		return ed25519.PrivateKey(b), nil
	}
	if b, err := hex.DecodeString(raw); err == nil && len(b) == ed25519.PrivateKeySize {
		return ed25519.PrivateKey(b), nil
	}
	var b []byte
	if err := json.Unmarshal([]byte(raw), &b); err == nil && len(b) == ed25519.PrivateKeySize {
		return ed25519.PrivateKey(b), nil
	}
	return nil, fmt.Errorf("invalid Ed25519 private key")
}
