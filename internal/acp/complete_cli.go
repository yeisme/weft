package acp

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os/exec"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

// researchCLIArgs builds the whole command line of one call. The arguments configured for the Agent are left out on
// purpose: they could give it its tools back. The prompt goes to stdin.
func researchCLIArgs(cli, model string, search bool, alsoDisable []string) []string {
	if cli == ToolFreeClaude {
		args := []string{"-p", "--output-format", "stream-json", "--verbose"}
		if search {
			// dontAsk refuses every tool that is not allowed by name.
			args = append(args, "--tools", "WebSearch", "--allowedTools", "WebSearch")
		} else {
			args = append(args, "--tools", "")
		}
		// --safe-mode keeps the person's CLAUDE.md, skills, plugins and hooks out of the call; sign-in and model stay.
		args = append(args, "--strict-mcp-config", "--permission-mode", "dontAsk", "--no-session-persistence", "--safe-mode")
		if model != "" {
			args = append(args, "--model", model)
		}
		return args
	}
	web := "disabled"
	if search {
		web = "live"
	}
	args := []string{"exec", "--json", "--ephemeral", "--sandbox", "read-only", "--web-search", web}
	for _, feature := range append([]string{"shell_tool", "unified_exec", "apps", "plugins"}, alsoDisable...) {
		args = append(args, "--disable", feature)
	}
	// The user's config.toml is where MCP servers live; sign-in still comes from CODEX_HOME.
	args = append(args, "--ignore-user-config", "--skip-git-repo-check")
	if model != "" {
		args = append(args, "--model", model)
	}
	return append(args, "-")
}

// codexToolFeatures bring tools of their own. codex refuses to start on a name it does not know, so only the ones the
// installed version lists are switched off.
var codexToolFeatures = []string{"browser_use", "browser_use_external", "computer_use", "image_generation", "multi_agent", "hooks", "goals", "memories", "in_app_browser", "view_image", "sleep_tool", "tool_suggest", "skill_mcp_dependency_install"}

func codexKnownToolFeatures(ctx context.Context, command, dir string, env []string) []string {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, command, "features", "list")
	cmd.Dir, cmd.Env = dir, env
	cmd.WaitDelay = time.Second
	out, err := cmd.Output()
	if err != nil {
		return nil
	}
	listed := map[string]bool{}
	for _, line := range strings.Split(string(out), "\n") {
		if fields := strings.Fields(line); len(fields) > 0 {
			listed[fields[0]] = true
		}
	}
	return slices.DeleteFunc(slices.Clone(codexToolFeatures), func(f string) bool { return !listed[f] })
}

func (m *Manager) completeWithCLI(ctx context.Context, ag domain.ACPAgent, req ToolFreeRequest, res ToolFreeResult) (ToolFreeResult, error) {
	cli := knownCLI(ag.Command)
	ag.Workdir = "" // the folder Weft made for the Agent, never a project of the person's
	dir, _, err := m.agentDir(ag)
	if err != nil {
		return ToolFreeResult{}, err
	}
	env := BuildSanitizedEnv(ag.EnvAllowlist)
	var alsoDisable []string
	if cli == ToolFreeCodex {
		alsoDisable = codexKnownToolFeatures(ctx, ag.Command, dir, env)
	}
	res.Model = firstNonEmpty(req.Model, ag.Model)
	prompt := req.Prompt
	if strings.TrimSpace(req.System) != "" {
		prompt = req.System + "\n\n" + prompt
	}
	answer := &cliAnswer{cli: cli, allowed: []string{}, onText: req.OnText}
	if req.Search {
		answer.allowed = []string{"WebSearch"}
	}
	timeout := time.Duration(ag.TimeoutSec) * time.Second
	if timeout <= 0 {
		timeout = 2 * time.Minute
	}
	err = runResearchCLI(ctx, timeout, ag.Command, researchCLIArgs(cli, res.Model, req.Search, alsoDisable), dir, env, prompt, answer)
	if err != nil {
		return ToolFreeResult{}, err
	}
	res.Text, res.Usage = domain.RedactSensitiveText(answer.text()), answer.usage
	return res, nil
}

