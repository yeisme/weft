package httpapi_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/workpage"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestDocumentPageInHeadlessStudio(t *testing.T) {
	_, svc := newTestServer(t)
	const studio = "http://127.0.0.1:5178"
	srv := httpapi.NewServer(kernel.NewCoreService(kernel.CoreServiceConfig{Vault: svc}), httpapi.Options{
		DataDir: t.TempDir(), VaultService: svc, APIToken: builtinToken, AllowedOrigins: []string{studio},
	}, httpapi.RuntimeOptions{Mode: "headless"})
	var project apitypes.CreatorProjectDTO
	made := doJSONReq(t, srv, http.MethodPost, "/api/v1/projects", builtinToken, map[string]any{"title": "Draft", "markdown_doc": "First page"})
	if err := json.Unmarshal(made.Body.Bytes(), &project); err != nil || project.ID == "" {
		t.Fatalf("project: %d %v", made.Code, err)
	}
	path := "/api/v1/projects/" + project.ID + "/page.html"
	if rec := doJSONReq(t, srv, http.MethodGet, path, "", nil); rec.Code != http.StatusForbidden {
		t.Fatalf("headless read without a session: %d", rec.Code)
	}
	if rec := doJSONReq(t, srv, http.MethodHead, path, "", nil); rec.Code != http.StatusForbidden || rec.Header().Get("X-Weft-Withheld") != "" {
		t.Fatalf("headless count without a session: %d", rec.Code)
	}
	head := httptest.NewRequest(http.MethodHead, "http://127.0.0.1"+path, nil)
	head.Header.Set(httpapi.TokenHeaderName, builtinToken)
	head.Header.Set("Origin", studio)
	preview := httptest.NewRecorder()
	srv.ServeHTTP(preview, head)
	if preview.Code != http.StatusOK || preview.Body.Len() != 0 || preview.Header().Get("X-Weft-Withheld") != "0" ||
		!strings.Contains(strings.Join(preview.Header().Values("Access-Control-Expose-Headers"), ","), "X-Weft-Withheld") {
		t.Errorf("expected an empty HEAD with exposed count, got %d, %d bytes", preview.Code, preview.Body.Len())
	}
	req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1"+path+"?part=text", nil)
	req.Header.Set(httpapi.TokenHeaderName, builtinToken)
	req.Header.Set("Origin", studio)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	exposed := strings.Join(rec.Header().Values("Access-Control-Expose-Headers"), ",")
	if rec.Code != http.StatusOK || rec.Header().Get("X-Weft-Withheld") != "0" || !strings.Contains(exposed, "X-Weft-Withheld") || !strings.Contains(exposed, "X-Request-ID") {
		t.Errorf("Studio cannot read the count: status %d, exposed %q", rec.Code, exposed)
	}
}

func TestPublicCoverDoesNotRequireAnExtraAttachment(t *testing.T) {
	srv, svc := newTestServer(t)
	cover, _, err := svc.IngestAsset(t.Context(), kernel.IngestAssetInput{
		FilenameHint: "unpublished-name.svg", Title: "Cover metadata", Rights: domain.RightsInternal,
		Reader: strings.NewReader(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32"/></svg>`),
	})
	if err != nil {
		t.Fatal(err)
	}
	project, err := svc.Store().CreateProject(t.Context(), domain.CreatorProject{Title: "Cover only", CoverAssetID: cover.ID}, nil)
	if err != nil {
		t.Fatal(err)
	}
	var share apitypes.ProjectShareDTO
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/projects/"+project.ID+"/shares", builtinToken, map[string]any{})
	if err := json.Unmarshal(rec.Body.Bytes(), &share); err != nil || share.Token == "" {
		t.Fatalf("new link: %d %v", rec.Code, err)
	}
	path := "/api/v1/public/shares/" + share.Token
	rec = doJSONReq(t, srv, http.MethodGet, path, "", nil)
	var view apitypes.PublicShareViewResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &view); err != nil || !strings.HasPrefix(view.CoverURL, path+"/assets/"+cover.ID+"/content") || len(view.Assets) != 0 || strings.Contains(rec.Body.String(), cover.Title) {
		t.Errorf("a cover on its own should expose only its picture URL, got %d attachments, url present: %t, error: %v", len(view.Assets), view.CoverURL != "", err)
	}
	image := doJSONReq(t, srv, http.MethodGet, path+"/assets/"+cover.ID+"/content?download=1", "", nil)
	if image.Code != http.StatusOK || image.Header().Get("Cache-Control") != "no-store" || strings.Contains(image.Header().Get("Content-Disposition"), "unpublished-name") {
		t.Errorf("unexpected public cover headers, status %d", image.Code)
	}
}

