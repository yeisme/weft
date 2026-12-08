package deploy

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

var rePagesDevURL = regexp.MustCompile(`https://[a-zA-Z0-9._-]+\.pages\.dev[^\s"'<>]*`)

// Run executes a 1-click deployment to Vercel, Cloudflare Pages, or an offline
// standard static bundle, streaming `deploy.progress` SSE events, persisting
// the deployment record, and backfilling `creator_projects.showcase_url` when a
// single-project cloud deploy succeeds with an HTTPS URL.
func (e *Engine) Run(ctx context.Context, req apitypes.DeployRunRequest) (domain.Deployment, error) {
	if e.store == nil {
		return domain.Deployment{}, domain.NewError(domain.ErrDaemonRequired, "vault store unavailable")
	}
	prov := domain.DeployProvider(strings.ToLower(strings.TrimSpace(req.Provider)))
	if !prov.Valid() {
		return domain.Deployment{}, domain.NewError(domain.ErrInvalidArgument, "provider must be 'vercel', 'cloudflare', or 'bundle'")
	}
	target := domain.DeployTargetKind(strings.ToLower(strings.TrimSpace(req.TargetKind)))
	if target == "" {
		target = domain.DeployTargetHub
	}
	if !target.Valid() {
		return domain.Deployment{}, domain.NewError(domain.ErrInvalidArgument, "target_kind must be 'project' or 'hub'")
	}
	projectID := strings.TrimSpace(req.ProjectID)
	if target == domain.DeployTargetProject && projectID == "" {
		return domain.Deployment{}, domain.NewError(domain.ErrInvalidArgument, "project_id is required when target_kind is 'project'")
	}
	locale := NormalizeLocale(req.Locale)

	// Pre-flight credential check for cloud providers.
	var (
		tok         string
		authSrc     string
		hasCLISess  bool
		accountName string
		accountID   = strings.TrimSpace(req.AccountID)
	)
	if prov == domain.DeployProviderVercel || prov == domain.DeployProviderCloudflare {
		tok, authSrc, hasCLISess = e.resolveAuth(string(prov))
		if tok == "" && !hasCLISess {
			return domain.Deployment{}, domain.NewError(
				domain.ErrInvalidArgument,
				fmt.Sprintf("%s is not connected; connect via API token or CLI login first, or choose 'bundle' for an offline ZIP", prov),
			)
		}
		e.mu.Lock()
		meta := e.accountMeta[string(prov)]
		e.mu.Unlock()
		accountName = meta.AccountLabel
		if accountID == "" {
			accountID = meta.SelectedAccountID
		}
		if accountName == "" {
			accountName = fmt.Sprintf("%s (%s)", prov, authSrc)
		}
	} else {
		accountName = "Local Bundle"
	}

	started := time.Now()
	siteName, files, buildSummary, err := e.BuildSiteFiles(ctx, BundleOptions{
		TargetKind: target,
		ProjectID:  projectID,
		SiteName:   req.SiteName,
		Locale:     locale,
	})
	if err != nil {
		return domain.Deployment{}, err
	}

	rec, err := e.store.CreateDeployment(ctx, domain.Deployment{
		Provider:    prov,
		TargetKind:  target,
		ProjectID:   projectID,
		SiteName:    siteName,
		Locale:      locale,
		Status:      domain.DeployBuilding,
		AccountName: accountName,
		Summary:     buildSummary,
	})
	if err != nil {
		return domain.Deployment{}, err
	}

	e.emitProgress(ctx, map[string]any{
		"deployment_id": rec.ID,
		"provider":      string(prov),
		"target_kind":   string(target),
		"project_id":    projectID,
		"site_name":     siteName,
		"step":          "build",
		"status":        "building",
		"progress":      30,
		"percent":       30,
		"message":       buildSummary,
	})

	var (
		liveURL    string
		inspectURL string
		finalSum   = buildSummary
		deployErr  error
	)

	switch prov {
	case domain.DeployProviderBundle:
		e.emitProgress(ctx, map[string]any{
			"deployment_id": rec.ID,
			"provider":      "bundle",
			"step":          "package",
			"status":        "building",
			"progress":      70,
			"percent":       70,
			"message":       "Packaging index.html, vercel.json, wrangler.toml & README.deploy.md",
		})
		_, zipBytes, zipSum, zErr := e.BuildDeployZip(ctx, BundleOptions{
			TargetKind: target, ProjectID: projectID, SiteName: siteName, Locale: locale,
		})
		if zErr != nil {
			deployErr = zErr
		} else {
			sum := sha256.Sum256(zipBytes)
			finalSum = fmt.Sprintf("%s · sha256:%s", zipSum, hex.EncodeToString(sum[:6]))
		}

	case domain.DeployProviderVercel:
		e.emitProgress(ctx, map[string]any{
			"deployment_id": rec.ID,
			"provider":      "vercel",
			"step":          "upload",
			"status":        "building",
			"progress":      65,
			"percent":       65,
			"message":       fmt.Sprintf("Uploading %d static files to Vercel API v13", len(files)),
		})
		liveURL, inspectURL, deployErr = e.deployToVercel(ctx, tok, accountID, siteName, files)

	case domain.DeployProviderCloudflare:
		e.emitProgress(ctx, map[string]any{
			"deployment_id": rec.ID,
			"provider":      "cloudflare",
			"step":          "upload",
			"status":        "building",
			"progress":      65,
			"percent":       65,
			"message":       fmt.Sprintf("Deploying %d static files to Cloudflare Pages", len(files)),
		})
		if tok != "" {
			liveURL, inspectURL, deployErr = e.deployToCloudflareAPI(ctx, tok, accountID, siteName, files)
		} else {
			liveURL, inspectURL, deployErr = e.deployToCloudflareWrangler(ctx, siteName, files)
		}
	}

	elapsedMS := time.Since(started).Milliseconds()
	if deployErr != nil {
		safeErr := sanitizeTokenErr(deployErr, tok).Error()
		rec.Status = domain.DeployFailed
		rec.ErrorMessage = safeErr
		rec.DurationMS = elapsedMS
		updated, _ := e.store.UpdateDeployment(ctx, rec)
		e.emitProgress(ctx, map[string]any{
			"deployment_id": rec.ID,
			"provider":      string(prov),
			"step":          "failed",
			"status":        "failed",
			"progress":      100,
			"percent":       100,
			"message":       safeErr,
		})
		return updated, domain.NewError(domain.ErrInternal, safeErr)
	}

	rec.Status = domain.DeployReady
	rec.URL = liveURL
	rec.InspectURL = inspectURL
	rec.Summary = finalSum
	rec.DurationMS = elapsedMS
	updated, err := e.store.UpdateDeployment(ctx, rec)
	if err != nil {
		return rec, err
	}

	// Automatically backfill creator_projects.showcase_url when a single-project cloud deploy succeeds.
	if target == domain.DeployTargetProject && projectID != "" && strings.HasPrefix(liveURL, "https://") {
		u := liveURL
		if _, pErr := e.store.UpdateProject(ctx, projectID, store.ProjectPatch{ShowcaseURL: &u}); pErr == nil && e.hub != nil {
			_, _ = e.hub.Publish(ctx, domain.EventCreatorProject, map[string]string{
				"op": "updated", "id": projectID, "showcase_url": liveURL,
			})
		}
	}

	e.emitProgress(ctx, map[string]any{
		"deployment_id": updated.ID,
		"provider":      string(prov),
		"target_kind":   string(target),
		"project_id":    projectID,
		"site_name":     siteName,
		"step":          "ready",
		"status":        "ready",
		"progress":      100,
		"percent":       100,
		"url":           liveURL,
		"inspect_url":   inspectURL,
		"message":       finalSum,
	})
	return updated, nil
}

