// Package evalgate adapts yeisme-craft-kit/sdk/go/evalkit's policy and approval
// contract. Weft owns the SQLite transaction and derives risk from live targets.
package evalgate

import (
	"context"
	"strings"
	"time"
)

// Canonical schema version constants aligned with sdk/schemas/*.json.
const (
	ShowcaseSchemaVersion = "craft-eval.showcase.v1"
	ApprovalSchemaVersion = "craft-eval.approval.v1"
	ModulesSchemaVersion  = "craft-eval.modules.v1"
)

// RiskTier classifies agent actions into L0 (read-only), L1 (reversible draft), or L2 (explicit approval).
type RiskTier string

const (
	TierL0 RiskTier = "L0"
	TierL1 RiskTier = "L1"
	TierL2 RiskTier = "L2"
)

// BlastRadius describes the scope and reversibility of an agent action.
type BlastRadius struct {
	Scope         string   `json:"scope"`
	FilesAffected int      `json:"files_affected,omitempty"`
	Reversible    bool     `json:"reversible"`
	Targets       []string `json:"targets,omitempty"`
}

// EstimatedCost represents monetary or compute cost shown on an approval card.
type EstimatedCost struct {
	Amount   float64 `json:"amount"`
	Currency string  `json:"currency"`
	Label    string  `json:"label,omitempty"`
}

// ApprovalPreview carries opaque asset IDs or safe text diffs (never raw host filesystem paths).
type ApprovalPreview struct {
	Kind          string `json:"kind"`
	BeforeAssetID string `json:"before_asset_id,omitempty"`
	AfterAssetID  string `json:"after_asset_id,omitempty"`
	BeforeURL     string `json:"before_url,omitempty"`
	AfterURL      string `json:"after_url,omitempty"`
	BeforeText    string `json:"before_text,omitempty"`
	AfterText     string `json:"after_text,omitempty"`
	BeforeLabel   string `json:"before_label,omitempty"`
	AfterLabel    string `json:"after_label,omitempty"`
}

// JudgeReport records the two-tier fast/slow evaluator outcome.
type JudgeReport struct {
	FastPassed   bool     `json:"fast_passed"`
	FastAttempts int      `json:"fast_attempts"`
	SlowStatus   string   `json:"slow_status"`
	Notes        []string `json:"notes,omitempty"`
	SlowScore    float64  `json:"slow_score,omitempty"`
	Reason       string   `json:"reason,omitempty"`
}

// TasteRuleInput captures a reusable preference entered when rejecting an agent output.
type TasteRuleInput struct {
	Domain     string   `json:"domain,omitempty"`
	Scope      string   `json:"scope,omitempty"`
	Preference string   `json:"preference"`
	Tags       []string `json:"tags,omitempty"`
}

// ApprovalDecision records a human approve, reject (with optional taste rule), or rollback action.
type ApprovalDecision struct {
	ApprovalID string          `json:"approval_id"`
	Action     string          `json:"action"`
	Actor      string          `json:"actor,omitempty"`
	Reason     string          `json:"reason,omitempty"`
	TasteRule  *TasteRuleInput `json:"taste_rule,omitempty"`
	DecidedAt  string          `json:"decided_at,omitempty"`
}

// ApprovalCard is the canonical craft-eval.approval.v1 card rendered by native clients.
type ApprovalCard struct {
	SchemaVersion string            `json:"schema_version,omitempty"`
	ID            string            `json:"id"`
	RunID         string            `json:"run_id,omitempty"`
	UnitID        string            `json:"unit_id,omitempty"`
	Action        string            `json:"action"`
	Title         string            `json:"title"`
	Summary       string            `json:"summary"`
	Tier          RiskTier          `json:"tier"`
	RiskTier      RiskTier          `json:"risk_tier,omitempty"`
	Status        string            `json:"status"`
	BlastRadius   BlastRadius       `json:"blast_radius"`
	CanRollback   bool              `json:"can_rollback,omitempty"`
	EstimatedCost *EstimatedCost    `json:"estimated_cost,omitempty"`
	Preview       *ApprovalPreview  `json:"preview,omitempty"`
	Judge         *JudgeReport      `json:"judge,omitempty"`
	SnapshotID    string            `json:"snapshot_id,omitempty"`
	CreatedAt     string            `json:"created_at"`
	DecidedAt     string            `json:"decided_at,omitempty"`
	Decision      *ApprovalDecision `json:"decision,omitempty"`
}

// ActionRequest is the input submitted to Engine.EvaluateAction.
type ActionRequest struct {
	RunID         string           `json:"run_id,omitempty"`
	UnitID        string           `json:"unit_id,omitempty"`
	Domain        string           `json:"domain,omitempty"`
	Action        string           `json:"action"`
	Title         string           `json:"title"`
	Summary       string           `json:"summary,omitempty"`
	BlastRadius   BlastRadius      `json:"blast_radius"`
	EstimatedCost *EstimatedCost   `json:"estimated_cost,omitempty"`
	Preview       *ApprovalPreview `json:"preview,omitempty"`
	SnapshotID    string           `json:"snapshot_id,omitempty"`
}

// PolicyConfig governs L0/L1/L2 classification and two-tier fast/slow judge execution.
type PolicyConfig struct {
	Project           string
	Domain            string
	Wave              string
	L0Actions         []string
	L2Actions         []string
	MaxFastRetries    int
	SlowJudgeTimeout  time.Duration
	PaidCostThreshold float64
	MaxAutoFiles      int
	MinSlowScore      float64
}