func TestADocumentIsSavedAsOnePage(t *testing.T) {
	srv, svc := newTestServer(t)
	if rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/starter:seed?locale=zh-CN", builtinToken, nil); rec.Code != http.StatusOK {
		t.Fatalf("starter: %d %s", rec.Code, rec.Body)
	}
	var listed struct {
		Items []apitypes.AssetDTO `json:"items"`
	}
	if err := json.Unmarshal(doJSONReq(t, srv, http.MethodGet, "/api/v1/vault/assets?limit=100", builtinToken, nil).Body.Bytes(), &listed); err != nil {
		t.Fatal(err)
	}
	id := map[string]string{}
	for _, a := range listed.Items {
		id[a.Title] = a.ID
	}
	grid, note := id["瑞士暖纸十二栏版面网格"], id["创作工作台工艺准则"]
	secret, _, err := svc.IngestAsset(t.Context(), kernel.IngestAssetInput{
		FilenameHint: "client.svg", Title: "Client brief", Rights: domain.RightsUserPrivate,
		Reader: strings.NewReader(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"></svg>`),
	})
	if err != nil {
		t.Fatal(err)
	}
	var made apitypes.CreatorProjectDTO
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/projects", builtinToken, map[string]any{
		"title": "印前说明", "summary": "给印厂", "price_cents": 4900,
		"markdown_doc": strings.Join([]string{
			"# 印前说明", "一**句**话。", "@[别名](weft://asset/" + grid + ")", "- 见 @[别名](weft://asset/" + grid + ")", "weft://asset/" + secret.ID,
			"![说明](weft://asset/" + note + ")", "```\nweft://asset/" + grid + "\n```", "> [!TIP] 小窍门\n> 先打样。", "<script>alert(1)</script>",
		}, "\n\n"),
	})
	if err := json.Unmarshal(rec.Body.Bytes(), &made); err != nil || made.ID == "" {
		t.Fatalf("project: %d %s", rec.Code, rec.Body)
	}

	path := "/api/v1/projects/" + made.ID + "/page.html"
	rec = doJSONReq(t, srv, http.MethodGet, path+"?locale=zh-CN&download=1", "", nil)
	page := rec.Body.String()
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Security-Policy") != "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:" || !strings.HasPrefix(rec.Header().Get("Content-Disposition"), `attachment; filename="`) {
		t.Fatalf("page: %d %v", rec.Code, rec.Header())
	}
	if n := rec.Header().Get("X-Weft-Withheld"); n != "1" {
		t.Errorf("%s private assets are said to be left out, want 1", n)
	}
	for _, want := range []string{
		`<html lang="zh-CN">`, "<h1>印前说明</h1>", `<p class="summary">给印厂</p>`, "<p>一<b>句</b>话。</p>", `<figure class="shown"><img src="data:image/`,
		"<figcaption>瑞士暖纸十二栏版面网格</figcaption>", "<li>见 瑞士暖纸十二栏版面网格</li>", "（没有放进来的素材）", `<p class="named">创作工作台工艺准则 <span>`,
		`<aside data-kind="tip"><b>小窍门</b><p>先打样。</p></aside>`, "&lt;script&gt;alert(1)",
	} {
		if !strings.Contains(page, want) {
			t.Errorf("the page lacks %s", want)
		}
	}
	for _, bad := range []string{secret.Title, secret.ID, "weft://", "别名", "$49", "里面有什么", "Weft", "\x03", "<script"} {
		if strings.Contains(page, bad) {
			t.Errorf("the page holds %q", bad)
		}
	}
	if n := strings.Count(page, "<figure"); n != 1 {
		t.Errorf("%d pictures, want the one that stands on a line of its own", n)
	}

	text := doJSONReq(t, srv, http.MethodGet, path+"?locale=zh-CN&part=text", "", nil).Body.String()
	if !strings.HasPrefix(text, "<p>一<b>句</b>话。</p>") || strings.Contains(text, "<img") || !strings.Contains(text, `<p class="named">瑞士暖纸十二栏版面网格 <span>`) {
		t.Errorf("the text to paste: %s", text)
	}
	if rec := doJSONReq(t, srv, http.MethodGet, "/api/v1/projects/prj_nobody/page.html", "", nil); rec.Code != http.StatusNotFound {
		t.Errorf("a document that is not there -> %d", rec.Code)
	}
}

