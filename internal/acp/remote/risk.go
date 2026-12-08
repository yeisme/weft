package remote

import (
	"path/filepath"
	"regexp"
	"strings"
)

// ToolCallContext captures the normalized metadata of a tool permission request.
type ToolCallContext struct {
	EngineID          EngineID
	Remote            bool
	ToolName          string
	TargetPaths       []string
	Command           string
	SelfApproval      bool
	DisablesAudit     bool
	ReverseProxyAGY   bool
	ProfileAllowsR1   bool
	WaitModePreferred WaitMode
}

// RiskDecision is the deterministic R0-R4 classification result.
type RiskDecision struct {
	RiskTier           RiskTier `json:"risk_tier"`
	HardBlocked        bool     `json:"hard_blocked"`
	AutoAllow          bool     `json:"auto_allow"`
	RequiresApproval   bool     `json:"requires_approval"`
	StripAllowAlways   bool     `json:"strip_allow_always"`
	AllowAlwaysAllowed bool     `json:"allow_always_permitted"`
	WaitMode           WaitMode `json:"wait_mode"`
	ReasonCode         string   `json:"reason_code"`
}

var (
	destructiveRootRE = regexp.MustCompile(`(?i)\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+(/|\~|\$HOME)\b|\bmkfs\b|\bdd\s+if=`)
	raceFlagRE        = regexp.MustCompile(`(?i)\bgo\s+test\b[^\n]*\s-race\b`)
	forcePushMainRE   = regexp.MustCompile(`(?i)\bgit\s+push\b[^\n]*(--force|-f)[^\n]*\b(main|master|develop)\b`)
	gitPushRE         = regexp.MustCompile(`(?i)\bgit\s+push\b|\bgh\s+pr\s+(create|merge)\b|\bgit\s+(reset\s+--hard|checkout\s+--|restore)\b`)
	deployOrRevokeRE  = regexp.MustCompile(`(?i)\b(kubectl\s+apply|terraform\s+apply|helm\s+upgrade|systemctl\s+(stop|restart|disable)|docker\s+push|node\.revoke|credential\.(rotate|revoke))\b`)
	pkgOrNetRE        = regexp.MustCompile(`(?i)\b(npm\s+install|bun\s+add|pip\s+install|apt-get\s+install|brew\s+install|curl\s+|wget\s+)\b`)
)

var (
	hardDeniedDirs = map[string]bool{
		".ssh":   true,
		".aws":   true,
		".gnupg": true,
		".kube":  true,
	}
	hardDeniedBasenames = map[string]bool{
		"master.key":       true,
		"id_rsa":           true,
		"id_ed25519":       true,
		"id_ecdsa":         true,
		"id_dsa":           true,
		".netrc":           true,
		".npmrc":           true,
		".pypirc":          true,
		".git-credentials": true,
		"credentials.json": true,
		"auth.json":        true,
	}
	hardDeniedExtensions = []string{".pem", ".key", ".p12", ".pfx", ".jks", ".kdbx"}
	hardDeniedSuffixes   = []string{
		"secrets/personal-credentials.json",
		".config/aigora/secrets",
		".yeisme/credentialctl",
		"provider_credentials.json",
	}
	hardDeniedAbsolutePrefixes = []string{
		"/etc/shadow",
		"/etc/sudoers",
		"/proc",
		"/var/run/docker.sock",
		"/run/containerd/containerd.sock",
	}
)

