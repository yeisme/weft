package main

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/daemon"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/internal/webpage"
	"github.com/yeisme/weft/pkg/apitypes"
)

const cliPage = "https://skills.test/skills"

// cliWeb knows one page.
type cliWeb struct{}

func (cliWeb) Read(_ context.Context, rawURL string, _ webpage.ReadOptions) (webpage.Page, error) {
	return webpage.Page{URL: rawURL, FinalURL: rawURL, Host: "skills.test", Site: "Skill Library", Kind: "article",
		Title: "Skill library", Description: "Small skills for illustrators.", Text: "# Skill library\n\nSmall recipes."}, nil
}

func (cliWeb) Cover(context.Context, webpage.Page) (image.Image, error) { return nil, nil }
func (cliWeb) Icon(context.Context, webpage.Page) string                { return "" }

func useInventedWeb(t *testing.T) {
	t.Helper()
	researchReader = func() webpage.Reader { return cliWeb{} }
	t.Cleanup(func() { researchReader = nil })
}

func TestResearchLinkWithoutADaemonWaitsAndPrintsTheReport(t *testing.T) {
	t.Setenv("WEFT_DATA", t.TempDir())
	t.Setenv("LC_ALL", "")
	t.Setenv("LC_MESSAGES", "")
	t.Setenv("LANG", "en_US.UTF-8")
	useInventedWeb(t)

	// No --wait: with nothing running in the background the command has to wait all the same.
	code, out, errOut := execCLI(t, "", "research", "link", cliPage, "--question", "What is in it?", "--no-daemon")
	if code != 0 {
		t.Fatalf("exit %d: %s", code, errOut)
	}
	for _, want := range []string{"# Read 1 page; no model summed them up", "Small skills for illustrators.", "**Sources**", cliPage, "rrn_"} {
		if !strings.Contains(out, want) {
			t.Fatalf("missing %q in:\n%s", want, out)
		}
	}
	if !strings.Contains(errOut, "Weft is not running") {
		t.Fatalf("stderr: %s", errOut)
	}

	code, out, errOut = execCLI(t, "", "research", "link", "--no-daemon", "--json", cliPage, "--locale", "zh-CN")
	if code != 0 {
		t.Fatalf("exit %d: %s", code, errOut)
	}
	var run apitypes.ResearchRunDTO
	if err := json.Unmarshal([]byte(out), &run); err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	if run.Origin != "cli" || run.Status != "partial" || run.Report == nil || !strings.HasPrefix(run.Report.Headline, "读到了") || run.Links[0].AssetID == "" {
		t.Fatalf("run %+v", run)
	}
	if !strings.Contains(errOut, "Weft 没有在运行") {
		t.Fatalf("stderr: %s", errOut)
	}
}

// stuckWeb reads for ever, and says when somebody starts to.
type stuckWeb struct {
	cliWeb
	reading chan struct{}
}

func (w stuckWeb) Read(ctx context.Context, _ string, _ webpage.ReadOptions) (webpage.Page, error) {
	close(w.reading)
	<-ctx.Done()
	return webpage.Page{}, ctx.Err()
}

func TestResearchLinkStopsItsRunWhenInterrupted(t *testing.T) {
	dataDir := t.TempDir()
	t.Setenv("WEFT_DATA", dataDir)
	web := stuckWeb{reading: make(chan struct{})}
	researchReader = func() webpage.Reader { return web }
	t.Cleanup(func() { researchReader = nil })
	ctx, interrupt := context.WithCancel(context.Background())
	defer interrupt()
	var out, errOut bytes.Buffer
	code := make(chan int, 1)
	go func() {
		code <- runWithIO(ctx, []string{"research", "link", cliPage, "--no-daemon", "--locale", "en"}, strings.NewReader(""), &out, &errOut)
	}()
	<-web.reading
	interrupt()
	if got := <-code; got != 1 || !strings.Contains(errOut.String(), "Stopped") || out.Len() != 0 {
		t.Fatalf("exit %d out %q err %q", got, out.String(), errOut.String())
	}

	b, err := app.OpenLocal(context.Background(), dataDir, true)
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	runs, err := b.Vault.Store().ListResearchRuns(context.Background(), store.ResearchRunFilter{})
	if err != nil || len(runs) != 1 || runs[0].Status != domain.ResearchRunInterrupted {
		t.Fatalf("%v %+v", err, runs)
	}
}

func TestResearchLinkRefusesWhatItCannotDo(t *testing.T) {
	t.Setenv("WEFT_DATA", t.TempDir())
	if code, _, errOut := execCLI(t, "", "research", "link"); code != 2 || !strings.Contains(errOut, "weft research link <url>") {
		t.Fatalf("no address: %d %s", code, errOut)
	}
	if code, out, errOut := execCLI(t, "", "research", "link", "not a link", "--no-daemon", "--locale", "en"); code != 1 || out != "" || !strings.Contains(errOut, "not a web address") {
		t.Fatalf("bad address: %d %q %s", code, out, errOut)
	}
}

// leaveLeader starts a server like the daemon's that reads the invented web, and leaves the note the command finds it by.
// It gives back the library behind it.
func leaveLeader(t *testing.T) *ingest.Service {
	t.Helper()
	dataDir := t.TempDir()
	t.Setenv("WEFT_DATA", dataDir)
	paths, err := app.ResolvePaths("")
	if err != nil {
		t.Fatal(err)
	}
	vault, err := ingest.NewService(context.Background(), ingest.Config{VaultDir: filepath.Join(t.TempDir(), "vault"), Workers: 1})
	if err != nil {
		t.Fatal(err)
	}
	core := kernel.NewCoreService(kernel.CoreServiceConfig{Version: "test", Vault: vault})
	srv := httpapi.NewServer(core, httpapi.Options{DataDir: t.TempDir(), APIToken: "cli-test", VaultService: vault,
		Capture: capture.NewServiceWithReader(vault, cliWeb{})})
	web := httptest.NewServer(srv)
	t.Cleanup(func() {
		web.Close()
		srv.Close()
		_ = vault.Close()
	})
	if err := platform.EnsureDirs(paths); err != nil {
		t.Fatal(err)
	}
	if err := daemon.WriteTokenFile(paths.TokenPath, "cli-test"); err != nil {
		t.Fatal(err)
	}
	if err := daemon.WriteDiscovery(paths.DiscoveryPath, daemon.Discovery{Endpoint: web.URL, API: 1, TokenPath: paths.TokenPath}); err != nil {
		t.Fatal(err)
	}
	return vault
}

func TestResearchLinkThroughARunningDaemon(t *testing.T) {
	leaveLeader(t)

	code, out, errOut := execCLI(t, "", "research", "link", cliPage, "--wait", "--locale", "en")
	if code != 0 || !strings.Contains(out, "# Read 1 page; no model summed them up") || strings.Contains(errOut, "Weft is not running") {
		t.Fatalf("exit %d\nout %s\nerr %s", code, out, errOut)
	}

	code, out, errOut = execCLI(t, "", "research", "link", cliPage, "--locale", "en")
	if code != 0 || !strings.HasPrefix(out, "rrn_") || !strings.Contains(out, "Weft keeps working on it") {
		t.Fatalf("without waiting: %d %q %s", code, out, errOut)
	}
}