func TestDocumentAndPublicShareHidePrivateMetadata(t *testing.T) {
	srv, svc := newTestServer(t)
	secret, _, err := svc.IngestAsset(t.Context(), kernel.IngestAssetInput{
		FilenameHint: "memo.txt", Title: "Private label", Rights: domain.RightsUserPrivate,
		Reader: strings.NewReader("draft for the team"),
	})
	if err != nil {
		t.Fatal(err)
	}
	alias := "![Private label](weft://asset/" + secret.ID + ")"
	pair := fmt.Sprintf("{\"kind\":\"asset-compare\",\"title\":\"Proofs\",\"items\":[{\"id\":%q,\"title\":\"Old private title\",\"tags\":[\"embargoed\"],\"media\":\"image\"},{\"id\":\"deleted\",\"title\":\"Lost\",\"media\":\"audio\"}]}", secret.ID)
	doc := strings.Join([]string{"---", "icon: 📎", "", "revenue: private-property", "cover_y: 30", "---", "# Paper", "", "Public words", "Compare " + alias, "[Old name](weft://asset/" + secret.ID + ")", "weft://asset/" + secret.ID + "#region=private-region", "<!-- private-comment -->", "~~~weft-ui", pair, "~~~", "/Users/demo/PrivateMemo", "weft://task/tsk_private"}, "\r\n")
	var project apitypes.CreatorProjectDTO
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/projects", builtinToken, map[string]any{
		"title": "Paper", "markdown_doc": doc, "summary": "See " + alias, "cover_asset_id": secret.ID,
	})
	if err := json.Unmarshal(rec.Body.Bytes(), &project); err != nil || project.ID == "" {
		t.Fatalf("project: %d %v", rec.Code, err)
	}
	if _, err := svc.Store().UpsertTranslation(t.Context(), domain.ContentTranslation{
		EntityType: "project", EntityID: project.ID, Locale: "zh-CN", Title: "译文", Summary: alias, MarkdownDoc: doc + "\r\n这是一段译文。",
	}); err != nil {
		t.Fatal(err)
	}
	check := func(name, text string) {
		t.Helper()
		if !strings.Contains(text, "Public words") {
			t.Errorf("%s lost the document", name)
		}
		for _, bad := range []string{secret.ID, "Private label", "Old name", "Old private title", "private-property", "private-region", "private-comment", "/Users/demo", "tsk_private", "embargoed", "weft://asset/"} {
			if strings.Contains(text, bad) {
				t.Errorf("%s includes %q", name, bad)
			}
		}
	}
	base := "/api/v1/projects/" + project.ID
	for _, part := range []string{"/page.html?locale=en", "/page.html?locale=zh-CN&part=text", "/showcase.html?locale=bilingual"} {
		rec = doJSONReq(t, srv, http.MethodGet, base+part, builtinToken, nil)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s got %d", part, rec.Code)
		}
		check(part, rec.Body.String())
		if strings.HasPrefix(part, "/page") && rec.Header().Get("X-Weft-Withheld") != "1" {
			t.Errorf("each private asset counted once, got %q", rec.Header().Get("X-Weft-Withheld"))
		}
		if strings.HasPrefix(part, "/page") {
			preview := doJSONReq(t, srv, http.MethodHead, base+part, builtinToken, nil)
			if preview.Code != http.StatusOK || preview.Body.Len() != 0 || preview.Header().Get("X-Weft-Withheld") != "1" ||
				preview.Header().Get("Cache-Control") != "no-store" || preview.Header().Get("Content-Type") != rec.Header().Get("Content-Type") ||
				preview.Header().Get("Content-Security-Policy") != rec.Header().Get("Content-Security-Policy") {
				t.Errorf("%s preview got %d, %d bytes, %v", part, preview.Code, preview.Body.Len(), preview.Header())
			}
		}
	}
	var share apitypes.ProjectShareDTO
	rec = doJSONReq(t, srv, http.MethodPost, base+"/shares", builtinToken, map[string]any{"locale": "en", "allow_download": true})
	if err := json.Unmarshal(rec.Body.Bytes(), &share); err != nil || share.Token == "" {
		t.Fatalf("share: %d %v", rec.Code, err)
	}
	public := "/api/v1/public/shares/" + share.Token
	rec = doJSONReq(t, srv, http.MethodGet, public, "", nil)
	var view apitypes.PublicShareViewResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &view); err != nil || len(view.Translations) != 1 {
		t.Fatalf("public share: %d %v", rec.Code, err)
	}
	check("public view", rec.Body.String())
	check("translation", view.Translations[0].MarkdownDoc)
	if !strings.Contains(view.MarkdownDoc, "cover_y: 30") {
		t.Error("safe display properties were lost")
	}
	check("download", doJSONReq(t, srv, http.MethodGet, public+"/download.md", "", nil).Body.String())
	saved, err := svc.Store().GetProject(t.Context(), project.ID)
	if err != nil || !strings.Contains(saved.MarkdownDoc, "private-property") {
		t.Fatal("export changed original document")
	}
}

