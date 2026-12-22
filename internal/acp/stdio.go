package acp

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os/exec"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// StdioConfig specifies how to spawn an ACP stdio JSON-RPC peer.
type StdioConfig struct {
	Model   string
	Command string
	Args    []string
	Workdir string
	Env     []string
	Timeout time.Duration
}

// StdioClient manages a single ACP JSON-RPC 2.0 stdio subprocess lifecycle.
type StdioClient struct {
	cmd     *exec.Cmd
	stdin   io.WriteCloser
	stdout  io.ReadCloser
	writeMu sync.Mutex
	nextID  atomic.Int64

	pendingMu sync.Mutex
	pending   map[int64]chan RPCFrame

	onChunk  func(StreamChunk)
	readDone chan struct{}
	readErr  error
	closeMu  sync.Once
}

// StartStdio spawns the ACP subprocess and starts reading JSON-RPC frames from stdout.
func StartStdio(ctx context.Context, cfg StdioConfig, onChunk func(StreamChunk)) (*StdioClient, error) {
	if strings.TrimSpace(cfg.Command) == "" {
		return nil, errors.New("acp command is required")
	}
	cmd := exec.Command(cfg.Command, cfg.Args...)
	if cfg.Workdir != "" {
		cmd.Dir = cfg.Workdir
	}
	if len(cfg.Env) > 0 {
		cmd.Env = cfg.Env
	}
	configureProcGroup(cmd)

	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, fmt.Errorf("acp stdin pipe: %w", err)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, fmt.Errorf("acp stdout pipe: %w", err)
	}
	cmd.Stderr = io.Discard

	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("start acp command: %w", err)
	}
	c := &StdioClient{
		cmd:      cmd,
		stdin:    stdin,
		stdout:   stdout,
		pending:  make(map[int64]chan RPCFrame),
		onChunk:  onChunk,
		readDone: make(chan struct{}),
	}
	go c.readLoop()
	go func() {
		select {
		case <-ctx.Done():
			_ = c.Close()
		case <-c.readDone:
		}
	}()
	return c, nil
}

func (c *StdioClient) readLoop() {
	defer close(c.readDone)
	sc := bufio.NewScanner(c.stdout)
	sc.Buffer(make([]byte, 64*1024), 4*1024*1024)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" {
			continue
		}
		var frame RPCFrame
		if err := json.Unmarshal([]byte(line), &frame); err != nil {
			continue
		}
		if frame.ID != nil {
			c.pendingMu.Lock()
			ch, ok := c.pending[*frame.ID]
			if ok {
				delete(c.pending, *frame.ID)
			}
			c.pendingMu.Unlock()
			if ok {
				ch <- frame
				close(ch)
			}
			continue
		}
		if frame.Method == "session/update" && c.onChunk != nil {
			if chunk, ok := ParseSessionUpdate(frame.Params); ok {
				c.onChunk(chunk)
			}
		}
	}
	c.readErr = sc.Err()
	c.pendingMu.Lock()
	for id, ch := range c.pending {
		close(ch)
		delete(c.pending, id)
	}
	c.pendingMu.Unlock()
}

func (c *StdioClient) call(ctx context.Context, method string, params any) (json.RawMessage, error) {
	id := c.nextID.Add(1)
	ch := make(chan RPCFrame, 1)
	c.pendingMu.Lock()
	c.pending[id] = ch
	c.pendingMu.Unlock()

	raw, err := json.Marshal(RPCRequest{JSONRPC: "2.0", ID: &id, Method: method, Params: params})
	if err != nil {
		return nil, err
	}
	c.writeMu.Lock()
	_, wErr := c.stdin.Write(append(raw, '\n'))
	c.writeMu.Unlock()
	if wErr != nil {
		c.pendingMu.Lock()
		delete(c.pending, id)
		c.pendingMu.Unlock()
		return nil, wErr
	}

	select {
	case <-ctx.Done():
		c.pendingMu.Lock()
		delete(c.pending, id)
		c.pendingMu.Unlock()
		return nil, ctx.Err()
	case frame, ok := <-ch:
		if !ok {
			if c.readErr != nil {
				return nil, c.readErr
			}
			return nil, errors.New("acp peer closed stdout before responding")
		}
		if frame.Error != nil {
			return nil, frame.Error
		}
		return frame.Result, nil
	}
}

func (c *StdioClient) notify(method string, params any) {
	raw, err := json.Marshal(RPCRequest{JSONRPC: "2.0", Method: method, Params: params})
	if err != nil {
		return
	}
	c.writeMu.Lock()
	_, _ = c.stdin.Write(append(raw, '\n'))
	c.writeMu.Unlock()
}

// Initialize performs the ACP "initialize" handshake.
func (c *StdioClient) Initialize(ctx context.Context) (json.RawMessage, error) {
	return c.call(ctx, "initialize", map[string]any{
		"protocolVersion": 1,
		"clientInfo":      map[string]any{"name": "weft", "version": "1.1.0"},
		"clientCapabilities": map[string]any{
			"fs": map[string]any{"readTextFile": false, "writeTextFile": false},
		},
	})
}

// NewSession calls ACP "session/new" and returns the peer session ID.
func (c *StdioClient) NewSession(ctx context.Context, cwd string) (string, error) {
	return c.newSession(ctx, cwd, "")
}

// acpText decodes a JSON string and ignores any other JSON type, so descriptive fields that a peer
// sends in an unexpected shape never make session/new fail the way a malformed value does.
type acpText string

func (t *acpText) UnmarshalJSON(b []byte) error {
	var s string
	if json.Unmarshal(b, &s) == nil {
		*t = acpText(s)
	}
	return nil
}

// modelOptionValue is one selectable value of an ACP select option.
type modelOptionValue struct {
	Value       string
	Name        acpText
	Description acpText
}

