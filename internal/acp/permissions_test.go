package acp

import (
	"context"
	"slices"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

// The exact argument list each CLI is started with, per mode, with conflicting input.
func TestPermissionArgs(t *testing.T) {
	ro, review, ws := domain.SandboxReadOnly, domain.SandboxConfirmAll, domain.SandboxWorkspaceWrite
	const (
		own          = true
		chosen       = false
		claudeRO     = "--permission-mode dontAsk --tools=Read,Glob,Grep,WebFetch,WebSearch --disallowedTools=mcp__*"
		claudeRW     = "--permission-mode acceptEdits"
		claudeStream = "-p --output-format stream-json --verbose"
		agyRO        = `--settings {"permissions":{"deny":["write_file(*)","command(*)","execute_url(*)","mcp(*)"]}}`
	)
	fields := strings.Fields
	join := func(parts ...string) []string { return fields(strings.Join(parts, " ")) }
	for _, tc := range []struct {
		name    string
		command string
		args    []string
		mode    domain.SandboxMode
		ownDir  bool
		want    []string // the whole argument list; "PROMPT" is where the prompt lands
	}{
		// claude
		{"claude defaults read-only", "claude", nil, ro, chosen, join(claudeRO, claudeStream, "PROMPT")},
		{"claude defaults confirm_all", "claude", nil, review, chosen, join(claudeRO, claudeStream, "PROMPT")},
		{"claude defaults workspace_write", "claude", nil, ws, chosen, join(claudeRW, claudeStream, "PROMPT")},
		{"claude unset mode", "claude", nil, "", chosen, join(claudeRO, claudeStream, "PROMPT")},
		{"claude in its own folder", "claude", nil, ro, own, join(claudeRO, claudeStream, "PROMPT")},
		{"claude flag value", "claude", fields("-p {{prompt}} --permission-mode bypassPermissions --dangerously-skip-permissions --tools Bash Edit Write"), ro, chosen,
			join(claudeRO, "-p PROMPT")},
		{"claude flag=value", "claude", fields("-p --permission-mode=bypassPermissions --allow-dangerously-skip-permissions --dangerously-skip-permissions=true --tools=Bash,Edit"), review, chosen,
			join(claudeRO, "-p PROMPT")},
		{"claude tool list stops at the next flag", "claude", fields("--tools Bash Edit --model opus -p"), ro, chosen, join(claudeRO, "--model opus -p PROMPT")},
		{"claude tool list stops at the prompt", "claude", fields("-p --tools Bash {{prompt}}"), ro, chosen, join(claudeRO, "-p PROMPT")},
		{"claude empty tool list", "claude", []string{"--tools", "", "-p"}, ro, chosen, join(claudeRO, "-p PROMPT")},
		{"claude after =, a value is not part of the list", "claude", fields("-p --tools=Bash keep-me"), ro, chosen, join(claudeRO, "-p keep-me PROMPT")},
		{"claude keeps its own tools when writing", "claude", fields("-p {{prompt}} --permission-mode plan --tools Bash Edit"), ws, chosen,
			join(claudeRW, "-p PROMPT --tools Bash Edit")},
		{"claude strips bypass flags when writing", "claude", fields("-p {{prompt}} --permission-mode=bypassPermissions --dangerously-skip-permissions --tools=Bash"), ws, chosen,
			join(claudeRW, "-p PROMPT --tools=Bash")},
		{"claude after --", "claude", fields("--dangerously-skip-permissions -- --permission-mode x --tools y"), ro, chosen,
			join(claudeRO, "-- --permission-mode x --tools y PROMPT")},
		{"claude flag missing its value", "claude", fields("--permission-mode --model opus"), ro, chosen, join(claudeRO, "--model opus PROMPT")},
		{"claude by path", "/opt/homebrew/bin/claude", fields("-p"), ro, chosen, join(claudeRO, "-p PROMPT")},
		{"claude on Windows", "Claude.EXE", fields("-p"), ro, chosen, join(claudeRO, "-p PROMPT")},

		// claude needs --verbose beside stream-json in print mode
		{"claude registered without --verbose", "claude", fields("-p --output-format stream-json"), ws, chosen, join(claudeRW, claudeStream, "PROMPT")},
		{"claude --print and =", "claude", fields("--print --output-format=stream-json"), ws, chosen, join(claudeRW, "--print --output-format=stream-json --verbose PROMPT")},
		{"claude already verbose", "claude", fields("-p --verbose --output-format stream-json"), ws, chosen, join(claudeRW, "-p --verbose --output-format stream-json PROMPT")},
		{"claude verbose around the prompt", "claude", fields("-p {{prompt}} --output-format stream-json"), ws, chosen,
			join(claudeRW, "-p PROMPT --output-format stream-json --verbose")},
		{"claude other output format", "claude", fields("-p --output-format json"), ws, chosen, join(claudeRW, "-p --output-format json PROMPT")},
		{"claude stream-json outside print mode", "claude", fields("--output-format stream-json"), ws, chosen, join(claudeRW, "--output-format stream-json PROMPT")},
		{"claude stream-json only after --", "claude", fields("-p -- --output-format stream-json"), ws, chosen, join(claudeRW, "-p -- --output-format stream-json PROMPT")},

		// codex
		{"codex defaults read-only", "codex", nil, ro, chosen, fields("exec --sandbox read-only --json PROMPT")},
		{"codex defaults confirm_all", "codex", nil, review, chosen, fields("exec --sandbox read-only --json PROMPT")},
		{"codex defaults workspace_write", "codex", nil, ws, chosen, fields("exec --sandbox workspace-write --json PROMPT")},
		{"codex own folder read-only", "codex", nil, ro, own, fields("exec --sandbox read-only --skip-git-repo-check --json PROMPT")},
		{"codex own folder workspace_write", "codex", nil, ws, own, fields("exec --sandbox workspace-write --skip-git-repo-check --json PROMPT")},
		{"codex own folder, check already skipped", "codex", fields("exec --skip-git-repo-check --json"), ro, own, fields("exec --sandbox read-only --skip-git-repo-check --json PROMPT")},
		{"codex own folder, missing exec", "codex", fields("--json"), ro, own, fields("exec --sandbox read-only --skip-git-repo-check --json PROMPT")},
		{"codex chosen folder keeps the creator's flag", "codex", fields("exec --skip-git-repo-check"), ro, chosen, fields("exec --sandbox read-only --skip-git-repo-check PROMPT")},
		{"codex flag value", "codex", fields("exec --json --sandbox danger-full-access --full-auto -s danger-full-access"), ro, chosen, fields("exec --sandbox read-only --json PROMPT")},
		{"codex flag=value and before exec", "codex", fields("--sandbox=danger-full-access --dangerously-bypass-approvals-and-sandbox --yolo exec -s=danger-full-access --json"), ro, chosen,
			fields("exec --sandbox read-only --json PROMPT")},
		{"codex attached short value", "codex", fields("exec -sdanger-full-access --json"), ro, chosen, fields("exec --sandbox read-only --json PROMPT")},
		{"codex yolo alias when writing", "codex", fields("exec --yolo --json"), ws, chosen, fields("exec --sandbox workspace-write --json PROMPT")},
		{"codex sandbox_mode overrides", "codex", []string{"-c", `sandbox_mode="danger-full-access"`, "exec",
			"-csandbox_mode=danger-full-access", "-c=sandbox_mode=x", "--config", "sandbox_mode=x", "--config=sandbox_mode=x", "-c", " sandbox_mode =x"}, ro, chosen,
			fields("exec --sandbox read-only PROMPT")},
		{"codex keeps other overrides", "codex", fields("exec -c model=o3 -cmodel_reasoning_effort=high --config sandbox_workspace_write.network_access=true --config=approval_policy=never"), ro, chosen,
			fields("exec --sandbox read-only -c model=o3 -cmodel_reasoning_effort=high --config sandbox_workspace_write.network_access=true --config=approval_policy=never PROMPT")},
		{"codex missing exec", "codex", fields("--json --full-auto"), ro, chosen, fields("exec --sandbox read-only --json PROMPT")},
		{"codex only a stripped flag", "codex", fields("--yolo"), ro, chosen, fields("exec --sandbox read-only PROMPT")},
		{"codex exec alias", "codex", fields("e --json"), ro, chosen, fields("e --sandbox read-only --json PROMPT")},
		{"codex after --", "codex", fields("exec -- --yolo -s x"), ro, chosen, fields("exec --sandbox read-only -- --yolo -s x PROMPT")},
		{"codex exec only after --", "codex", fields("-- exec"), ro, chosen, fields("exec --sandbox read-only -- exec PROMPT")},
		{"codex with a model before exec", "codex", fields("--model gpt exec --json"), ro, chosen, fields("--model gpt exec --sandbox read-only --json PROMPT")},

		// agy
		{"agy defaults read-only", "agy", nil, ro, chosen, join(agyRO, "--prompt PROMPT")},
		{"agy defaults confirm_all", "agy", nil, review, chosen, join(agyRO, "--prompt PROMPT")},
		{"agy defaults workspace_write", "agy", nil, ws, chosen, fields("--mode accept-edits --prompt PROMPT")},
		{"agy in its own folder", "agy", nil, ro, own, join(agyRO, "--prompt PROMPT")},
		{"agy flag value", "agy", fields("--mode accept-edits --dangerously-skip-permissions --settings mine.json --prompt"), ro, chosen, join(agyRO, "--prompt PROMPT")},
		{"agy flag=value", "agy", fields("--mode=accept-edits --dangerously-skip-permissions=true --settings={} --prompt"), ro, chosen, join(agyRO, "--prompt PROMPT")},
		{"agy single dash", "agy", fields("-mode accept-edits -mode=accept-edits -dangerously-skip-permissions -settings mine.json -settings=mine.json --prompt"), review, chosen,
			join(agyRO, "--prompt PROMPT")},
		{"agy switch with a stray value", "agy", fields("-dangerously-skip-permissions false --prompt"), ro, chosen, join(agyRO, "--prompt PROMPT")},
		{"agy slash command flag is kept", "agy", fields("--disable-slash-commands --prompt"), ro, chosen, join(agyRO, "--disable-slash-commands --prompt PROMPT")},
		{"agy keeps its own settings when writing", "agy", fields("--settings mine.json -settings=x --mode=plan -dangerously-skip-permissions --prompt"), ws, chosen,
			fields("--mode accept-edits --settings mine.json -settings=x --prompt PROMPT")},
		{"agy after --", "agy", fields("-- --dangerously-skip-permissions --settings x"), ro, chosen, join(agyRO, "-- --dangerously-skip-permissions --settings x PROMPT")},

		// everything else is left as configured; these read the prompt from stdin
		{"gemini is left alone", "gemini", fields("--yolo --approval-mode yolo -y"), ro, own, fields("--yolo --approval-mode yolo -y")},
		{"gemini without arguments", "gemini", nil, ro, chosen, nil},
		{"unknown CLI", "my-agent", fields("--yolo --sandbox x --dangerously-skip-permissions"), ro, own, fields("--yolo --sandbox x --dangerously-skip-permissions")},
		{"unknown CLI workspace_write", "my-agent", fields("run"), ws, chosen, fields("run")},
		{"unknown CLI without arguments", "my-agent", nil, ro, chosen, nil},
		{"name that only starts like one", "claude-code-router", fields("-p --output-format stream-json"), ro, chosen, fields("-p --output-format stream-json")},
	} {
		t.Run(tc.name, func(t *testing.T) {
			configured := slices.Clone(tc.args)
			got, _ := buildHeadlessArgs(tc.command, permissionArgs(tc.command, tc.args, tc.mode, tc.ownDir), "PROMPT")
			if !slices.Equal(got, tc.want) {
				t.Fatalf("args = %q\nwant   %q", got, tc.want)
			}
			if !slices.Equal(tc.args, configured) {
				t.Fatalf("configured arguments were modified: %q", tc.args)
			}
			if _, known := cliRules[cliName(tc.command)]; !known {
				return
			}
			// No bypass flag survives, and Weft never adds one.
			for _, a := range got {
				if a == "--" {
					break
				}
				flag, value, _ := strings.Cut(strings.TrimLeft(a, "-"), "=")
				switch flag {
				case "dangerously-skip-permissions", "allow-dangerously-skip-permissions", "dangerously-bypass-approvals-and-sandbox",
					"yolo", "full-auto", "bypassPermissions", "danger-full-access":
					t.Fatalf("bypass flag %q in %q", a, got)
				}
				if value == "bypassPermissions" || value == "danger-full-access" {
					t.Fatalf("bypass value %q in %q", a, got)
				}
			}
		})
	}
}

// The prompt is added after the flags are settled, so prompt text is never stripped or obeyed.
func TestPermissionArgsLeaveThePromptAlone(t *testing.T) {
	for _, tc := range []struct{ command, prompt string }{
		{"claude", "--dangerously-skip-permissions"}, {"claude", "--tools"}, {"claude", "--verbose"},
		{"codex", "--yolo"}, {"codex", "--skip-git-repo-check"}, {"agy", "--settings"}, {"claude", "-s"},
	} {
		for _, configured := range [][]string{nil, {"{{prompt}}"}} {
			args, viaStdin := buildHeadlessArgs(tc.command, permissionArgs(tc.command, configured, domain.SandboxReadOnly, true), tc.prompt)
			if viaStdin || args[len(args)-1] != tc.prompt {
				t.Fatalf("%s: prompt %q lost: %q (stdin=%v)", tc.command, tc.prompt, args, viaStdin)
			}
		}
	}
}

func TestPermissionSupport(t *testing.T) {
	for _, tc := range []struct {
		kind    domain.ACPAgentKind
		command string
		want    string
	}{
		{domain.AgentKindBYOK, "", apitypes.ACPPermissionEnforced},
		{domain.AgentKindHeadlessCLI, "claude", apitypes.ACPPermissionEnforced},
		{domain.AgentKindHeadlessCLI, "/usr/local/bin/codex", apitypes.ACPPermissionEnforced},
		{domain.AgentKindHeadlessCLI, "agy", apitypes.ACPPermissionEnforced},
		{domain.AgentKindHeadlessCLI, "gemini", apitypes.ACPPermissionUnsupported},
		{domain.AgentKindHeadlessCLI, "opencode", apitypes.ACPPermissionUnsupported},
		{domain.AgentKindHeadlessCLI, "", apitypes.ACPPermissionUnsupported},
		{domain.AgentKindACPStdio, "claude", apitypes.ACPPermissionOnRequest},
		{domain.AgentKindACPRemote, "", apitypes.ACPPermissionRemotePolicy},
	} {
		if got := PermissionSupport(domain.ACPAgent{Kind: tc.kind, Command: tc.command}); got != tc.want {
			t.Errorf("PermissionSupport(%s %q) = %q, want %q", tc.kind, tc.command, got, tc.want)
		}
	}
}

func TestBuiltinApprovalGate(t *testing.T) {
	for _, tc := range []struct {
		mode domain.SandboxMode
		want ApprovalMode
	}{
		{domain.SandboxReadOnly, ApprovalModeReadOnly},
		{domain.SandboxConfirmAll, ApprovalModeReview},
		{domain.SandboxWorkspaceWrite, ApprovalModeDirect},
		{"", ApprovalModeReadOnly},
		{"everything", ApprovalModeReadOnly},
	} {
		ctx, proposals := gateContext(context.Background(), builtinApprovalMode(tc.mode))
		if got := ApprovalModeFromContext(ctx); got != tc.want || len(proposals()) != 0 {
			t.Errorf("sandbox %q gates as %q, want %q", tc.mode, got, tc.want)
		}
	}
}

// A refused write is recorded as denied, in the live step and the saved call alike, and it
// produces no artifact even when the arguments name the thing it would have changed.
func TestBlockedReadOnlyResult(t *testing.T) {
	out := BlockedReadOnlyResult("weft_prototype_manage")
	if !strings.HasPrefix(out, `{"status":"blocked_read_only","tool":"weft_prototype_manage","message":`) {
		t.Fatalf("result = %s", out)
	}
	if got := toolStatusFromOutput(out, false); got != "denied" {
		t.Fatalf("status = %q", got)
	}
	for tool, args := range map[string]map[string]any{
		"weft_prototype_manage": {"action": "autofix", "prototype_id": "prt_1"},
		"weft_project_manage":   {"action": "patch_doc", "project_id": "prj_1"},
		"weft_task_manage":      {"action": "delete", "task_id": "tsk_1"},
	} {
		if got := extractToolArtifacts(tool, args, out, false); len(got) != 0 {
			t.Errorf("%s: blocked call produced artifacts %+v", tool, got)
		}
	}
}
