package prototype

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"sort"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

var (
	dtcgAliasRe     = regexp.MustCompile(`^\{([a-zA-Z0-9_.-]+)\}$`)
	dtcgSlugCleanRe = regexp.MustCompile(`[^a-z0-9-]+`)
)

// ExportDTCG converts a Weft DesignSystem into a canonical yeisme.design-token.v1
// W3C Design Tokens (DTCG) snapshot with theme_axes and deterministic SHA-256 digest.
func ExportDTCG(ds domain.DesignSystem) domain.DesignTokenSnapshot {
	mode := strings.ToLower(strings.TrimSpace(ds.Tokens.ColorMode))
	if mode != "dark" {
		mode = "light"
	}
	density := strings.ToLower(strings.TrimSpace(ds.Tokens.Spacing["density"]))
	if density == "" {
		density = "comfortable"
	}
	axes := domain.DesignTokenThemeAxes{
		Mode:    mode,
		Density: density,
	}

	colorGroup := map[string]any{}
	for k, v := range ds.Tokens.Colors {
		if norm := strings.TrimSpace(v); norm != "" {
			colorGroup[k] = map[string]any{
				"$value":       norm,
				"$type":        "color",
				"$description": fmt.Sprintf("Weft color token %s", k),
			}
		}
	}

	typoGroup := map[string]any{}
	for k, v := range ds.Tokens.Typography {
		if norm := strings.TrimSpace(v); norm != "" {
			tType := "fontFamily"
			if k == "scale" {
				tType = "string"
			}
			typoGroup[k] = map[string]any{
				"$value":       norm,
				"$type":        tType,
				"$description": fmt.Sprintf("Weft typography token %s", k),
			}
		}
	}

	shapeGroup := map[string]any{}
	for k, v := range ds.Tokens.Shape {
		if norm := strings.TrimSpace(v); norm != "" {
			shapeGroup[k] = map[string]any{
				"$value":       norm,
				"$type":        "dimension",
				"$description": fmt.Sprintf("Weft shape token %s", k),
			}
		}
	}

	spacingGroup := map[string]any{}
	for k, v := range ds.Tokens.Spacing {
		if norm := strings.TrimSpace(v); norm != "" {
			tType := "dimension"
			if k == "density" {
				tType = "string"
			}
			spacingGroup[k] = map[string]any{
				"$value":       norm,
				"$type":        tType,
				"$description": fmt.Sprintf("Weft spacing token %s", k),
			}
		}
	}

	tokensTree := map[string]any{
		"color":      colorGroup,
		"typography": typoGroup,
		"shape":      shapeGroup,
		"spacing":    spacingGroup,
	}

	designMD := ds.DesignMD
	if strings.TrimSpace(designMD) == "" {
		designMD = CompileDesignMD(firstNonEmpty(ds.Name, "Weft Design System"), firstNonEmpty(ds.Category, "custom"), ds.Summary, ds.Tokens)
	}
	ver := "v1"
	if ds.Revision > 0 {
		ver = fmt.Sprintf("v%d", ds.Revision)
	}
	slug := ds.Slug
	if strings.TrimSpace(slug) == "" {
		slug = slugifyDesignName(ds.Name)
	}

	digest := canonicalDTCGDigest(axes, tokensTree)
	return domain.DesignTokenSnapshot{
		Schema:         domain.SchemaDesignTokenV1,
		SourceApp:      "weft-inspiration-vault",
		DesignSystemID: ds.ID,
		Slug:           slug,
		Name:           firstNonEmpty(ds.Name, slug),
		Version:        ver,
		SHA256:         digest,
		ThemeAxes:      axes,
		DesignMD:       designMD,
		Tokens:         tokensTree,
		UpdatedAt:      ds.UpdatedAt,
	}
}