// modelOptionEntry is either a selectable value or, in ACP's grouped form, a group
// ({group, name, options:[...]}) whose Options are the values it holds.
type modelOptionEntry struct {
	Value       string
	Name        acpText
	Description acpText
	Group       acpText
	Options     []modelOptionValue
}

type modelOption struct {
	ID, Type, Category string
	CurrentValue       any
	Options            []modelOptionEntry
}

func (opt modelOption) offers(model string) bool {
	for _, choice := range opt.Options {
		if choice.Value == model {
			return true
		}
		for _, grouped := range choice.Options {
			if grouped.Value == model {
				return true
			}
		}
	}
	return false
}

// Negotiate the requested model before disclosing any prompt to the peer.
func (c *StdioClient) newSession(ctx context.Context, cwd, model string) (string, error) {
	res, err := c.call(ctx, "session/new", map[string]any{"cwd": cwd, "mcpServers": []any{}})
	if err != nil {
		return "", err
	}
	var parsed struct {
		SessionID, ID string
		ConfigOptions []modelOption
	}
	if json.Unmarshal(res, &parsed) != nil {
		return "", errors.New("invalid ACP session response")
	}
	sessionID := firstNonEmpty(parsed.SessionID, parsed.ID)
	if sessionID == "" {
		return "", errors.New("missing ACP session id")
	}
	if model == "" {
		return sessionID, nil
	}
	for _, opt := range parsed.ConfigOptions {
		if opt.Category != "model" || opt.Type != "select" || opt.ID == "" {
			continue
		}
		if opt.CurrentValue == model {
			return sessionID, nil
		}
		if !opt.offers(model) {
			continue
		}
		reply, err := c.call(ctx, "session/set_config_option", map[string]string{"sessionId": sessionID, "configId": opt.ID, "value": model})
		if err != nil {
			return "", err
		}
		var updated struct{ ConfigOptions []modelOption }
		if json.Unmarshal(reply, &updated) == nil {
			for _, confirmed := range updated.ConfigOptions {
				if confirmed.ID == opt.ID && confirmed.CurrentValue == model {
					return sessionID, nil
				}
			}
		}
		return "", errors.New("ACP peer did not confirm model selection")
	}
	return "", errors.New("ACP peer does not offer selected model")
}

// Prompt sends ACP "session/prompt", streaming notifications via onChunk until completion or cancel.
func (c *StdioClient) Prompt(ctx context.Context, sessionID, text string) (string, error) {
	res, err := c.call(ctx, "session/prompt", map[string]any{
		"sessionId": sessionID,
		"prompt":    []map[string]any{{"type": "text", "text": text}},
	})
	if err != nil {
		if errors.Is(ctx.Err(), context.Canceled) || errors.Is(ctx.Err(), context.DeadlineExceeded) {
			c.Cancel(sessionID)
		}
		return "", err
	}
	var parsed map[string]any
	if json.Unmarshal(res, &parsed) == nil {
		for _, k := range []string{"text", "output", "content"} {
			if t := extractAnyText(parsed[k]); t != "" {
				return t, nil
			}
		}
	}
	return "", nil
}

// Cancel sends a best-effort ACP "session/cancel" notification.
func (c *StdioClient) Cancel(sessionID string) {
	if sessionID == "" {
		return
	}
	c.notify("session/cancel", map[string]any{"sessionId": sessionID})
}

// Close closes stdin, kills the process group, and waits for process exit.
func (c *StdioClient) Close() error {
	var err error
	c.closeMu.Do(func() {
		if c.stdin != nil {
			_ = c.stdin.Close()
		}
		killProcessGroup(c.cmd)
		if c.cmd != nil {
			err = c.cmd.Wait()
		}
	})
	return err
}

// RunACPPrompt executes a full bounded ACP initialize -> session/new -> session/prompt lifecycle.
func RunACPPrompt(ctx context.Context, cfg StdioConfig, prompt string, onChunk func(StreamChunk)) (string, error) {
	timeout := cfg.Timeout
	if timeout <= 0 {
		timeout = 120 * time.Second
	}
	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	var collected strings.Builder
	wrapChunk := func(ch StreamChunk) {
		if ch.Kind == "text" {
			collected.WriteString(ch.Content)
		}
		if onChunk != nil {
			onChunk(ch)
		}
	}
	cli, err := StartStdio(runCtx, cfg, wrapChunk)
	if err != nil {
		return "", err
	}
	defer cli.Close()

	if _, err := cli.Initialize(runCtx); err != nil {
		return "", fmt.Errorf("acp initialize: %w", err)
	}
	sessID, err := cli.newSession(runCtx, cfg.Workdir, cfg.Model)
	if err != nil {
		return "", fmt.Errorf("acp session/new: %w", err)
	}
	finalText, err := cli.Prompt(runCtx, sessID, prompt)
	if err != nil {
		return collected.String(), fmt.Errorf("acp session/prompt: %w", err)
	}
	if collected.Len() == 0 && finalText != "" {
		collected.WriteString(finalText)
		if onChunk != nil {
			onChunk(StreamChunk{Kind: "text", Content: finalText})
		}
	}
	return strings.TrimSpace(collected.String()), nil
}

// ProbeACP verifies that an ACP stdio binary starts and answers "initialize" cleanly.
func ProbeACP(ctx context.Context, cfg StdioConfig) error {
	timeout := cfg.Timeout
	if timeout <= 0 || timeout > 5*time.Second {
		timeout = 5 * time.Second
	}
	probeCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	cli, err := StartStdio(probeCtx, cfg, nil)
	if err != nil {
		return err
	}
	defer cli.Close()
	_, err = cli.Initialize(probeCtx)
	return err
}