// DefaultPolicy returns safe Creation OS defaults: <=2 silent fast retries and 15s slow judge timeout.
func DefaultPolicy() PolicyConfig {
	return PolicyConfig{
		Project: "weft",
		Domain:  "software",
		Wave:    "Wave 1",
		L0Actions: []string{
			"read", "search", "analyze", "inspect", "lint", "preview",
		},
		L2Actions: []string{
			"delete", "overwrite_master", "paid_generate", "redraw_all",
			"publish", "rewrite_chapter", "reset_rules",
		},
		MaxFastRetries:    2,
		SlowJudgeTimeout:  15 * time.Second,
		PaidCostThreshold: 0.01,
		MaxAutoFiles:      3,
		MinSlowScore:      80.0,
	}
}

type Engine struct{ Policy PolicyConfig }

func (e *Engine) Classify(req ActionRequest) RiskTier {
	act := strings.ToLower(strings.TrimSpace(req.Action))
	for _, l2 := range e.Policy.L2Actions {
		if act == strings.ToLower(l2) || strings.HasPrefix(act, strings.ToLower(l2)+".") {
			return TierL2
		}
	}
	if !req.BlastRadius.Reversible {
		return TierL2
	}
	if req.EstimatedCost != nil && req.EstimatedCost.Amount >= e.Policy.PaidCostThreshold {
		return TierL2
	}
	if e.Policy.MaxAutoFiles > 0 && req.BlastRadius.FilesAffected > e.Policy.MaxAutoFiles {
		return TierL2
	}
	for _, l0 := range e.Policy.L0Actions {
		p := strings.ToLower(l0)
		if act == p || strings.HasPrefix(act, p+".") || strings.HasPrefix(act, p+"_") {
			return TierL0
		}
	}
	return TierL1
}

// LocalEdit limits automatic edits to one short passage. A whole replacement
// of existing prose always needs review, even if it fits the character budget.
func LocalEdit(before, after string) bool {
	a, b := []rune(before), []rune(after)
	for len(a) > 0 && len(b) > 0 && a[0] == b[0] {
		a = a[1:]
		b = b[1:]
	}
	for len(a) > 0 && len(b) > 0 && a[len(a)-1] == b[len(b)-1] {
		a = a[:len(a)-1]
		b = b[:len(b)-1]
	}
	return (before == "" || len(a)*2 <= len([]rune(before))) && len(a)+len(b) <= 800 && !strings.Contains(strings.TrimSpace(string(a)), "\n\n") && strings.Count(strings.TrimSpace(string(b)), "\n\n") <= 1
}

type SlowJudge func(context.Context, string) (float64, error)

func (e Engine) Judge(ctx context.Context, c *ApprovalCard, avoid []string, slow SlowJudge) {
	e.Fast(c, avoid)
	if c.Tier == TierL2 {
		e.Slow(ctx, c.Judge, c.Preview.AfterText, slow)
	}
}

// Fast is deterministic and safe to run inside the target write transaction.
// Provider requests run only after the pending card has committed.
func (e Engine) Fast(c *ApprovalCard, avoid []string) {
	c.SchemaVersion = ApprovalSchemaVersion
	c.Tier = e.Classify(ActionRequest{Action: c.Action, BlastRadius: c.BlastRadius, EstimatedCost: c.EstimatedCost})
	j := &JudgeReport{SlowStatus: "skipped"}
	c.Judge = j
	text := c.Preview.AfterText
	for {
		j.FastAttempts++
		j.Reason = ""
		low := strings.ToLower(text)
		switch {
		case strings.TrimSpace(text) == "" && c.Tier != TierL0:
			j.Reason = "内容为空"
		case strings.Contains(low, "<|system|>") || strings.Contains(low, "system prompt:"):
			j.Reason = "疑似包含系统提示"
		case strings.Count(text, "```")%2 != 0:
			j.Reason = "代码块未闭合"
		default:
			for _, word := range avoid {
				if word != "" && strings.Contains(low, strings.ToLower(word)) {
					j.Reason = "命中避用规则"
					break
				}
			}
		}
		if j.Reason == "" {
			j.FastPassed = true
			break
		}
		if c.Tier == TierL0 || j.FastAttempts > min(2, e.Policy.MaxFastRetries) {
			break
		}
		if j.Reason == "代码块未闭合" {
			text += "\n```\n"
		} else {
			break
		}
	}
	c.Preview.AfterText = text
	if c.Tier != TierL0 && (!j.FastPassed || !LocalEdit(c.Preview.BeforeText, text)) {
		c.Tier = TierL2
	}
	c.RiskTier = c.Tier
	if c.Tier == TierL2 {
		j.SlowStatus = "unavailable"
	}
}
func (e Engine) Slow(ctx context.Context, j *JudgeReport, text string, slow SlowJudge) {
	j.SlowStatus = "unavailable"
	if slow != nil {
		ctx, cancel := context.WithTimeout(ctx, e.Policy.SlowJudgeTimeout)
		defer cancel()
		type result struct {
			score float64
			err   error
		}
		done := make(chan result, 1)
		go func() { score, err := slow(ctx, text); done <- result{score, err} }()
		select {
		case r := <-done:
			if ctx.Err() != nil {
				j.SlowStatus = "timeout"
			} else if r.err == nil {
				j.SlowStatus = "completed"
				j.SlowScore = r.score
			}
		case <-ctx.Done():
			j.SlowStatus = "timeout"
		}
	}
}
