package acp

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os/exec"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	// modelProbeTimeout bounds one probe from process start to answer.
	modelProbeTimeout = 8 * time.Second
	// modelCacheTTL is how long a successful probe answers for the same agent configuration.
	modelCacheTTL = 10 * time.Minute
	// modelCacheMax bounds how many catalogues are kept.
	modelCacheMax = 64
	// maxProbeChoices bounds how many choices one peer may return.
	maxProbeChoices = 200
)

// ErrNoModelOption reports a peer that answered session/new but offers no `model` select option
// that a later session negotiation could apply.
var ErrNoModelOption = errors.New("acp peer exposes no selectable model option")

var (
	errProbeHandshake = errors.New("acp initialize failed")
	errProbeSession   = errors.New("acp session/new failed")
)

// ModelChoice is one model an ACP peer offers through its `model` select option.
type ModelChoice struct {
	ID, Name, Description, Group string
}

// ListModels starts an ACP stdio peer, runs initialize and session/new (no prompt is ever sent and
// no MCP server is offered) and returns the model the peer currently uses plus the choices of its
// `model` select option. The peer, and its whole process group, is stopped before it returns.
//
// Only values that the session negotiation of RunACPPrompt can later apply are returned: the same
// option filter (category "model", type "select", non-empty id) and only IDs that are valid as an
// agent target. A peer without such an option yields ErrNoModelOption.
func ListModels(ctx context.Context, cfg StdioConfig) (string, []ModelChoice, error) {
	timeout := cfg.Timeout
	if timeout <= 0 || timeout > modelProbeTimeout {
		timeout = modelProbeTimeout
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	// When the deadline closes the peer, a pending call can surface as "peer closed stdout"
	// instead of the timeout, so report the context error whenever it has ended.
	fail := func(stage, err error) error {
		if cerr := ctx.Err(); cerr != nil {
			return fmt.Errorf("acp model probe: %w", cerr)
		}
		return fmt.Errorf("%w: %w", stage, err)
	}
	cli, err := StartStdio(ctx, cfg, nil)
	if err != nil {
		return "", nil, err
	}
	defer cli.Close()
	if _, err = cli.Initialize(ctx); err != nil {
		return "", nil, fail(errProbeHandshake, err)
	}
	opts, err := cli.sessionModelOptions(ctx, cfg.Workdir)
	if err != nil {
		return "", nil, fail(errProbeSession, err)
	}
	current, choices := modelChoices(opts)
	if len(choices) == 0 {
		return current, nil, ErrNoModelOption
	}
	return current, choices, nil
}

// sessionModelOptions opens a session the way newSession does and returns the config options the
// peer advertises. It selects nothing and sends no prompt.
func (c *StdioClient) sessionModelOptions(ctx context.Context, cwd string) ([]modelOption, error) {
	res, err := c.call(ctx, "session/new", map[string]any{"cwd": cwd, "mcpServers": []any{}})
	if err != nil {
		return nil, err
	}
	var parsed struct {
		SessionID, ID string
		ConfigOptions []modelOption
	}
	if json.Unmarshal(res, &parsed) != nil {
		return nil, errors.New("invalid ACP session response")
	}
	if firstNonEmpty(parsed.SessionID, parsed.ID) == "" {
		return nil, errors.New("missing ACP session id")
	}
	return parsed.ConfigOptions, nil
}

// modelChoices flattens the peer's model select options, flat or grouped, with the filter that
// newSession applies, so every returned ID can later be negotiated. The peer's order is kept
// because it usually puts the recommended model first.
func modelChoices(opts []modelOption) (string, []ModelChoice) {
	var current string
	var out []ModelChoice
	seen := map[string]bool{}
	add := func(value string, name, description acpText, group string) {
		if value == "" || seen[value] || len(out) >= maxProbeChoices || domain.ValidateAgentTarget("", value) != nil {
			return
		}
		seen[value] = true
		out = append(out, ModelChoice{
			ID: value, Name: probeText(string(name), 128), Description: probeText(string(description), 512), Group: probeText(group, 128),
		})
	}
	for _, opt := range opts {
		if opt.Category != "model" || opt.Type != "select" || opt.ID == "" {
			continue
		}
		if cur, ok := opt.CurrentValue.(string); ok && current == "" && domain.ValidateAgentTarget("", cur) == nil {
			current = cur
		}
		for _, entry := range opt.Options {
			add(entry.Value, entry.Name, entry.Description, "")
			group := firstNonEmpty(string(entry.Name), string(entry.Group))
			for _, v := range entry.Options {
				add(v.Value, v.Name, v.Description, group)
			}
		}
	}
	return current, out
}

// probeText makes peer-supplied display text safe to show: no control characters, no host paths
// or credentials, bounded length.
func probeText(s string, maxRunes int) string {
	s = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return ' '
		}
		return r
	}, s)
	return truncateRunes(domain.RedactSensitiveText(s), maxRunes)
}

