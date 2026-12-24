package playbook

import (
	"context"
	"maps"
	"reflect"
	"slices"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

// Compare against shipped content, excluding counters, ratings and privacy settings.
var (
	shippedPatterns = BuiltinPatternCards()
	shippedPrompts  = BuiltinPromptRecipes()
	shippedTaste    = BuiltinTasteRules()
)

func originalPattern(slug string) (domain.PatternCard, bool) {
	for _, c := range shippedPatterns {
		if c.Slug == slug {
			return c, true
		}
	}
	return domain.PatternCard{}, false
}

func originalPrompt(r domain.PromptRecipe) (domain.PromptRecipe, bool) {
	for _, c := range shippedPrompts {
		if c.Slug == r.Slug && r.SourceKind == domain.PromptSourceBuiltin {
			return c, true
		}
	}
	return domain.PromptRecipe{}, false
}

func (s *Service) ChangePattern(ctx context.Context, id, action string) error {
	if action == "restore" {
		return s.store.RestorePatternCard(ctx, id)
	}
	if action != "reset" {
		return domain.NewError(domain.ErrInvalidArgument, "expected restore or reset")
	}
	cur, err := s.store.GetPatternCard(ctx, id)
	if err != nil {
		return err
	}
	c, ok := originalPattern(cur.Slug)
	if !ok {
		return domain.NewError(domain.ErrEvidenceImmutable, "only built-in patterns can be reset")
	}
	_, err = s.store.UpdatePatternCard(ctx, id, store.PatternCardPatch{
		Title:                 &c.Title,
		Summary:               &c.Summary,
		UserFlow:              &c.UserFlow,
		StatesMatrix:          c.StatesMatrix,
		LayoutNotesMD:         &c.LayoutNotesMD,
		Acceptance:            &c.Acceptance,
		SnippetHTMLBlobSHA256: &c.SnippetHTMLBlobSHA256,
		Tags:                  &c.Tags,
		SourceAssetIDs:        []string{},
	})
	return err
}

func (s *Service) ChangePrompt(ctx context.Context, id, action string) error {
	if action == "restore" {
		return s.store.RestorePromptRecipe(ctx, id)
	}
	if action != "reset" {
		return domain.NewError(domain.ErrInvalidArgument, "expected restore or reset")
	}
	cur, err := s.store.GetPromptRecipe(ctx, id)
	if err != nil {
		return err
	}
	c, ok := originalPrompt(cur)
	if !ok {
		return domain.NewError(domain.ErrEvidenceImmutable, "only built-in prompts can be reset")
	}
	_, err = s.store.UpdatePromptRecipe(ctx, id, store.PromptRecipePatch{
		Title:               &c.Title,
		Summary:             &c.Summary,
		Category:            &c.Category,
		TemplateBody:        &c.TemplateBody,
		Variables:           &c.Variables,
		NegativeConstraints: &c.NegativeConstraints,
		TargetSurface:       &c.TargetSurface,
		ModelHint:           &c.ModelHint,
		ProofAssetID:        &c.ProofAssetID,
		ProofScreenID:       &c.ProofScreenID,
		Tags:                &c.Tags,
	})
	return err
}

func isChinese(locale string) bool { return strings.HasPrefix(strings.ToLower(locale), "zh") }

func PatternView(c domain.PatternCard, locale string) (domain.PatternCard, bool, bool) {
	base, ok := originalPattern(c.Slug)
	if !ok {
		return c, false, false
	}
	changed := c.Title != base.Title || c.Summary != base.Summary || c.LayoutNotesMD != base.LayoutNotesMD ||
		!slices.Equal(c.UserFlow, base.UserFlow) ||
		!maps.Equal(c.StatesMatrix, base.StatesMatrix) ||
		!slices.Equal(c.Acceptance, base.Acceptance) ||
		!slices.Equal(c.Tags, base.Tags) ||
		len(c.SourceAssetIDs) > 0 ||
		c.SnippetHTMLBlobSHA256 != ""
	if !changed && isChinese(locale) {
		z := chinesePatterns[c.Slug]
		c.Title, c.Summary, c.UserFlow, c.StatesMatrix, c.LayoutNotesMD, c.Acceptance = z.Title, z.Summary, z.UserFlow, z.StatesMatrix, z.LayoutNotesMD, z.Acceptance
	}
	return c, true, changed
}

func PromptView(c domain.PromptRecipe, locale string) (domain.PromptRecipe, bool, bool) {
	base, ok := originalPrompt(c)
	if !ok {
		return c, false, false
	}
	changed := c.Title != base.Title ||
		c.Summary != base.Summary ||
		c.Category != base.Category ||
		c.TemplateBody != base.TemplateBody ||
		c.NegativeConstraints != base.NegativeConstraints ||
		c.ModelHint != base.ModelHint ||
		c.TargetSurface != base.TargetSurface ||
		c.ProofAssetID != base.ProofAssetID ||
		c.ProofScreenID != base.ProofScreenID ||
		!reflect.DeepEqual(c.Variables, base.Variables) ||
		!slices.Equal(c.Tags, base.Tags)
	if !changed && isChinese(locale) {
		z := chinesePrompts[c.Slug]
		c.Title, c.Summary, c.TemplateBody, c.Variables, c.NegativeConstraints = z.Title, z.Summary, z.TemplateBody, z.Variables, z.NegativeConstraints
	}
	return c, true, changed
}

func TasteView(c domain.TasteRule, locale string) (domain.TasteRule, bool, bool) {
	for _, base := range shippedTaste {
		if base.Title != c.Title && chineseTaste[base.Title].Title != c.Title {
			continue
		}
		changed := c.Title != base.Title ||
			base.RuleText != c.RuleText ||
			base.Rationale != c.Rationale ||
			base.Kind != c.Kind ||
			base.Scope != c.Scope
		if !changed && isChinese(locale) {
			z := chineseTaste[c.Title]
			c.Title, c.RuleText, c.Rationale = z.Title, z.RuleText, z.Rationale
		}
		return c, true, changed
	}
	return c, false, false
}
