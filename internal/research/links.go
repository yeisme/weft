package research

import (
	"context"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/mcpclient"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/webpage"
	"github.com/yeisme/weft/pkg/apitypes"
)

// LinkRunner carries out research started from pasted links. See openspec/changes/link-research/design.md.
type LinkRunner struct{ cfg LinkRunnerConfig }

type LinkRunnerConfig struct {
	Vault   *ingest.Service
	Capture *capture.Service
	Index   *index.Engine
	ACP     *acp.Manager
	MCP     *mcpclient.Manager
	Hub     events.Publisher
	Reader  webpage.Reader // nil: webpage.New
}

func NewLinkRunner(cfg LinkRunnerConfig) *LinkRunner {
	if cfg.Reader == nil {
		cfg.Reader = webpage.New(webpage.Options{})
	}
	return &LinkRunner{cfg: cfg}
}

// TODO(lane links): everything below.

// Recover marks runs that were cut off by the last stop as interrupted. Called once, before the first request.
func (r *LinkRunner) Recover(context.Context) error { return nil }

// Start stores a run with its links and returns before anything is read. merged counts links that were there twice.
func (r *LinkRunner) Start(context.Context, apitypes.StartResearchRunRequest) (run domain.ResearchRun, merged int, err error) {
	return domain.ResearchRun{}, 0, domain.NewError(domain.ErrDaemonRequired, "research from links is not available")
}

// SteerSession gives a message to the open run of a conversation. handled is false when the conversation has none.
func (r *LinkRunner) SteerSession(_ context.Context, _, _ string) (run domain.ResearchRun, handled bool, err error) {
	return domain.ResearchRun{}, false, nil
}

// CancelSession stops the open run of a conversation, if there is one.
func (r *LinkRunner) CancelSession(_ context.Context, _ string) (handled bool, err error) {
	return false, nil
}

// Active is the number of runs that wait or work.
func (r *LinkRunner) Active() int {
	if r == nil {
		return 0
	}
	return 0
}

// Close stops all runs and waits for them. What they had read stays saved, and they are stored as interrupted.
func (r *LinkRunner) Close() {}
