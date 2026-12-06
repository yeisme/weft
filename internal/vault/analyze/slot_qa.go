package analyze

import "github.com/yeisme/weft/internal/domain"

// SlotQAIssue describes a single deterministic slot QA violation or warning.
type SlotQAIssue struct {
	Code     string `json:"code"`
	Severity string `json:"severity"` // "error" | "warning"
	Message  string `json:"message"`
}

// SlotQAResult reports whether an analyzed asset satisfies modular-visual-assets-v2
// slot canvas rules.
type SlotQAResult struct {
	Slot   domain.AssetSlot `json:"slot"`
	Pass   bool             `json:"pass"`
	Issues []SlotQAIssue    `json:"issues,omitempty"`
}

// IsCharacterAlphaSlot reports whether slot is one of the 6 character slots
// that strictly require real RGBA transparency and zero fake checkerboard.
func IsCharacterAlphaSlot(slot domain.AssetSlot) bool {
	switch slot {
	case domain.SlotHeadCore,
		domain.SlotBodyCore,
		domain.SlotSurfaceCoat,
		domain.SlotWearable,
		domain.SlotAccessory,
		domain.SlotExtensionPart:
		return true
	default:
		return false
	}
}

// EvaluateSlotQA evaluates an analysis Result against modular-visual-assets-v2
// slot canvas contracts:
//   - Character slots (head_core, body_core, surface_coat, wearable, accessory,
//     extension_part) MUST have real RGBA alpha and fake_alpha_suspect == false.
//   - environment_shell MUST be completely opaque (no transparency, no fake checkerboard).
func EvaluateSlotQA(slot domain.AssetSlot, res Result) SlotQAResult {
	out := SlotQAResult{
		Slot: slot,
		Pass: true,
	}
	addError := func(code, msg string) {
		out.Pass = false
		out.Issues = append(out.Issues, SlotQAIssue{
			Code:     code,
			Severity: "error",
			Message:  msg,
		})
	}
	addWarning := func(code, msg string) {
		out.Issues = append(out.Issues, SlotQAIssue{
			Code:     code,
			Severity: "warning",
			Message:  msg,
		})
	}

	if res.FakeAlphaSuspect {
		addError("FAKE_ALPHA_CHECKERBOARD", "fake transparency checkerboard pattern detected on opaque canvas")
	}

	switch {
	case IsCharacterAlphaSlot(slot):
		if !res.HasAlpha {
			addError("MISSING_ALPHA", "character slot requires real RGBA transparency")
		} else if res.AlphaCoverage <= 0.001 {
			addError("EMPTY_ALPHA", "character slot image is completely transparent")
		}
		if res.EdgeFringeRatio > 0.25 {
			addWarning("HIGH_EDGE_FRINGE", "elevated semi-transparent fringe ratio along cutout edges")
		}
	case slot == domain.SlotEnvironmentShell || slot == domain.SlotEnvironmentRef:
		if res.HasAlpha || res.AlphaCoverage < 0.999 {
			addError("ENVIRONMENT_NOT_OPAQUE", "environment asset must be completely opaque with no transparent pixels")
		}
	case slot == domain.SlotSemanticObject:
		if !res.HasAlpha {
			addWarning("MISSING_ALPHA", "semantic_object defaults to transparent RGBA cutout")
		}
	}

	return out
}

// EvaluateBlobSlotQA evaluates a stored domain.BlobMeta against slot rules.
func EvaluateBlobSlotQA(slot domain.AssetSlot, blob *domain.BlobMeta) SlotQAResult {
	if blob == nil {
		return SlotQAResult{
			Slot: slot,
			Pass: false,
			Issues: []SlotQAIssue{{
				Code:     "ANALYSIS_PENDING",
				Severity: "error",
				Message:  "blob analysis has not completed yet",
			}},
		}
	}
	res := Result{
		AnalysisVersion: blob.AnalysisVersion,
		SHA256:          blob.SHA256,
		MIME:            blob.MIME,
		Width:           blob.Width,
		Height:          blob.Height,
		Palette:         blob.Palette,
	}
	if blob.HasAlpha != nil {
		res.HasAlpha = *blob.HasAlpha
	}
	if blob.AlphaCoverage != nil {
		res.AlphaCoverage = *blob.AlphaCoverage
	}
	if blob.EdgeFringeRatio != nil {
		res.EdgeFringeRatio = *blob.EdgeFringeRatio
	}
	if blob.FakeAlphaSuspect != nil {
		res.FakeAlphaSuspect = *blob.FakeAlphaSuspect
	}
	return EvaluateSlotQA(slot, res)
}