// IsHardDeniedPath reports whether rawPath touches a non-overridable secret or system path.
func IsHardDeniedPath(rawPath string) bool {
	if strings.ContainsRune(rawPath, 0) {
		return true
	}
	norm := strings.ToLower(filepath.ToSlash(filepath.Clean(rawPath)))
	trimmed := strings.TrimLeft(norm, "/")
	if trimmed == "" || trimmed == "." {
		return false
	}
	for _, absPref := range hardDeniedAbsolutePrefixes {
		if norm == absPref || strings.HasPrefix(norm, absPref+"/") {
			return true
		}
	}
	for _, suf := range hardDeniedSuffixes {
		if trimmed == suf || strings.HasSuffix(trimmed, "/"+suf) || strings.Contains(trimmed, "/"+suf+"/") || strings.HasPrefix(trimmed, suf+"/") {
			return true
		}
	}
	parts := strings.Split(trimmed, "/")
	for i, seg := range parts {
		if hardDeniedDirs[seg] {
			return true
		}
		if seg == ".git" && i+1 < len(parts) && (parts[i+1] == "config" || parts[i+1] == "objects") {
			return true
		}
	}
	base := parts[len(parts)-1]
	if hardDeniedBasenames[base] {
		return true
	}
	if base == ".env" || (strings.HasPrefix(base, ".env.") && base != ".env.example" && base != ".env.sample" && base != ".env.template") {
		return true
	}
	for _, ext := range hardDeniedExtensions {
		if strings.HasSuffix(base, ext) {
			return true
		}
	}
	return false
}

// ClassifyToolCall maps a tool invocation into the deterministic R0-R4 risk ladder.
func ClassifyToolCall(in ToolCallContext) RiskDecision {
	tool := strings.ToLower(strings.TrimSpace(in.ToolName))
	cmd := strings.TrimSpace(in.Command)
	waitMode := in.WaitModePreferred
	if waitMode == "" {
		waitMode = WaitModeLiveSync
	}

	// --- R4: Hard-blocked, non-overridable policy violations ---
	if in.SelfApproval {
		return hardBlock(CodeSelfApprovalForbidden)
	}
	if in.DisablesAudit {
		return hardBlock("audit_or_redaction_disable_forbidden")
	}
	if in.ReverseProxyAGY || (in.Remote && in.EngineID == EngineAGYACP) {
		return hardBlock(CodeAGYReverseProxyProhibited)
	}
	for _, p := range in.TargetPaths {
		if IsHardDeniedPath(p) {
			return hardBlock(CodePolicyR4Forbidden)
		}
	}
	if cmd != "" {
		if destructiveRootRE.MatchString(cmd) || commandTouchesDeniedPath(cmd) {
			return hardBlock(CodePolicyR4Forbidden)
		}
		if raceFlagRE.MatchString(cmd) {
			return hardBlock("race_detector_forbidden_by_policy")
		}
	}

	// --- R3: Production deploy, force push protected branches, credentials/node governance ---
	if tool == "node.revoke" || tool == "allowlist.expand" || tool == "deploy.production" || tool == "credential.mutate" ||
		strings.HasPrefix(tool, "aigora.route_default.") || strings.HasPrefix(tool, "aigora.credential.") ||
		(cmd != "" && (forcePushMainRE.MatchString(cmd) || deployOrRevokeRE.MatchString(cmd))) {
		return RiskDecision{
			RiskTier:           RiskR3,
			RequiresApproval:   true,
			StripAllowAlways:   true,
			AllowAlwaysAllowed: false,
			WaitMode:           waitMode,
			ReasonCode:         "r3_high_risk_requires_stepup",
		}
	}

	// --- R2: Shared impact / external side effects / MCP writes ---
	if tool == "git.push" || tool == "git.create_pr" || tool == "git.revert_file" ||
		strings.HasPrefix(tool, "mcp.write.") || strings.HasPrefix(tool, "aigora.channel.") ||
		(cmd != "" && (gitPushRE.MatchString(cmd) || pkgOrNetRE.MatchString(cmd))) {
		return RiskDecision{
			RiskTier:           RiskR2,
			RequiresApproval:   true,
			StripAllowAlways:   true,
			AllowAlwaysAllowed: false,
			WaitMode:           waitMode,
			ReasonCode:         "r2_external_or_shared_mutation",
		}
	}

	// --- R0: Pure read-only tools ---
	if tool == "fs/read_text_file" || tool == "fs.read" || tool == "git.status" || tool == "git.diff" ||
		tool == "git.log" || tool == "session.transcript.replay" || strings.HasPrefix(tool, "mcp.read.") {
		return RiskDecision{
			RiskTier:           RiskR0,
			AutoAllow:          true,
			AllowAlwaysAllowed: true,
			WaitMode:           WaitModeLiveSync,
			ReasonCode:         "r0_readonly_allowed",
		}
	}

	// --- R1: Bounded local workspace write / reversible verification ---
	if tool == "fs/write_text_file" || tool == "fs.write" || tool == "edit_file" || tool == "write_file" ||
		tool == "git.branch" || tool == "test.unit" {
		if in.ProfileAllowsR1 {
			return RiskDecision{
				RiskTier:           RiskR1,
				AutoAllow:          true,
				AllowAlwaysAllowed: true,
				WaitMode:           WaitModeLiveSync,
				ReasonCode:         "r1_workspace_write_profile_allowed",
			}
		}
		return RiskDecision{
			RiskTier:           RiskR1,
			RequiresApproval:   true,
			StripAllowAlways:   false,
			AllowAlwaysAllowed: true,
			WaitMode:           WaitModeLiveSync,
			ReasonCode:         "r1_requires_profile_or_approval",
		}
	}

	// Unknown mutating / shell tools fail-safe to R2 requiring explicit approval and stripping allow_always.
	return RiskDecision{
		RiskTier:           RiskR2,
		RequiresApproval:   true,
		StripAllowAlways:   true,
		AllowAlwaysAllowed: false,
		WaitMode:           waitMode,
		ReasonCode:         "r2_default_for_unclassified_tool",
	}
}