// modelProbeResult is what one successful probe learned about an agent.
type modelProbeResult struct {
	current   string
	models    []apitypes.ACPAgentModelChoice
	checkedAt time.Time
}

type modelProbeEntry struct {
	res     modelProbeResult
	expires time.Time
	seq     uint64
}

type modelProbeCall struct {
	done chan struct{}
	res  modelProbeResult
	err  error
}

// modelProbeCache keeps successful probes for modelCacheTTL, at most modelCacheMax of them, and
// lets identical concurrent probes share one process (single flight). Failures are never cached:
// the user may fix the problem (install the CLI, sign in) and retry at once.
// The zero value is ready to use.
type modelProbeCache struct {
	mu       sync.Mutex
	entries  map[string]modelProbeEntry
	inflight map[string]*modelProbeCall
	seq      uint64

	// Test seams; zero means time.Now and modelProbeTimeout.
	now     func() time.Time
	timeout time.Duration
}

func (c *modelProbeCache) clock() time.Time {
	if c.now != nil {
		return c.now()
	}
	return time.Now()
}

func (c *modelProbeCache) probeTimeout() time.Duration {
	if c.timeout > 0 {
		return c.timeout
	}
	return modelProbeTimeout
}

// probe returns the cached result for key, joins an identical probe that is already running, or
// starts run. cached reports a cache hit. run executes in its own goroutine, so a caller that
// gives up (its context ends) neither blocks on the process nor aborts it for other callers.
func (c *modelProbeCache) probe(ctx context.Context, key string, run func() (modelProbeResult, error)) (res modelProbeResult, cached bool, err error) {
	now := c.clock()
	c.mu.Lock()
	if e, ok := c.entries[key]; ok {
		if now.Before(e.expires) {
			c.mu.Unlock()
			return e.res, true, nil
		}
		delete(c.entries, key)
	}
	call := c.inflight[key]
	if call == nil {
		call = &modelProbeCall{done: make(chan struct{})}
		if c.inflight == nil {
			c.inflight = map[string]*modelProbeCall{}
		}
		c.inflight[key] = call
		go c.finish(key, call, run)
	}
	c.mu.Unlock()
	select {
	case <-call.done:
		return call.res, false, call.err
	case <-ctx.Done():
		return modelProbeResult{}, false, ctx.Err()
	}
}

// finish runs one probe and publishes its outcome to every waiter.
func (c *modelProbeCache) finish(key string, call *modelProbeCall, run func() (modelProbeResult, error)) {
	var res modelProbeResult
	err := errors.New("acp model probe aborted")
	defer func() {
		// This goroutine belongs to no HTTP request, so nothing else would recover a panic here.
		if recover() != nil {
			res, err = modelProbeResult{}, errors.New("acp model probe panicked")
		}
		c.mu.Lock()
		delete(c.inflight, key)
		if err == nil && len(res.models) > 0 {
			c.put(key, res)
		}
		call.res, call.err = res, err
		c.mu.Unlock()
		close(call.done)
	}()
	res, err = run()
}

// put stores res under key, dropping expired entries first and then the oldest until it fits.
// c.mu must be held.
func (c *modelProbeCache) put(key string, res modelProbeResult) {
	now := c.clock()
	if c.entries == nil {
		c.entries = map[string]modelProbeEntry{}
	}
	delete(c.entries, key)
	for k, e := range c.entries {
		if !now.Before(e.expires) {
			delete(c.entries, k)
		}
	}
	for len(c.entries) >= modelCacheMax {
		oldest, oldestSeq := "", uint64(0)
		for k, e := range c.entries {
			if oldest == "" || e.seq < oldestSeq {
				oldest, oldestSeq = k, e.seq
			}
		}
		delete(c.entries, oldest)
	}
	c.seq++
	c.entries[key] = modelProbeEntry{res: res, expires: now.Add(modelCacheTTL), seq: c.seq}
}

// modelProbeKey identifies everything that decides what a probe returns: which agent, how it is
// started, where it runs, which environment it may see, and the agent's last edit.
func modelProbeKey(ag domain.ACPAgent, workdir string) string {
	h := sha256.New()
	put := func(s string) { fmt.Fprintf(h, "%d:%s|", len(s), s) }
	list := func(items []string) {
		put(strconv.Itoa(len(items)))
		for _, it := range items {
			put(it)
		}
	}
	env := slices.Clone(ag.EnvAllowlist)
	slices.Sort(env)
	put(ag.ID)
	put(ag.Command)
	list(ag.Args)
	put(workdir)
	list(env)
	put(ag.UpdatedAt.UTC().Format(time.RFC3339Nano))
	return hex.EncodeToString(h.Sum(nil))
}