func TestDocumentExportsStayIndependent(t *testing.T) {
	_, svc := newTestServer(t)
	ctx := t.Context()
	st := svc.Store()
	secret, _, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: "unpublished.txt", Title: "Draft", Rights: domain.RightsUserPrivate, Reader: strings.NewReader("A")})
	if err != nil {
		t.Fatal(err)
	}
	p, err := st.CreateProject(ctx, domain.CreatorProject{Title: "Written today", MarkdownDoc: "Original text"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, tr := range []domain.ContentTranslation{
		{EntityType: "project", EntityID: p.ID, Locale: "en", SourceHash: "previous", MarkdownDoc: "Removed yesterday"},
		{EntityType: "project", EntityID: p.ID, Locale: "zh-CN", Title: "翻译", MarkdownDoc: "译文 " + domain.AssetRefPrefix + secret.ID},
	} {
		if _, err := st.UpsertTranslation(ctx, tr); err != nil {
			t.Fatal(err)
		}
	}
	g := workpage.Gatherer{Store: st, Pictures: svc}
	cancelled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := g.Document(cancelled, p, workpage.Tongue{}); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled read returned %v", err)
	}
	var wg sync.WaitGroup
	for i := range 10 {
		wg.Go(func() {
			lang := workpage.Tongue{ZH: i%2 == 1}
			d, err := g.Document(ctx, p, lang)
			if err != nil {
				t.Error(err)
				return
			}
			out, err := d.Page(lang)
			if err != nil {
				t.Error(err)
				return
			}
			got := string(out)
			if strings.Contains(got, secret.ID) || strings.Contains(got, "Removed yesterday") || strings.Contains(got, "Original text") == lang.ZH || strings.Contains(got, "译文") != lang.ZH || (d.Withheld == 1) != lang.ZH {
				t.Errorf("wrong body or withheld count for %v", lang)
			}
		})
	}
	wg.Wait()
}

type countedDocumentPictures struct{ reads int }

func (c *countedDocumentPictures) OpenContent(context.Context, string, string) (io.ReadSeekCloser, ingest.ContentMeta, error) {
	c.reads++
	return nil, ingest.ContentMeta{}, errors.New("unexpected picture read")
}