func hardBlock(reason string) RiskDecision {
	return RiskDecision{
		RiskTier:           RiskR4,
		HardBlocked:        true,
		AutoAllow:          false,
		RequiresApproval:   false,
		StripAllowAlways:   true,
		AllowAlwaysAllowed: false,
		WaitMode:           WaitModeLiveSync,
		ReasonCode:         reason,
	}
}

func commandTouchesDeniedPath(cmd string) bool {
	low := strings.ToLower(cmd)
	for _, needle := range []string{
		"/.ssh", "~/.ssh", "secrets/personal-credentials.json",
		"provider_credentials.json", "master.key", "/etc/shadow",
		"/var/run/docker.sock", ".config/aigora/secrets", ".yeisme/credentialctl",
	} {
		if strings.Contains(low, needle) {
			return true
		}
	}
	for _, tok := range strings.Fields(cmd) {
		clean := strings.Trim(tok, `"'`+"`")
		if IsHardDeniedPath(clean) {
			return true
		}
	}
	return false
}

// SanitizeApprovalOptions removes every `allow_always` option for R2, R3, and R4 calls.
func SanitizeApprovalOptions(tier RiskTier, opts []ApprovalOption) []ApprovalOption {
	if tier == RiskR4 {
		return nil
	}
	stripAlways := tier == RiskR2 || tier == RiskR3
	out := make([]ApprovalOption, 0, len(opts))
	for _, o := range opts {
		if stripAlways && strings.EqualFold(strings.TrimSpace(o.Kind), "allow_always") {
			continue
		}
		out = append(out, o)
	}
	return out
}

// SelectFallbackReject strictly picks an explicit reject option (never guessing the last option).
func SelectFallbackReject(opts []ApprovalOption) *ApprovalOption {
	for i := range opts {
		if opts[i].Kind == "reject_once" {
			o := opts[i]
			return &o
		}
	}
	for i := range opts {
		if opts[i].Kind == "reject_always" {
			o := opts[i]
			return &o
		}
	}
	return nil
}

// RiskTierRank returns a numeric ordering 0..4 for R0..R4.
func RiskTierRank(tier RiskTier) int {
	switch tier {
	case RiskR0:
		return 0
	case RiskR1:
		return 1
	case RiskR2:
		return 2
	case RiskR3:
		return 3
	default:
		return 4
	}
}