func (e *Engine) deployToVercel(ctx context.Context, tok, teamID, siteName string, files []SiteFile) (string, string, error) {
	type vercelFile struct {
		File     string `json:"file"`
		Data     string `json:"data"`
		Encoding string `json:"encoding"`
	}
	vFiles := make([]vercelFile, 0, len(files))
	for _, f := range files {
		if f.Path == "wrangler.toml" {
			continue
		}
		vFiles = append(vFiles, vercelFile{
			File:     f.Path,
			Data:     base64.StdEncoding.EncodeToString(f.Content),
			Encoding: "base64",
		})
	}
	payload := map[string]any{
		"name":            siteName,
		"target":          "production",
		"files":           vFiles,
		"projectSettings": map[string]any{"framework": nil},
	}
	rawBody, err := json.Marshal(payload)
	if err != nil {
		return "", "", err
	}

	endpoint := e.vercelAPIBase + "/v13/deployments"
	if strings.TrimSpace(teamID) != "" {
		endpoint += "?teamId=" + url.QueryEscape(strings.TrimSpace(teamID))
	}
	respBody, status, err := e.doBearerJSON(ctx, http.MethodPost, endpoint, tok, bytes.NewReader(rawBody))
	if err != nil {
		return "", "", err
	}
	if status < 200 || status >= 300 {
		return "", "", fmt.Errorf("Vercel deployment failed (HTTP %d): %s", status, truncateErrBody(respBody))
	}
	var out struct {
		ID           string `json:"id"`
		URL          string `json:"url"`
		InspectorURL string `json:"inspectorUrl"`
	}
	if err := json.Unmarshal(respBody, &out); err != nil {
		return "", "", fmt.Errorf("invalid Vercel deployment response")
	}
	liveURL := strings.TrimSpace(out.URL)
	if liveURL != "" && !strings.HasPrefix(liveURL, "https://") && !strings.HasPrefix(liveURL, "http://") {
		liveURL = "https://" + liveURL
	}
	return liveURL, strings.TrimSpace(out.InspectorURL), nil
}