func TestDocumentWithheldUsesSavedLanguageWithoutReadingImages(t *testing.T) {
	srv, svc := newTestServer(t)
	ctx := t.Context()
	paper, _, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{
		FilenameHint: "paper.svg", Title: "Proof", Rights: domain.RightsInternal,
		Reader: strings.NewReader(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32"/></svg>`),
	})
	if err != nil {
		t.Fatal(err)
	}
	private, _, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{
		FilenameHint: "draft.txt", Title: "Notes", Rights: domain.RightsUserPrivate, Reader: strings.NewReader("A note"),
	})
	if err != nil {
		t.Fatal(err)
	}
	ref := domain.AssetRefPrefix + private.ID
	st := svc.Store()
	p, err := st.CreateProject(ctx, domain.CreatorProject{Title: "Paper", CoverAssetID: paper.ID, MarkdownDoc: domain.AssetRefPrefix + paper.ID}, nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, tr := range []domain.ContentTranslation{
		{EntityType: "project", EntityID: p.ID, Locale: "en", SourceHash: "outdated", MarkdownDoc: ref},
		{EntityType: "project", EntityID: p.ID, Locale: "zh-CN", MarkdownDoc: p.MarkdownDoc + "\n\n" + ref + "\n\n" + ref},
	} {
		if _, err := st.UpsertTranslation(ctx, tr); err != nil {
			t.Fatal(err)
		}
	}
	pictures := &countedDocumentPictures{}
	g := workpage.Gatherer{Store: st, Pictures: pictures}
	for locale, want := range map[string]int{"en": 0, "zh-CN": 1} {
		n, err := g.DocumentWithheld(ctx, p, workpage.Tongue{ZH: locale == "zh-CN"})
		if err != nil || n != want || pictures.reads != 0 {
			t.Fatalf("%s count %d, reads %d, err %v", locale, n, pictures.reads, err)
		}
		path := "/api/v1/projects/" + p.ID + "/page.html?locale=" + locale
		for _, method := range []string{http.MethodHead, http.MethodGet} {
			rec := doJSONReq(t, srv, method, path, builtinToken, nil)
			if rec.Code != http.StatusOK || rec.Header().Get("X-Weft-Withheld") != fmt.Sprint(want) || (rec.Body.Len() == 0) != (method == http.MethodHead) {
				t.Errorf("%s %s: %d, count %q, bytes %d", method, locale, rec.Code, rec.Header().Get("X-Weft-Withheld"), rec.Body.Len())
			}
		}
	}
	cancelled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := g.DocumentWithheld(cancelled, p, workpage.Tongue{}); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled count returned %v", err)
	}
}

func TestDocumentRepeatedPicturesAndSharedCover(t *testing.T) {
	srv, svc := newTestServer(t)
	ctx := t.Context()
	image, _, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{
		FilenameHint: "paper.svg", Title: "Paper proof", Rights: domain.RightsInternal,
		Reader: strings.NewReader("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 32 32\"><rect width=\"32\" height=\"32\"/></svg>"),
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = svc.Store().UpsertTranslation(ctx, domain.ContentTranslation{EntityType: "asset", EntityID: image.ID, Locale: "zh-CN", Title: "校样"}); err != nil {
		t.Fatal(err)
	}
	ref := domain.AssetRefPrefix + image.ID
	p, err := svc.Store().CreateProject(ctx, domain.CreatorProject{Title: "Proofs", CoverAssetID: image.ID, MarkdownDoc: strings.Join([]string{
		ref, "In the text: @[alias](" + ref + ")", "![](" + ref + ")", domain.AssetRefPrefix + "missing",
	}, "\n\n")}, nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, part := range []string{"", "&part=text"} {
		rec := doJSONReq(t, srv, http.MethodGet, "/api/v1/projects/"+p.ID+"/page.html?locale=zh-CN"+part, builtinToken, nil)
		body := rec.Body.String()
		want := 3
		if part != "" {
			want = 0
		}
		if rec.Code != http.StatusOK || rec.Header().Get("X-Weft-Withheld") != "0" || strings.Count(body, "<img ") != want || strings.Count(body, "校样") != 3 || strings.Contains(body, "weft://") || !strings.Contains(body, "没有放进来的素材") {
			t.Errorf("part %q: status %d, withheld %q, %d images, %d translated labels", part, rec.Code, rec.Header().Get("X-Weft-Withheld"), strings.Count(body, "<img "), strings.Count(body, "校样"))
		}
	}
}