// ImportDTCG parses a W3C DTCG JSON document (or yeisme.design-token.v1 envelope),
// resolves hex / {r,g,b,a} colors and {alias.path} references (rejecting circular aliases
// and calc() expressions), and produces a ready-to-store DesignSystem + canonical snapshot.
func ImportDTCG(raw []byte, name string) (domain.DesignSystem, domain.DesignTokenSnapshot, error) {
	if len(strings.TrimSpace(string(raw))) == 0 {
		return domain.DesignSystem{}, domain.DesignTokenSnapshot{}, domain.NewError(domain.ErrInvalidArgument, "empty DTCG payload")
	}
	var root map[string]any
	if err := json.Unmarshal(raw, &root); err != nil {
		return domain.DesignSystem{}, domain.DesignTokenSnapshot{}, domain.NewError(domain.ErrInvalidArgument, "invalid DTCG JSON: "+err.Error())
	}

	// Unwrap yeisme.design-token.v1 envelope if present.
	tokenTree := root
	mode := "light"
	density := "comfortable"
	envName := ""
	envSlug := ""
	envDesignMD := ""

	if inner, ok := root["tokens"].(map[string]any); ok {
		tokenTree = inner
		if s, ok := root["name"].(string); ok {
			envName = strings.TrimSpace(s)
		}
		if s, ok := root["slug"].(string); ok {
			envSlug = strings.TrimSpace(s)
		}
		if s, ok := root["design_md"].(string); ok {
			envDesignMD = strings.TrimSpace(s)
		}
		if axes, ok := root["theme_axes"].(map[string]any); ok {
			if m, ok := axes["mode"].(string); ok && (m == "light" || m == "dark") {
				mode = m
			}
			if d, ok := axes["density"].(string); ok && strings.TrimSpace(d) != "" {
				density = strings.TrimSpace(d)
			}
		}
	}

	flat := map[string]dtcgLeaf{}
	if err := flattenDTCG("", tokenTree, "", flat); err != nil {
		return domain.DesignSystem{}, domain.DesignTokenSnapshot{}, err
	}
	if len(flat) == 0 {
		return domain.DesignSystem{}, domain.DesignTokenSnapshot{}, domain.NewError(domain.ErrInvalidArgument, "no DTCG $value tokens found")
	}

	// Resolve all leaves (aliases, hex, {r,g,b,a}) with cycle & calc() rejection.
	resolved := make(map[string]string, len(flat))
	keys := make([]string, 0, len(flat))
	for k := range flat {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		val, err := resolveDTCGLeaf(k, flat, map[string]bool{})
		if err != nil {
			return domain.DesignSystem{}, domain.DesignTokenSnapshot{}, err
		}
		resolved[k] = val
	}

	// Infer mode if not explicitly provided.
	if bg, ok := resolved["color.bg"]; ok {
		if RelativeLuminance(bg) < 0.22 {
			mode = "dark"
		}
	} else if bg, ok := resolved["colors.bg"]; ok {
		if RelativeLuminance(bg) < 0.22 {
			mode = "dark"
		}
	}

	base := BuiltinDesignSystems()[0].Tokens
	if mode == "dark" {
		base = BuiltinDesignSystems()[1].Tokens
	}
	tokens := domain.DesignTokens{
		ColorMode:    mode,
		ColorVariant: "tonal_spot",
		Colors:       cloneStringMap(base.Colors),
		Typography:   cloneStringMap(base.Typography),
		Shape:        cloneStringMap(base.Shape),
		Spacing:      cloneStringMap(base.Spacing),
	}
	tokens.Spacing["density"] = density

	for path, val := range resolved {
		parts := strings.Split(path, ".")
		if len(parts) < 2 {
			continue
		}
		group := strings.ToLower(parts[0])
		leafKey := strings.ReplaceAll(strings.ToLower(strings.Join(parts[1:], "_")), "-", "_")
		switch group {
		case "color", "colors":
			if norm := normalizeHex(val); norm != "" {
				tokens.Colors[leafKey] = norm
			}
		case "typography", "font", "fonts":
			tokens.Typography[leafKey] = val
		case "shape", "radius", "radii":
			tokens.Shape[leafKey] = val
		case "spacing", "space":
			tokens.Spacing[leafKey] = val
		}
	}

	finalName := firstNonEmpty(name, envName, "Imported DTCG System")
	finalSlug := firstNonEmpty(envSlug, slugifyDesignName(finalName))
	summary := fmt.Sprintf("Imported from W3C DTCG (%d resolved tokens).", len(resolved))
	designMD := envDesignMD
	if designMD == "" || (strings.TrimSpace(name) != "" && !strings.EqualFold(strings.TrimSpace(name), envName)) {
		designMD = CompileDesignMD(finalName, "dtcg", summary, tokens)
	}

	ds := domain.DesignSystem{
		Slug:       finalSlug,
		Name:       finalName,
		Category:   "dtcg",
		Summary:    summary,
		SourceKind: domain.DesignSourceImport,
		SourceRef:  map[string]any{"format": "w3c-dtcg", "token_count": len(resolved)},
		Tokens:     tokens,
		TokensCSS:  CompileTokensCSS(tokens),
		DesignMD:   designMD,
		Revision:   1,
	}
	snap := ExportDTCG(ds)
	return ds, snap, nil
}

type dtcgLeaf struct {
	rawValue any
	typ      string
}