func (e *Engine) deployToCloudflareAPI(ctx context.Context, tok, accountID, siteName string, files []SiteFile) (string, string, error) {
	accID := strings.TrimSpace(accountID)
	if accID == "" {
		meta, err := e.verifyCloudflareToken(ctx, tok, "")
		if err != nil {
			return "", "", err
		}
		accID = meta.SelectedAccountID
	}
	if accID == "" {
		return "", "", fmt.Errorf("Cloudflare account_id could not be determined; verify API token permissions include Account Read + Cloudflare Pages Edit")
	}

	// 1. Ensure Pages project exists (409 / already-exists is non-fatal).
	createPayload, _ := json.Marshal(map[string]any{
		"name":              siteName,
		"production_branch": "main",
	})
	createURL := fmt.Sprintf("%s/client/v4/accounts/%s/pages/projects", e.cloudflareAPIBase, url.PathEscape(accID))
	_, cStatus, cErr := e.doBearerJSON(ctx, http.MethodPost, createURL, tok, bytes.NewReader(createPayload))
	if cErr != nil {
		return "", "", cErr
	}
	if cStatus >= 500 {
		return "", "", fmt.Errorf("Cloudflare Pages project creation failed (HTTP %d)", cStatus)
	}

	// 2. Upload static bundle via Cloudflare Pages Direct Upload multipart deployment endpoint.
	manifest := make(map[string]string, len(files))
	var mpBuf bytes.Buffer
	mw := multipart.NewWriter(&mpBuf)

	type hashedFile struct {
		hash string
		file SiteFile
	}
	hFiles := make([]hashedFile, 0, len(files))
	for _, f := range files {
		if f.Path == "vercel.json" {
			continue
		}
		sum := sha256.Sum256(f.Content)
		hHex := hex.EncodeToString(sum[:16])
		manifest["/"+strings.TrimPrefix(f.Path, "/")] = hHex
		hFiles = append(hFiles, hashedFile{hash: hHex, file: f})
	}
	manifestJSON, _ := json.Marshal(manifest)
	if err := mw.WriteField("manifest", string(manifestJSON)); err != nil {
		return "", "", err
	}
	for _, hf := range hFiles {
		fw, err := mw.CreateFormFile(hf.hash, hf.file.Path)
		if err != nil {
			return "", "", err
		}
		if _, err := fw.Write(hf.file.Content); err != nil {
			return "", "", err
		}
	}
	if err := mw.Close(); err != nil {
		return "", "", err
	}

	deployURL := fmt.Sprintf("%s/client/v4/accounts/%s/pages/projects/%s/deployments",
		e.cloudflareAPIBase, url.PathEscape(accID), url.PathEscape(siteName))
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, deployURL, &mpBuf)
	if err != nil {
		return "", "", err
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	resp, err := e.httpClient.Do(req)
	if err != nil {
		return "", "", err
	}
	defer resp.Body.Close()
	respBody, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return "", "", err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", "", fmt.Errorf("Cloudflare Pages deployment failed (HTTP %d): %s", resp.StatusCode, truncateErrBody(respBody))
	}
	var cfResp struct {
		Success bool `json:"success"`
		Result  struct {
			ID  string `json:"id"`
			URL string `json:"url"`
		} `json:"result"`
	}
	if err := json.Unmarshal(respBody, &cfResp); err != nil || !cfResp.Success {
		return "", "", fmt.Errorf("Cloudflare Pages deployment returned unsuccessful response")
	}
	liveURL := strings.TrimSpace(cfResp.Result.URL)
	if liveURL == "" {
		liveURL = fmt.Sprintf("https://%s.pages.dev", siteName)
	}
	inspectURL := fmt.Sprintf("https://dash.cloudflare.com/%s/pages/view/%s/%s", accID, siteName, cfResp.Result.ID)
	return liveURL, inspectURL, nil
}

func (e *Engine) deployToCloudflareWrangler(ctx context.Context, siteName string, files []SiteFile) (string, string, error) {
	bin, err := e.lookPath("wrangler")
	if err != nil {
		return "", "", fmt.Errorf("wrangler CLI not found in PATH")
	}
	tmpDir, err := os.MkdirTemp("", "weft-cf-deploy-*")
	if err != nil {
		return "", "", err
	}
	defer os.RemoveAll(tmpDir)

	for _, f := range files {
		if f.Path == "vercel.json" {
			continue
		}
		targetPath := filepath.Join(tmpDir, filepath.FromSlash(f.Path))
		if err := os.MkdirAll(filepath.Dir(targetPath), 0o700); err != nil {
			return "", "", err
		}
		if err := os.WriteFile(targetPath, f.Content, 0o600); err != nil {
			return "", "", err
		}
	}
	runCtx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(runCtx, bin, "pages", "deploy", tmpDir, "--project-name", siteName, "--branch", "main")
	out, err := cmd.CombinedOutput()
	if err != nil {
		return "", "", fmt.Errorf("wrangler pages deploy failed: %s", truncateErrBody(out))
	}
	liveURL := rePagesDevURL.FindString(string(out))
	if liveURL == "" {
		liveURL = fmt.Sprintf("https://%s.pages.dev", siteName)
	}
	return liveURL, "", nil
}

func truncateErrBody(raw []byte) string {
	s := strings.TrimSpace(domain.RedactSensitiveText(string(raw)))
	if len(s) > 220 {
		return s[:220] + "…"
	}
	return s
}
