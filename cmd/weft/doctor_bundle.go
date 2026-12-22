package main

import (
	"archive/zip"
	"context"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/acp/remote"
	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/internal/watch"
	"github.com/yeisme/weft/pkg/apitypes"
)

const maxDiagnosticLogTailBytes = 64 << 10

var (
	diagCompanionTokenRe = regexp.MustCompile(`\bwft_cmp_[A-Za-z0-9_-]{12,}\b`)
	diagWeftHeaderRe     = regexp.MustCompile(`(?i)\b(x-weft-token|x-weft-share-passcode|x-weft-sync-sig)\s*[:=]\s*[^\r\n\s,;"]+`)
	diagTokenQueryRe     = regexp.MustCompile(`(?i)([?&](?:token|api_token|weft_token)=)[^&\s"'<>]+`)
	diagUnixHomeRe       = regexp.MustCompile(`(?i)/(?:Users|home)/[^/\s"'` + "`" + `<>]+`)
	diagWinHomeRe        = regexp.MustCompile(`(?i)[A-Z]:\\Users\\[^\\\s"'` + "`" + `<>]+`)
	diagHexTokenLineRe   = regexp.MustCompile(`(?i)((?:local_auth_token|api_token|weft_api_token|session_id|weft_session)["']?\s*[:=]\s*)(?:"[^"\r\n]{8,}"|'[^'\r\n]{8,}'|[A-Za-z0-9._-]{16,})`)
)

func scrubDiagnosticText(input, homeDir, dataDir string, extraSecrets []string) (string, int) {
	if input == "" {
		return "", 0
	}
	out := input
	redacted := 0

	// 1. Scrub any exact local secret token values (e.g. from local_auth_token or run/token).
	for _, secret := range extraSecrets {
		s := strings.TrimSpace(secret)
		if len(s) < 8 {
			continue
		}
		if cnt := strings.Count(out, s); cnt > 0 {
			out = strings.ReplaceAll(out, s, "[redacted:weft_token]")
			redacted += cnt
		}
	}

	// 2. Scrub Weft-specific tokens and headers.
	for _, r := range []struct {
		re   *regexp.Regexp
		repl string
	}{
		{diagCompanionTokenRe, "[redacted:companion_token]"},
		{diagWeftHeaderRe, "$1: [redacted:weft_token]"},
		{diagTokenQueryRe, "${1}[redacted:weft_token]"},
		{diagHexTokenLineRe, "${1}[redacted:weft_token]"},
	} {
		if matches := r.re.FindAllStringIndex(out, -1); len(matches) > 0 {
			redacted += len(matches)
			out = r.re.ReplaceAllString(out, r.repl)
		}
	}

	// 3. Apply the shared 14-rule RE2 credential & private-key scrubber.
	scrubber := remote.NewScrubber()
	scrubbed, sum := scrubber.ScrubText(out)
	out = scrubbed
	redacted += sum.TotalRedactions

	// 4. Scrub exact host dataDir and homeDir (both native and forward-slashed forms).
	replacePath := func(rawDir, token string) {
		dir := strings.TrimSpace(rawDir)
		if dir == "" || dir == "/" {
			return
		}
		candidates := []string{filepath.Clean(dir)}
		if eval, err := filepath.EvalSymlinks(dir); err == nil {
			evalClean := filepath.Clean(eval)
			if evalClean != candidates[0] {
				candidates = append(candidates, evalClean)
			}
		}
		if slashed := filepath.ToSlash(candidates[0]); slashed != candidates[0] {
			candidates = append(candidates, slashed)
		}
		// Replace longest paths first so subpaths don't partially match.
		sort.Slice(candidates, func(i, j int) bool { return len(candidates[i]) > len(candidates[j]) })
		for _, cand := range candidates {
			if cand == "" || cand == "/" {
				continue
			}
			if cnt := strings.Count(out, cand); cnt > 0 {
				out = strings.ReplaceAll(out, cand, token)
				redacted += cnt
			}
		}
	}
	replacePath(dataDir, "<WEFT_DATA>")
	replacePath(homeDir, "<HOME>")

	// 5. Scrub any remaining generic macOS/Linux/Windows user home directory paths.
	if matches := diagUnixHomeRe.FindAllStringIndex(out, -1); len(matches) > 0 {
		redacted += len(matches)
		out = diagUnixHomeRe.ReplaceAllString(out, "<HOME>")
	}
	if matches := diagWinHomeRe.FindAllStringIndex(out, -1); len(matches) > 0 {
		redacted += len(matches)
		out = diagWinHomeRe.ReplaceAllString(out, `<HOME>`)
	}

	return out, redacted
}

