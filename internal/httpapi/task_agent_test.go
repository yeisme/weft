package httpapi

import (
	"context"
	"slices"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestTaskAgentPromptExplicitEmptyReferencesAndOverride(t *testing.T) {
	ctx := context.Background()
	task := domain.CreatorTask{Title: "校样", AssetIDs: []string{"x", "x", "", "y"}, ProjectID: "project"}
	refs := taskBriefReferences(ctx, nil, task)
	if !slices.Equal(refs.assetIDs, []string{"x", "y"}) {
		t.Fatalf("deduplicated references: %v", refs.assetIDs)
	}
	req := apitypes.RunTaskAgentRequest{AssetIDs: []string{}, Prompt: "  next  ", Async: true}
	for locale, label := range map[string]string{"zh-CN": "补充要求", "en": "Additional Instructions"} {
		prompt, err := taskAgentPrompt(ctx, nil, task, req, locale)
		if err != nil || !prompt.Async || prompt.ProjectID != "project" || prompt.Locale != locale || prompt.AssetIDs == nil || len(prompt.AssetIDs) != 0 || !strings.Contains(prompt.Prompt, label) || !strings.HasSuffix(prompt.Prompt, "next\n") {
			t.Errorf("prompt for %s: %+v %v", locale, prompt, err)
		}
	}
	req.PromptOverride = "  explicit\n"
	override, err := taskAgentPrompt(ctx, nil, task, req, "en")
	if err != nil || override.Prompt != req.PromptOverride {
		t.Errorf("override changed: %q %v", override.Prompt, err)
	}
}
