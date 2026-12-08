package remote

import (
	"regexp"
	"sort"
)

// RedactionRuleHit records zero-plaintext per-rule scrub counts for safe telemetry/audit attribution.
type RedactionRuleHit struct {
	RuleKind string `json:"rule_kind"`
	Action   string `json:"action"` // "mask" | "block"
	Count    int    `json:"count"`
}

// RedactionSummary aggregates zero-plaintext scrub counts without leaking matched values.
type RedactionSummary struct {
	TotalRedactions int                `json:"total_redactions"`
	RulesHit        []RedactionRuleHit `json:"rules_hit"`
}

type scrubRule struct {
	kind        string
	re          *regexp.Regexp
	replacement string
}

// 14 pre-compiled deterministic RE2 rules executed before ANY prompt/event/diff crosses remote ACP.
var defaultScrubRules = []scrubRule{
	{
		kind:        "pem_private_key",
		re:          regexp.MustCompile(`(?s)-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----.*?-----END [A-Z0-9 ]*PRIVATE KEY-----`),
		replacement: "[redacted:pem_private_key]",
	},
	{
		kind:        "auth_header",
		re:          regexp.MustCompile(`(?i)\b(authorization|proxy-authorization)\s*:\s*(?:bearer|basic|token)\s+[^\r\n\s,;"]+`),
		replacement: "$1: [redacted:auth_header]",
	},
	{
		kind:        "cookie_header",
		re:          regexp.MustCompile(`(?i)\b(cookie|set-cookie)\s*:\s*[^\r\n]+`),
		replacement: "$1: [redacted:cookie_header]",
	},
	{
		kind:        "api_key_header",
		re:          regexp.MustCompile(`(?i)\b(x-api-key|x-goog-api-key)\s*:\s*[^\r\n\s,;"]+`),
		replacement: "$1: [redacted:api_key_header]",
	},
	{
		kind:        "aigora_key",
		re:          regexp.MustCompile(`\b(?:aig_live|aig_test|lgw)_[A-Za-z0-9_-]{8,}\b`),
		replacement: "[redacted:aigora_key]",
	},
	{
		kind:        "enrollment_token",
		re:          regexp.MustCompile(`\benr_[A-Za-z0-9_-]{4,}\.[A-Za-z0-9._-]{12,}\b`),
		replacement: "[redacted:enrollment_token]",
	},
	{
		kind:        "anthropic_key",
		re:          regexp.MustCompile(`\bsk-ant-[A-Za-z0-9_-]{12,}\b`),
		replacement: "[redacted:anthropic_key]",
	},
	{
		kind:        "openai_key",
		re:          regexp.MustCompile(`\bsk-(?:proj-)?[A-Za-z0-9_-]{16,}\b`),
		replacement: "[redacted:openai_key]",
	},
	{
		kind:        "github_token",
		re:          regexp.MustCompile(`\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b`),
		replacement: "[redacted:github_token]",
	},
	{
		kind:        "aws_access_key",
		re:          regexp.MustCompile(`\bAKIA[0-9A-Z]{16}\b`),
		replacement: "[redacted:aws_access_key]",
	},
	{
		kind:        "gcp_api_key",
		re:          regexp.MustCompile(`\bAIza[0-9A-Za-z\-_]{35}\b`),
		replacement: "[redacted:gcp_api_key]",
	},
	{
		kind:        "jwt_token",
		re:          regexp.MustCompile(`\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b`),
		replacement: "[redacted:jwt_token]",
	},
	{
		kind:        "signed_url_param",
		re:          regexp.MustCompile(`(?i)([?&](?:X-Amz-Signature|X-Amz-Credential|X-Goog-Signature|X-Goog-Credential|access_token|api_key|sig|signature)=)[^&\s"'<>]+`),
		replacement: "${1}[redacted:signed_url_param]",
	},
	{
		kind:        "generic_secret_kv",
		re:          regexp.MustCompile(`(?i)((?:api[_-]?key|client[_-]?secret|access[_-]?token|refresh[_-]?token|secret[_-]?key|password|passwd)["']?\s*[:=]\s*)(?:"[^"\r\n]{4,}"|'[^'\r\n]{4,}'|[^\s,;&"']{6,})`),
		replacement: "${1}[redacted:secret]",
	},
}

// Scrubber strips credentials, signed URLs, private keys, and hard-denied file contents
// before any payload is transmitted over remote ACP.
type Scrubber struct {
	rules []scrubRule
}

func NewScrubber() *Scrubber {
	return &Scrubber{rules: defaultScrubRules}
}

// RuleCount returns the number of compiled RE2 scrubbing rules.
func (s *Scrubber) RuleCount() int {
	if s == nil {
		return len(defaultScrubRules)
	}
	return len(s.rules)
}

// ScrubText redacts all sensitive patterns from input and returns a zero-plaintext RedactionSummary.
func (s *Scrubber) ScrubText(input string) (string, RedactionSummary) {
	if s == nil {
		s = NewScrubber()
	}
	if input == "" {
		return "", RedactionSummary{RulesHit: []RedactionRuleHit{}}
	}
	out := input
	counts := map[string]int{}
	for _, rule := range s.rules {
		matches := rule.re.FindAllStringIndex(out, -1)
		if len(matches) == 0 {
			continue
		}
		counts[rule.kind] += len(matches)
		out = rule.re.ReplaceAllString(out, rule.replacement)
	}
	return out, buildSummary(counts)
}

// ScrubDiffEntry redacts a diff path and patch excerpt. If path hits the hard denylist,
// both path and patch are replaced outright.
func (s *Scrubber) ScrubDiffEntry(path, patch string) (safePath, safePatch string, summary RedactionSummary) {
	if IsHardDeniedPath(path) {
		return "[redacted:sensitive_path]", "[redacted:sensitive_file_content]", RedactionSummary{
			TotalRedactions: 1,
			RulesHit:        []RedactionRuleHit{{RuleKind: "hard_denied_path", Action: "block", Count: 1}},
		}
	}
	p1, s1 := s.ScrubText(path)
	p2, s2 := s.ScrubText(patch)
	return p1, p2, MergeRedactionSummaries(s1, s2)
}

// MergeRedactionSummaries combines multiple zero-plaintext hit summaries deterministically.
func MergeRedactionSummaries(list ...RedactionSummary) RedactionSummary {
	counts := map[string]RedactionRuleHit{}
	for _, sum := range list {
		for _, h := range sum.RulesHit {
			key := h.RuleKind + "|" + h.Action
			cur := counts[key]
			cur.RuleKind = h.RuleKind
			cur.Action = h.Action
			cur.Count += h.Count
			counts[key] = cur
		}
	}
	keys := make([]string, 0, len(counts))
	for k := range counts {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	out := RedactionSummary{RulesHit: make([]RedactionRuleHit, 0, len(keys))}
	for _, k := range keys {
		h := counts[k]
		out.TotalRedactions += h.Count
		out.RulesHit = append(out.RulesHit, h)
	}
	return out
}

func buildSummary(counts map[string]int) RedactionSummary {
	if len(counts) == 0 {
		return RedactionSummary{RulesHit: []RedactionRuleHit{}}
	}
	keys := make([]string, 0, len(counts))
	for k := range counts {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	out := RedactionSummary{RulesHit: make([]RedactionRuleHit, 0, len(keys))}
	for _, k := range keys {
		c := counts[k]
		out.TotalRedactions += c
		out.RulesHit = append(out.RulesHit, RedactionRuleHit{
			RuleKind: k,
			Action:   "mask",
			Count:    c,
		})
	}
	return out
}
