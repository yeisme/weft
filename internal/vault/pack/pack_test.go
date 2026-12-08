package pack_test

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"fmt"
	"image"
	"image/png"
	"io"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/pack"
)

func TestCreatorPackExportPrivacyAndRoundTrip(t *testing.T) {
	ctx := t.Context()
	vault := func() (*ingest.Service, *pack.Packer) {
		svc, err := ingest.NewService(ctx, ingest.Config{VaultDir: t.TempDir()})
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { svc.Close() })
		p, err := pack.NewPackerFromService(svc)
		if err != nil {
			t.Fatal(err)
		}
		return svc, p
	}
	src, exporter := vault()
	dst, importer := vault()
	var img bytes.Buffer
	if err := png.Encode(&img, image.NewNRGBA(image.Rect(0, 0, 32, 32))); err != nil {
		t.Fatal(err)
	}
	roles := []domain.ProjectAssetRole{domain.RoleInspiration, domain.RolePrototype, domain.RoleDeliverable, domain.RolePackItem, domain.RolePrototype}
	var assets []domain.Asset
	var refs []string
	for i := range roles {
		in := kernel.IngestAssetInput{FilenameHint: "guide.md", Title: fmt.Sprintf("Section %d", i), Reader: strings.NewReader(fmt.Sprintf("Notes %d", i)), Rights: domain.RightsLicensed}
		if i == 0 {
			in.Reader, in.FilenameHint = bytes.NewReader(img.Bytes()), "cover.png"
		}
		if i == 4 {
			in.Rights = domain.RightsUserPrivate
		}
		a, _, err := src.IngestAsset(ctx, in)
		if err != nil {
			t.Fatal(err)
		}
		assets = append(assets, a)
		refs = append(refs, domain.AssetRefPrefix+a.ID)
	}
	doc := strings.Join(refs, ", ") + " (" + refs[0] + ")."
	proj, err := src.Store().CreateProject(ctx, domain.CreatorProject{Title: "Token Pack", MarkdownDoc: doc, CoverAssetID: assets[0].ID}, nil)
	if err != nil {
		t.Fatal(err)
	}
	pos := []float64{-3.25, 0, 7.5, 42, 99}
	for i, a := range assets {
		if _, err := src.Store().LinkProjectAsset(ctx, proj.ID, a.ID, roles[i], pos[i]); err != nil {
			t.Fatal(err)
		}
	}
	var archive bytes.Buffer
	exp, err := exporter.ExportToWriter(ctx, &archive, pack.ExportOptions{ProjectID: proj.ID})
	if err != nil || exp.AssetCount != 4 || exp.SkippedPrivate != 1 || exp.ProjectCount != 1 || bytes.Contains(archive.Bytes(), []byte(assets[4].ID)) {
		t.Fatalf("privacy: %+v err=%v", exp, err)
	}
	importPack := func(raw []byte, wantProjects int) {
		t.Helper()
		result, err := importer.ImportFromReaderAt(ctx, bytes.NewReader(raw), int64(len(raw)), false)
		if err != nil || result.BlobsVerified != 4 || result.ProjectsImported != 1 || result.RewrittenRefs != 5 {
			t.Fatalf("import: %+v err=%v", result, err)
		}
		ps, err := dst.Store().ListProjects(ctx, "")
		if err != nil {
			t.Fatal(err)
		}
		if len(ps) != wantProjects {
			t.Fatalf("got %d projects, want %d", len(ps), wantProjects)
		}
		if wantProjects == 1 && result.Imported != 4 || wantProjects == 2 && (result.Deduplicated != 4 || result.BlobsDeduplicated != 4) {
			t.Fatalf("dedupe: %+v", result)
		}
		for _, p := range ps {
			want := strings.ReplaceAll(doc, refs[4], "Unavailable asset")
			if len(p.Assets) != 4 || p.CoverAssetID != result.AssetIDMap[assets[0].ID] {
				t.Fatalf("links/cover: %+v", p)
			}
			for i, pa := range p.Assets {
				a := assets[i]
				if pa.Role != roles[i] || pa.Position != pos[i] || pa.AssetID != result.AssetIDMap[a.ID] || pa.AssetID == a.ID {
					t.Fatalf("link %d: %+v", i, pa)
				}
				imported, err := dst.Store().GetAsset(ctx, pa.AssetID)
				if err != nil || imported.BlobSHA256 != a.BlobSHA256 {
					t.Fatalf("asset %d digest: %+v %v", i, imported, err)
				}
				want = strings.ReplaceAll(want, refs[i], domain.AssetRefPrefix+pa.AssetID)
			}
			if p.MarkdownDoc != want {
				t.Fatalf("markdown: %q want %q", p.MarkdownDoc, want)
			}
		}
	}
	importPack(archive.Bytes(), 1)
	importPack(archive.Bytes(), 2)
	sum := fmt.Sprintf("%x", sha256.Sum256(img.Bytes()))
	meta, err := dst.Store().GetBlob(ctx, sum)
	if err != nil || meta.AnalysisVersion == 0 || len(meta.Palette) == 0 {
		t.Fatalf("missing local analysis: %+v %v", meta, err)
	}
	for _, variant := range []string{"thumb256", "preview1024"} {
		f, _, size, err := dst.CAS().OpenDerived(sum, variant)
		if err != nil || size <= 0 {
			t.Fatalf("%s: %v", variant, err)
		}
		f.Close()
	}

	// Re-zip with a valid ZIP CRC but incorrect content under the original digest.
	zr, err := zip.NewReader(bytes.NewReader(archive.Bytes()), int64(archive.Len()))
	if err != nil {
		t.Fatal(err)
	}
	var bad bytes.Buffer
	zw := zip.NewWriter(&bad)
	for _, entry := range zr.File {
		w, err := zw.Create(entry.Name)
		if err != nil {
			t.Fatal(err)
		}
		f, err := entry.Open()
		if err != nil {
			t.Fatal(err)
		}
		if _, err = io.Copy(w, f); err != nil {
			t.Fatal(err)
		}
		f.Close()
		if strings.HasSuffix(entry.Name, sum) {
			if _, err = w.Write([]byte("changed")); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	if _, err := importer.ImportFromReaderAt(ctx, bytes.NewReader(bad.Bytes()), int64(bad.Len()), true); err == nil || !strings.Contains(err.Error(), "sha256") {
		t.Fatalf("tampered blob: %v", err)
	}
}

func TestCreatorPackBilingualTranslationsRoundTrip(t *testing.T) {
	ctx := t.Context()
	src, err := ingest.NewService(ctx, ingest.Config{VaultDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	defer src.Close()
	dst, err := ingest.NewService(ctx, ingest.Config{VaultDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	defer dst.Close()

	a, _, err := src.IngestAsset(ctx, kernel.IngestAssetInput{
		FilenameHint: "guide.md", Title: "Editorial Grid", Summary: "Swiss grid", Reader: strings.NewReader("Grid"), Rights: domain.RightsLicensed,
	})
	if err != nil {
		t.Fatal(err)
	}
	_, err = src.Store().UpsertTranslation(ctx, domain.ContentTranslation{
		EntityType: "asset", EntityID: a.ID, Locale: "zh-CN",
		Title: "编辑网格", Summary: "瑞士网格参考", ProviderMode: "manual",
	})
	if err != nil {
		t.Fatal(err)
	}
	proj, err := src.Store().CreateProject(ctx, domain.CreatorProject{
		Title: "Design Pack", Summary: "English summary", MarkdownDoc: "See weft://asset/" + a.ID,
	}, []string{a.ID})
	if err != nil {
		t.Fatal(err)
	}
	_, err = src.Store().UpsertTranslation(ctx, domain.ContentTranslation{
		EntityType: "project", EntityID: proj.ID, Locale: "zh-CN",
		Title: "设计作品包", Summary: "中文简介", MarkdownDoc: "参考素材：weft://asset/" + a.ID, ProviderMode: "manual",
	})
	if err != nil {
		t.Fatal(err)
	}

	exporter, _ := pack.NewPackerFromService(src)
	importer, _ := pack.NewPackerFromService(dst)
	var archive bytes.Buffer
	if _, err := exporter.ExportToWriter(ctx, &archive, pack.ExportOptions{ProjectID: proj.ID}); err != nil {
		t.Fatal(err)
	}
	imp, err := importer.ImportFromReaderAt(ctx, bytes.NewReader(archive.Bytes()), int64(archive.Len()), false)
	if err != nil || imp.TranslationsImported != 2 {
		t.Fatalf("ImportFromReaderAt = (%+v, %v), want 2 translations imported", imp, err)
	}
	mappedAssetID := imp.AssetIDMap[a.ID]
	assetTrs, err := dst.Store().ListTranslations(ctx, "asset", mappedAssetID)
	if err != nil || len(assetTrs) != 1 || assetTrs[0].Title != "编辑网格" {
		t.Fatalf("imported asset translations = (%+v, %v)", assetTrs, err)
	}
	dstProjects, _ := dst.Store().ListProjects(ctx, "")
	if len(dstProjects) != 1 {
		t.Fatalf("expected 1 imported project, got %d", len(dstProjects))
	}
	projTrs, err := dst.Store().ListTranslations(ctx, "project", dstProjects[0].ID)
	if err != nil || len(projTrs) != 1 || projTrs[0].Title != "设计作品包" || !strings.Contains(projTrs[0].MarkdownDoc, "weft://asset/"+mappedAssetID) {
		t.Fatalf("imported project translations = (%+v, %v)", projTrs, err)
	}
}
