package acp

import (
	"context"
	"encoding/json"
	"path/filepath"
	"slices"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

// This file is the one place that turns an agent's sandbox_mode into what Weft does about it: the
// built-in agent's tool gate, the flags of a headless CLI, the answer to an ACP permission request
// and the support level the API reports. A mode that is not recognised counts as read-only.

// ApprovalModeReadOnly is the gate under which every write is refused; reads run as usual.
const ApprovalModeReadOnly ApprovalMode = "read_only"

// StatusBlockedReadOnly is the tool result status of a write refused under read_only.
const StatusBlockedReadOnly = "blocked_read_only"

// toolStatusDenied is how the timeline and the saved message record a refused action.
const toolStatusDenied = "denied"

// BlockedReadOnlyResult is what a refused write returns to the model. It is not a tool error.
func BlockedReadOnlyResult(tool string) string {
	out, _ := json.Marshal(struct {
		Status  string `json:"status"`
		Tool    string `json:"tool"`
		Message string `json:"message"`
	}{StatusBlockedReadOnly, tool, "This agent is read-only, so nothing was changed. Tell the creator what you would change instead."})
	return string(out)
}

// PermissionSupport says how far Weft can hold an agent to its sandbox_mode.
func PermissionSupport(ag domain.ACPAgent) string {
	switch ag.Kind {
	case domain.AgentKindBYOK:
		return apitypes.ACPPermissionEnforced
	case domain.AgentKindHeadlessCLI:
		if _, ok := cliRules[cliName(ag.Command)]; ok {
			return apitypes.ACPPermissionEnforced
		}
	case domain.AgentKindACPStdio:
		return apitypes.ACPPermissionOnRequest
	case domain.AgentKindACPRemote:
		return apitypes.ACPPermissionRemotePolicy
	}
	return apitypes.ACPPermissionUnsupported
}

// builtinApprovalMode maps sandbox_mode to the built-in agent's tool gate.
func builtinApprovalMode(mode domain.SandboxMode) ApprovalMode {
	switch mode {
	case domain.SandboxWorkspaceWrite:
		return ApprovalModeDirect
	case domain.SandboxConfirmAll:
		return ApprovalModeReview
	}
	return ApprovalModeReadOnly
}

// gateContext attaches that gate to one turn's tool calls. The returned func lists the proposals
// collected for human review, including high-risk operations in direct mode.
func gateContext(ctx context.Context, mode ApprovalMode) (context.Context, func() []domain.AgentProposal) {
	switch mode {
	case ApprovalModeReview, ApprovalModeDirect:
		return withProposalCollector(ctx, mode)
	case ApprovalModeReadOnly:
		ctx = context.WithValue(ctx, approvalCtxKey{}, &approvalState{mode: ApprovalModeReadOnly})
	}
	return ctx, func() []domain.AgentProposal { return nil }
}

// cliRule is how one headless CLI is held to a sandbox_mode. These tools cannot stop to ask in
// print mode, so only workspace_write gets the writing flags. Read-only takes the writing tools
// away: a planning mode is only an instruction, and the creator's own CLI settings can approve what
// it was told not to do.
type cliRule struct {
	readOnly, write []string // what Weft adds
	withValue       []string // conflicting flags, removed together with their value
	alone           []string // conflicting flags, removed on their own
	readOnlyValue   []string // like withValue, but only in the way of the read-only flags
	readOnlyValues  []string // the same for flags whose values add up: all of them go
}

var cliRules = map[string]cliRule{
	"claude": {
		// The = form keeps these two from swallowing the prompt that may follow them.
		readOnly:       []string{"--permission-mode", "dontAsk", "--tools=Read,Glob,Grep,WebFetch,WebSearch", "--disallowedTools=mcp__*"},
		write:          []string{"--permission-mode", "acceptEdits"},
		withValue:      []string{"--permission-mode"},
		alone:          []string{"--dangerously-skip-permissions", "--allow-dangerously-skip-permissions"},
		readOnlyValues: []string{"--tools"},
	},
	// codex also takes -s<value> and a -c override of sandbox_mode; see stripPermissionFlags.
	"codex": {
		readOnly:  []string{"--sandbox", "read-only"},
		write:     []string{"--sandbox", "workspace-write"},
		withValue: []string{"-s", "--sandbox"},
		alone:     []string{"--full-auto", "--dangerously-bypass-approvals-and-sandbox", "--yolo"},
	},
	// agy reads one dash like two. The last --settings wins, so the creator's goes under read-only.
	"agy": {
		readOnly:      []string{"--settings", `{"permissions":{"deny":["write_file(*)","command(*)","execute_url(*)","mcp(*)"]}}`},
		write:         []string{"--mode", "accept-edits"},
		withValue:     []string{"--mode", "-mode"},
		alone:         []string{"--dangerously-skip-permissions", "-dangerously-skip-permissions"},
		readOnlyValue: []string{"--settings", "-settings"},
	},
}

// cliName identifies a command the way buildHeadlessArgs does.
func cliName(command string) string {
	return strings.ToLower(strings.TrimSuffix(filepath.Base(command), filepath.Ext(command)))
}

// permissionArgs returns the argument template of a headless CLI run under mode: conflicting flags
// removed and Weft's own added. Other commands keep their arguments. ownDir says the run is in the
// folder Weft made for the agent. buildHeadlessArgs adds the prompt afterwards, so prompt text is
// never taken for a flag.
func permissionArgs(command string, configured []string, mode domain.SandboxMode, ownDir bool) []string {
	name := cliName(command)
	rule, ok := cliRules[name]
	if !ok {
		return configured
	}
	if len(configured) == 0 {
		configured, _ = buildHeadlessArgs(command, nil, "{{prompt}}")
	}
	add, readOnly := rule.readOnly, mode != domain.SandboxWorkspaceWrite
	if !readOnly {
		add = rule.write
	}
	args := stripPermissionFlags(name, rule, configured, readOnly)
	at := 0
	if name == "codex" {
		// The options belong to the exec subcommand, which a headless run needs.
		if at = codexExecIndex(args) + 1; at == 0 {
			args, at = append([]string{"exec"}, args...), 1
		}
		// codex will not start outside a Git repository. That guards a creator's folder, where the
		// check stays; it is not the sandbox.
		if ownDir && !hasFlag(args, "--skip-git-repo-check") {
			add = slices.Concat(add, []string{"--skip-git-repo-check"})
		}
	}
	return slices.Insert(args, at, add...)
}

// hasFlag reports whether args give flag before "--".
func hasFlag(args []string, flag string) bool {
	for _, a := range args {
		if a == "--" {
			break
		}
		if a == flag {
			return true
		}
	}
	return false
}

// stripPermissionFlags removes the flags that would override the setting, in both the
// "--flag value" and "--flag=value" forms. Everything after "--" is left alone.
func stripPermissionFlags(name string, rule cliRule, args []string, readOnly bool) []string {
	out := make([]string, 0, len(args))
	// takes reports whether args[i] can be the value of the flag before it.
	takes := func(i int) bool {
		return i < len(args) && args[i] != "{{prompt}}" && !strings.HasPrefix(args[i], "-")
	}
	for i := 0; i < len(args); i++ {
		a := args[i]
		if a == "--" {
			return append(out, args[i:]...)
		}
		next := ""
		if i+1 < len(args) {
			next = args[i+1]
		}
		if name == "codex" {
			if n := codexSandboxOverride(a, next); n > 0 {
				i += n - 1
				continue
			}
		}
		flag, _, inline := strings.Cut(a, "=")
		switch {
		case slices.Contains(rule.withValue, flag), readOnly && slices.Contains(rule.readOnlyValue, flag):
			if !inline && takes(i+1) {
				i++
			}
		case readOnly && slices.Contains(rule.readOnlyValues, flag):
			for !inline && takes(i+1) {
				i++
			}
		case slices.Contains(rule.alone, flag):
			// Go's switches take no separate value, so agy would read a following one as a stray.
			if !inline && name == "agy" && (next == "true" || next == "false") {
				i++
			}
		case name == "codex" && strings.HasPrefix(a, "-s"): // -sdanger-full-access
		default:
			out = append(out, a)
		}
	}
	return out
}

// codexSandboxOverride reports how many arguments, starting at a, form a -c / --config override of
// sandbox_mode, which sets the same thing as --sandbox. Other overrides are kept.
func codexSandboxOverride(a, next string) int {
	var override string
	n := 1
	switch {
	case a == "-c" || a == "--config":
		override, n = next, 2
	case strings.HasPrefix(a, "--config="):
		override = strings.TrimPrefix(a, "--config=")
	case strings.HasPrefix(a, "-c"):
		override = strings.TrimPrefix(strings.TrimPrefix(a, "-c"), "=")
	default:
		return 0
	}
	if key, _, _ := strings.Cut(override, "="); strings.TrimSpace(key) != "sandbox_mode" {
		return 0
	}
	return n
}

// codexExecIndex finds the exec subcommand ("e" is its alias), or returns -1.
func codexExecIndex(args []string) int {
	for i, a := range args {
		if a == "--" {
			break
		}
		if a == "exec" || (i == 0 && a == "e") {
			return i
		}
	}
	return -1
}

// changesNothing lists the ACP tool kinds that only look. Every other kind, a missing one
// included, is treated as changing something.
var changesNothing = []string{"read", "search", "think", "fetch"}

// answerPermission decides one session/request_permission. It returns the result to send and the
// report for the call's step: still running when allowed, denied when refused. allow_always is
// never chosen: a standing grant is the creator's to give.
func answerPermission(mode domain.SandboxMode, params json.RawMessage) (map[string]any, StreamChunk) {
	var p struct {
		ToolCall struct {
			ID    acpText `json:"toolCallId"`
			Title acpText `json:"title"`
			Kind  acpText `json:"kind"`
		} `json:"toolCall"`
		Options []struct {
			OptionID acpText `json:"optionId"`
			Kind     acpText `json:"kind"`
		} `json:"options"`
	}
	_ = json.Unmarshal(params, &p) // what cannot be read cannot be allowed
	pick := func(kind acpText) string {
		for _, o := range p.Options {
			if o.Kind == kind && o.OptionID != "" {
				return string(o.OptionID)
			}
		}
		return ""
	}

	kind := string(p.ToolCall.Kind)
	allowed := mode == domain.SandboxWorkspaceWrite || slices.Contains(changesNothing, kind)
	option, status, note := "", toolStatusRunning, "" // an allowed call reports its own result
	if allowed {
		if option = pick("allow_once"); option == "" {
			allowed, note = false, "rejected: no one-time permission was offered"
		}
	} else {
		note = "rejected by the agent's permission setting"
	}
	if !allowed {
		status = toolStatusDenied
		if option = pick("reject_once"); option == "" {
			option = pick("reject_always")
		}
	}
	outcome := map[string]any{"outcome": "cancelled"}
	if option != "" {
		outcome = map[string]any{"outcome": "selected", "optionId": option}
	}

	return map[string]any{"outcome": outcome}, StreamChunk{
		Kind: "tool", toolCall: true, StepID: string(p.ToolCall.ID),
		ToolName: probeText(string(p.ToolCall.Title), 120), ArgsSummary: probeText(kind, 32),
		Status: status, Content: note, ResultPreview: note,
	}
}