func flattenDTCG(prefix string, node map[string]any, inheritedType string, out map[string]dtcgLeaf) error {
	groupType := inheritedType
	if t, ok := node["$type"].(string); ok && strings.TrimSpace(t) != "" {
		groupType = strings.TrimSpace(t)
	}
	if val, hasVal := node["$value"]; hasVal {
		if prefix == "" {
			return domain.NewError(domain.ErrInvalidArgument, "root object cannot be a bare $value token")
		}
		out[prefix] = dtcgLeaf{rawValue: val, typ: groupType}
		return nil
	}
	for k, v := range node {
		if strings.HasPrefix(k, "$") {
			continue
		}
		sub, ok := v.(map[string]any)
		if !ok {
			continue
		}
		nextPrefix := k
		if prefix != "" {
			nextPrefix = prefix + "." + k
		}
		if err := flattenDTCG(nextPrefix, sub, groupType, out); err != nil {
			return err
		}
	}
	return nil
}

func resolveDTCGLeaf(path string, flat map[string]dtcgLeaf, visiting map[string]bool) (string, error) {
	if visiting[path] {
		return "", domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("circular DTCG alias detected at %q", path))
	}
	leaf, ok := flat[path]
	if !ok {
		return "", domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("unresolved DTCG alias %q", path))
	}
	visiting[path] = true
	defer delete(visiting, path)

	switch v := leaf.rawValue.(type) {
	case string:
		s := strings.TrimSpace(v)
		if strings.Contains(strings.ToLower(s), "calc(") {
			return "", domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("calc() expression is forbidden in DTCG token %q", path))
		}
		if m := dtcgAliasRe.FindStringSubmatch(s); len(m) == 2 {
			return resolveDTCGLeaf(m[1], flat, visiting)
		}
		if leaf.typ == "color" || strings.HasPrefix(s, "#") {
			if norm := normalizeHexWithAlpha(s); norm != "" {
				return norm, nil
			}
		}
		return s, nil
	case map[string]any:
		// Support DTCG color object {r, g, b, a} or {components: [r, g, b]}.
		if hexCol, ok := parseDTCGColorObject(v); ok {
			return hexCol, nil
		}
		// Support dimension object {value: 8, unit: "px"}.
		if num, ok := toFloat(v["value"]); ok {
			unit, _ := v["unit"].(string)
			if unit == "" {
				unit = "px"
			}
			return fmt.Sprintf("%g%s", num, unit), nil
		}
		return "", domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("unsupported DTCG object value at %q", path))
	case float64:
		return fmt.Sprintf("%g", v), nil
	default:
		return "", domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("unsupported DTCG value type at %q", path))
	}
}

func parseDTCGColorObject(m map[string]any) (string, bool) {
	if hexStr, ok := m["hex"].(string); ok {
		if norm := normalizeHexWithAlpha(hexStr); norm != "" {
			return norm, true
		}
	}
	var r, g, b float64
	var okR, okG, okB bool
	r, okR = toFloat(m["r"])
	g, okG = toFloat(m["g"])
	b, okB = toFloat(m["b"])
	if !(okR && okG && okB) {
		if comps, ok := m["components"].([]any); ok && len(comps) >= 3 {
			r, okR = toFloat(comps[0])
			g, okG = toFloat(comps[1])
			b, okB = toFloat(comps[2])
		}
	}
	if !(okR && okG && okB) {
		return "", false
	}
	// Accept either 0..1 normalized floats or 0..255 byte values.
	scale := 1.0
	if r <= 1.0 && g <= 1.0 && b <= 1.0 {
		scale = 255.0
	}
	return fmt.Sprintf("#%02X%02X%02X", clampByte(r*scale), clampByte(g*scale), clampByte(b*scale)), true
}

func normalizeHexWithAlpha(raw string) string {
	s := strings.TrimSpace(raw)
	if !strings.HasPrefix(s, "#") {
		return ""
	}
	hexPart := strings.ToUpper(s[1:])
	if len(hexPart) == 8 {
		// Strip alpha channel for 6-digit WCAG hex token compatibility.
		hexPart = hexPart[:6]
	}
	return normalizeHex("#" + hexPart)
}

func toFloat(v any) (float64, bool) {
	switch x := v.(type) {
	case float64:
		if math.IsNaN(x) || math.IsInf(x, 0) {
			return 0, false
		}
		return x, true
	case int:
		return float64(x), true
	case int64:
		return float64(x), true
	default:
		return 0, false
	}
}

func canonicalDTCGDigest(axes domain.DesignTokenThemeAxes, tokens map[string]any) string {
	canonical := map[string]any{
		"theme_axes": axes,
		"tokens":     tokens,
	}
	raw, _ := json.Marshal(canonical)
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

func cloneStringMap(in map[string]string) map[string]string {
	out := make(map[string]string, len(in))
	for k, v := range in {
		out[k] = v
	}
	return out
}

func slugifyDesignName(name string) string {
	s := strings.ToLower(strings.TrimSpace(name))
	s = dtcgSlugCleanRe.ReplaceAllString(s, "-")
	s = strings.Trim(s, "-")
	if s == "" {
		return "design-system"
	}
	if len(s) > 48 {
		s = strings.Trim(s[:48], "-")
	}
	return s
}