// runResearchCLI feeds the prompt to stdin and reads the JSON lines. The process and everything it starts die with ctx.
func runResearchCLI(ctx context.Context, timeout time.Duration, command string, args []string, dir string, env []string, prompt string, answer *cliAnswer) error {
	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	cmd := exec.Command(command, args...)
	cmd.Dir, cmd.Env = dir, env
	cmd.Stdin = strings.NewReader(prompt)
	configureProcGroup(cmd)
	var stderr tail
	lines := &lineWriter{}
	cmd.Stdout, cmd.Stderr = lines, &stderr
	cmd.WaitDelay = 2 * time.Second // a child that keeps the pipes open does not keep us waiting
	var killOnce sync.Once
	kill := func() { killOnce.Do(func() { killProcessGroup(cmd) }) }
	lines.line = func(line []byte) {
		if answer.read(line) {
			kill()
		}
	}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("start %s: %w", answer.cli, err)
	}
	stop := context.AfterFunc(runCtx, kill)
	waitErr := cmd.Wait()
	stop()
	lines.flush()
	switch {
	case ctx.Err() != nil:
		return ctx.Err()
	case answer.keptTools:
		return errors.New("this Agent would not switch off its tools, so nothing was asked of it")
	case runCtx.Err() != nil:
		return fmt.Errorf("%s took longer than %s", answer.cli, timeout)
	case answer.failure != "":
		return errors.New(domain.RedactSensitiveText(answer.failure))
	case waitErr != nil && !errors.Is(waitErr, exec.ErrWaitDelay):
		msg := strings.TrimSpace(stderr.String())
		if msg == "" {
			msg = waitErr.Error()
		}
		return fmt.Errorf("%s failed: %s", answer.cli, domain.RedactSensitiveText(msg))
	case answer.text() == "":
		return fmt.Errorf("%s gave no answer", answer.cli)
	}
	return nil
}

// cliAnswer collects what claude or codex say on their JSON lines.
type cliAnswer struct {
	cli       string
	allowed   []string // the tools that may be there
	keptTools bool
	said      []string // claude: its messages
	result    string   // claude: the closing line; codex: its last message
	failure   string
	usage     domain.AgentUsage
	onText    func(string)
}

func (a *cliAnswer) wrote(text string) {
	if a.onText != nil {
		a.onText(domain.RedactSensitiveText(text))
	}
}

func (a *cliAnswer) text() string {
	if a.result != "" {
		return strings.TrimSpace(a.result)
	}
	return strings.TrimSpace(strings.Join(a.said, "\n\n"))
}

// read takes one line and says whether the process has to be stopped at once.
func (a *cliAnswer) read(line []byte) (stop bool) {
	var l struct {
		Type       string          `json:"type"`
		Subtype    string          `json:"subtype"`
		Tools      []string        `json:"tools"`
		MCPServers []any           `json:"mcp_servers"`
		Message    json.RawMessage `json:"message"`
		Result     string          `json:"result"`
		IsError    bool            `json:"is_error"`
		Item       struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"item"`
		Error struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if json.Unmarshal(bytes.TrimSpace(line), &l) != nil {
		return false
	}
	if usage, ok := cliUsage(line); ok {
		a.usage = a.usage.Add(usage)
	}
	switch l.Type {
	case "system": // claude's opening line says which tools it has
		if l.Subtype == "init" && (len(l.MCPServers) > 0 || slices.ContainsFunc(l.Tools, func(t string) bool { return !slices.Contains(a.allowed, t) })) {
			a.keptTools = true
			return true
		}
	case "assistant":
		var msg struct {
			Content []struct{ Type, Text string } `json:"content"`
		}
		if json.Unmarshal(l.Message, &msg) == nil {
			for _, part := range msg.Content {
				if part.Type == "text" && part.Text != "" {
					a.said = append(a.said, part.Text)
					a.wrote(part.Text)
				}
			}
		}
	case "result":
		if l.IsError {
			a.failure = firstNonEmpty(l.Result, l.Subtype, "claude reported an error")
		} else {
			a.result = l.Result
		}
	case "item.completed":
		if l.Item.Type == "agent_message" && l.Item.Text != "" {
			a.result = l.Item.Text
			a.wrote(l.Item.Text)
		}
	case "turn.failed":
		a.failure = firstNonEmpty(l.Error.Message, "codex could not finish")
	case "error":
		var msg string
		_ = json.Unmarshal(l.Message, &msg)
		a.failure = firstNonEmpty(msg, l.Error.Message, "codex reported an error")
	}
	return false
}

// lineWriter hands every complete line of a stream to line.
type lineWriter struct {
	buf  []byte
	line func([]byte)
}

func (w *lineWriter) Write(p []byte) (int, error) {
	w.buf = append(w.buf, p...)
	for {
		i := bytes.IndexByte(w.buf, '\n')
		if i < 0 {
			break
		}
		w.line(w.buf[:i])
		w.buf = w.buf[i+1:]
	}
	if len(w.buf) > 16<<20 {
		return 0, errors.New("an output line is too long")
	}
	return len(p), nil
}

func (w *lineWriter) flush() {
	if len(w.buf) > 0 {
		w.line(w.buf)
		w.buf = nil
	}
}

// tail keeps the last few kilobytes of what was written: enough to say why a command failed.
type tail struct{ b []byte }

func (t *tail) Write(p []byte) (int, error) {
	t.b = append(t.b, p...)
	if len(t.b) > 4096 {
		t.b = t.b[len(t.b)-4096:]
	}
	return len(p), nil
}

func (t *tail) String() string { return string(t.b) }
