package evalgate

import (
	"context"
	"testing"
	"time"
)

func TestRepairAndTimeout(t *testing.T) {
	p := DefaultPolicy()
	p.SlowJudgeTimeout = time.Millisecond
	c := ApprovalCard{Action: "patch_doc", BlastRadius: BlastRadius{Reversible: true}, Preview: &ApprovalPreview{AfterText: "```go\nreturn"}}
	Engine{p}.Judge(t.Context(), &c, nil, nil)
	if c.Tier != TierL1 || !c.Judge.FastPassed || c.Judge.FastAttempts != 2 {
		t.Fatal(c)
	}
	c.Action = "paid_generate"
	Engine{p}.Judge(t.Context(), &c, nil, func(ctx context.Context, text string) (float64, error) {
		time.Sleep(10 * time.Millisecond)
		return 100, nil
	})
	if c.Tier != TierL2 || c.Judge.SlowStatus != "timeout" {
		t.Fatal(c)
	}
}