func collectLocalSecretsForScrub(dataDir string) []string {
	var secrets []string
	seen := map[string]struct{}{}
	add := func(s string) {
		s = strings.TrimSpace(s)
		if len(s) < 8 {
			return
		}
		if _, dup := seen[s]; !dup {
			seen[s] = struct{}{}
			secrets = append(secrets, s)
		}
	}
	for _, envKey := range []string{"WEFT_API_TOKEN", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY"} {
		add(os.Getenv(envKey))
	}
	if strings.TrimSpace(dataDir) != "" {
		for _, rel := range []string{"local_auth_token", filepath.Join("run", "token")} {
			if raw, err := os.ReadFile(filepath.Join(dataDir, rel)); err == nil {
				add(string(raw))
			}
		}
	}
	return secrets
}

func readFileTail(path string, maxBytes int64) (string, bool) {
	f, err := os.Open(path)
	if err != nil {
		return "", false
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() {
		return "", false
	}
	if info.Size() > maxBytes {
		if _, err := f.Seek(info.Size()-maxBytes, io.SeekStart); err != nil {
			return "", false
		}
	}
	raw, err := io.ReadAll(io.LimitReader(f, maxBytes))
	if err != nil {
		return "", false
	}
	return string(raw), true
}

func writeDoctorBundle(ctx context.Context, rep DoctorReportM14, outPath, dataDir string) (apitypes.DiagnosticBundleSummaryDTO, error) {
	outPath = strings.TrimSpace(outPath)
	if outPath == "" {
		outPath = "weft-diagnostics.zip"
	}
	absOut, err := filepath.Abs(outPath)
	if err != nil {
		return apitypes.DiagnosticBundleSummaryDTO{}, err
	}
	paths, err := app.ResolvePaths(dataDir)
	if err != nil {
		return apitypes.DiagnosticBundleSummaryDTO{}, err
	}
	homeDir, _ := os.UserHomeDir()
	extraSecrets := collectLocalSecretsForScrub(paths.DataDir)

	type zipEntry struct {
		name string
		data []byte
	}
	var entries []zipEntry
	totalRedacted := 0

	addRedactedJSON := func(name string, v any) error {
		raw, mErr := json.MarshalIndent(v, "", "  ")
		if mErr != nil {
			return mErr
		}
		scrubbed, n := scrubDiagnosticText(string(raw)+"\n", homeDir, paths.DataDir, extraSecrets)
		totalRedacted += n
		entries = append(entries, zipEntry{name: name, data: []byte(scrubbed)})
		return nil
	}

	// 1. Doctor report
	if err := addRedactedJSON("doctor.json", rep); err != nil {
		return apitypes.DiagnosticBundleSummaryDTO{}, err
	}

	// 2. Sanitized environment & config summary (zero raw env vars / home paths)
	envSummary := map[string]any{
		"generated_at":   time.Now().UTC().Format(time.RFC3339),
		"weft_version":   rep.WeftVersion,
		"go_version":     runtime.Version(),
		"os":             runtime.GOOS,
		"arch":           runtime.GOARCH,
		"runtime_mode":   rep.RuntimeMode,
		"schema_version": rep.SchemaVersion,
		"data_dir":       "<WEFT_DATA>",
	}
	if err := addRedactedJSON("environment.json", envSummary); err != nil {
		return apitypes.DiagnosticBundleSummaryDTO{}, err
	}

	// 3. Redacted watch folders summary (from host-local watch_folders.json)
	watchRules, _ := watch.NewConfigStore(paths.DataDir).List()
	watchDTOs := make([]apitypes.WatchFolderConfigDTO, len(watchRules))
	for i, r := range watchRules {
		dto := r.ToDTO()
		scrubbedPath, n := scrubDiagnosticText(dto.Path, homeDir, paths.DataDir, extraSecrets)
		totalRedacted += n
		dto.Path = scrubbedPath
		watchDTOs[i] = dto
	}
	if err := addRedactedJSON("watch_folders.json", map[string]any{
		"count":   len(watchDTOs),
		"folders": watchDTOs,
	}); err != nil {
		return apitypes.DiagnosticBundleSummaryDTO{}, err
	}

	// 4. Companion clients metadata summary (ZERO token hashes, ZERO secrets)
	type diagCompanionClient struct {
		ID         string     `json:"id"`
		Kind       string     `json:"kind"`
		Scopes     []string   `json:"scopes"`
		HasOrigin  bool       `json:"has_origin"`
		CreatedAt  time.Time  `json:"created_at"`
		LastUsedAt *time.Time `json:"last_used_at,omitempty"`
		Revoked    bool       `json:"revoked"`
	}
	diagClients := []diagCompanionClient{}
	if st, sErr := store.OpenReadOnly(ctx, paths.DBPath); sErr == nil {
		if clients, cErr := st.ListCompanionClients(ctx, true); cErr == nil {
			for _, c := range clients {
				scopes := make([]string, len(c.Scopes))
				for i, sc := range c.Scopes {
					scopes[i] = string(sc)
				}
				diagClients = append(diagClients, diagCompanionClient{
					ID:         c.ID,
					Kind:       string(c.Kind),
					Scopes:     scopes,
					HasOrigin:  strings.TrimSpace(c.AllowedOrigin) != "",
					CreatedAt:  c.CreatedAt,
					LastUsedAt: c.LastUsedAt,
					Revoked:    c.RevokedAt != nil,
				})
			}
		}
		_ = st.Close()
	}
	if err := addRedactedJSON("companion_clients.json", map[string]any{
		"count":   len(diagClients),
		"clients": diagClients,
	}); err != nil {
		return apitypes.DiagnosticBundleSummaryDTO{}, err
	}

	// 5. Redacted daemon log tail (if present)
	if logTail, ok := readFileTail(filepath.Join(paths.LogsDir, "weftd.log"), maxDiagnosticLogTailBytes); ok {
		scrubbedLog, n := scrubDiagnosticText(logTail, homeDir, paths.DataDir, extraSecrets)
		// Final domain safety pass for any stray sensitive patterns.
		scrubbedLog = domain.RedactSensitiveText(scrubbedLog)
		totalRedacted += n
		entries = append(entries, zipEntry{name: "logs/weftd.log", data: []byte(scrubbedLog)})
	}

	included := make([]string, 0, len(entries)+1)
	included = append(included, "summary.json")
	for _, e := range entries {
		included = append(included, e.name)
	}
	sort.Strings(included)

	summary := apitypes.DiagnosticBundleSummaryDTO{
		GeneratedAt:    time.Now().UTC(),
		Version:        rep.WeftVersion,
		SchemaVersion:  rep.SchemaVersion,
		Platform:       runtime.GOOS + "/" + runtime.GOARCH,
		RedactedFields: totalRedacted,
		IncludedFiles:  included,
	}
	summaryRaw, err := json.MarshalIndent(summary, "", "  ")
	if err != nil {
		return apitypes.DiagnosticBundleSummaryDTO{}, err
	}
	summaryRaw = append(summaryRaw, '\n')
	allEntries := append([]zipEntry{{name: "summary.json", data: summaryRaw}}, entries...)

	if err := os.MkdirAll(filepath.Dir(absOut), 0o755); err != nil {
		return apitypes.DiagnosticBundleSummaryDTO{}, err
	}
	tmpFile, err := os.CreateTemp(filepath.Dir(absOut), ".weft-diag-*.tmp")
	if err != nil {
		return apitypes.DiagnosticBundleSummaryDTO{}, err
	}
	tmpPath := tmpFile.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()
	if runtime.GOOS != "windows" {
		_ = tmpFile.Chmod(0o600)
	}

	zw := zip.NewWriter(tmpFile)
	now := time.Now().UTC()
	for _, e := range allEntries {
		hdr := &zip.FileHeader{Name: e.name, Method: zip.Deflate, Modified: now}
		w, wErr := zw.CreateHeader(hdr)
		if wErr != nil {
			_ = zw.Close()
			_ = tmpFile.Close()
			return apitypes.DiagnosticBundleSummaryDTO{}, wErr
		}
		if _, wErr = w.Write(e.data); wErr != nil {
			_ = zw.Close()
			_ = tmpFile.Close()
			return apitypes.DiagnosticBundleSummaryDTO{}, wErr
		}
	}
	if err := zw.Close(); err != nil {
		_ = tmpFile.Close()
		return apitypes.DiagnosticBundleSummaryDTO{}, err
	}
	if err := tmpFile.Close(); err != nil {
		return apitypes.DiagnosticBundleSummaryDTO{}, err
	}
	if err := os.Rename(tmpPath, absOut); err != nil {
		return apitypes.DiagnosticBundleSummaryDTO{}, err
	}
	cleanup = false
	return summary, nil
}