// ListAgentModels reports which models an agent offers so a client can show a menu instead of a
// free-text field.
//
// Only acp_stdio agents can be asked; byok, headless_cli and acp_remote agents answer with source
// "preset" and no models, and nothing is started for them. For an acp_stdio agent the peer is
// started with the same guards as a real turn (enabled, command in PATH, validated workdir,
// sanitized environment) but only to read the model option it advertises: see ListModels.
//
// Conditions a client should quietly fall back from (disabled agent, missing command, refused
// workdir, timeout, peer without a model option) are not errors: they return source
// "unavailable" with a user-safe message. Errors are reserved for an unknown agent, an unusable
// store or the caller's own context ending.
func (m *Manager) ListAgentModels(ctx context.Context, idOrSlug string) (apitypes.ACPAgentModelsResponse, error) {
	if m.store == nil {
		return apitypes.ACPAgentModelsResponse{}, domain.NewError(domain.ErrDaemonRequired, "store unavailable")
	}
	ag, err := m.store.GetACPAgent(ctx, idOrSlug)
	if err != nil {
		return apitypes.ACPAgentModelsResponse{}, err
	}
	out := apitypes.ACPAgentModelsResponse{
		ID: ag.ID, Slug: ag.Slug, Source: apitypes.ACPModelsSourcePreset, Models: []apitypes.ACPAgentModelChoice{},
	}
	if ag.Kind != domain.AgentKindACPStdio {
		return out, nil
	}
	unavailable := func(msg string) (apitypes.ACPAgentModelsResponse, error) {
		out.Source = apitypes.ACPModelsSourceUnavailable
		out.Message = domain.RedactSensitiveText(msg)
		out.CheckedAt = time.Now().UTC().Format(time.RFC3339Nano)
		return out, nil
	}
	if !ag.Enabled {
		return unavailable("Agent is disabled.")
	}
	if strings.TrimSpace(ag.Command) == "" {
		return unavailable("Agent command is empty.")
	}
	if _, lpErr := exec.LookPath(ag.Command); lpErr != nil {
		return unavailable("Command not found in PATH.")
	}
	wd, wdErr := ValidateWorkdir(ag.Workdir, ag.AllowedDirs, m.dataDir)
	if wdErr != nil {
		return unavailable("Workdir is not permitted for this agent.")
	}

	timeout := m.modelProbes.probeTimeout()
	res, cached, probeErr := m.modelProbes.probe(ctx, modelProbeKey(ag, wd), func() (modelProbeResult, error) {
		// Detached from the first caller so that it leaving does not kill a probe others wait on;
		// the timeout still bounds the process.
		pctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), timeout)
		defer cancel()
		env := BuildSanitizedEnv(ag.EnvAllowlist)
		if len(env) == 0 {
			// StartStdio hands the child the whole parent environment when Env is empty.
			env = []string{"WEFT_ACP_PROBE=1"}
		}
		current, choices, lmErr := ListModels(pctx, StdioConfig{
			Command: ag.Command, Args: ag.Args, Workdir: wd, Env: env, Timeout: timeout,
		})
		if lmErr != nil {
			return modelProbeResult{}, lmErr
		}
		models := make([]apitypes.ACPAgentModelChoice, len(choices))
		for i, ch := range choices {
			models[i] = apitypes.ACPAgentModelChoice{ID: ch.ID, Name: ch.Name, Description: ch.Description, Group: ch.Group}
		}
		return modelProbeResult{current: current, models: models, checkedAt: time.Now().UTC()}, nil
	})
	if probeErr != nil {
		if ctx.Err() != nil {
			return apitypes.ACPAgentModelsResponse{}, ctx.Err()
		}
		return unavailable(probeFailureMessage(probeErr))
	}
	out.Source = apitypes.ACPModelsSourceProbe
	if cached {
		out.Source = apitypes.ACPModelsSourceCache
	}
	out.Current = res.current
	out.Models = slices.Clone(res.models)
	out.CheckedAt = res.checkedAt.Format(time.RFC3339Nano)
	return out, nil
}

// probeFailureMessage turns a probe error into text that is safe to show: it never repeats what
// the peer or the OS said, because that can contain paths or credentials.
func probeFailureMessage(err error) string {
	switch {
	case errors.Is(err, context.DeadlineExceeded), errors.Is(err, context.Canceled):
		return "Agent did not answer in time."
	case errors.Is(err, ErrNoModelOption):
		return "Agent does not advertise selectable models."
	case errors.Is(err, errProbeHandshake):
		return "Agent did not complete the ACP handshake."
	case errors.Is(err, errProbeSession):
		return "Agent could not open a session (it may need you to sign in)."
	default:
		return "Agent could not be started."
	}
}
