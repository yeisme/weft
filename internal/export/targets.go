// Package export compiles portable drama prompts without contacting a provider.
package export

import (
	"bytes"
	"cmp"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

type CompileResult struct {
	Target, Format, Filename, Content string
	ItemCount                         int
	Warnings                          []string
}

type card struct {
	Stage       string   `json:"stage"`
	Title       string   `json:"title"`
	Prompt      string   `json:"prompt"`
	SolutionRef string   `json:"solution_ref"`
	Role        string   `json:"role"`
	Locale      string   `json:"locale"`
	Kit         string   `json:"kit_collection_id"`
	Assets      []string `json:"linked_asset_ids"`
	Status      string   `json:"status"`
	vars        map[string]any
}

func (c card) variable(fallback string, names ...string) string {
	for _, n := range names {
		switch v := c.vars[n].(type) {
		case string:
			if strings.TrimSpace(v) != "" {
				return strings.TrimSpace(v)
			}
		case float64:
			return strconv.FormatFloat(v, 'f', -1, 64)
		case []any:
			parts := []string{}
			for _, a := range v {
				if t, ok := a.(string); ok {
					parts = append(parts, t)
				}
			}
			if len(parts) > 0 {
				return strings.Join(parts, " ")
			}
		}
	}
	return fallback
}

var ratioPattern = regexp.MustCompile(`^([1-9][0-9]?):([1-9][0-9]?)$`)

func (c card) ratio(genre string) string {
	if v := c.variable("", "aspect_ratio", "aspect", "ar"); ratioPattern.MatchString(v) {
		return v
	}
	if genre == "vertical_short" {
		return "9:16"
	}
	return "16:9"
}

func dimensions(ar string) (int, int) {
	parts := strings.Split(ar, ":")
	w, _ := strconv.Atoi(parts[0])
	h, _ := strconv.Atoi(parts[1])
	m := max(w, h)
	return max(8, 8*((128*w+m/2)/m)), max(8, 8*((128*h+m/2)/m))
}

var unsafeFile = regexp.MustCompile(`[^a-zA-Z0-9_-]+`)

func CompileDramaExport(p domain.DramaProject, items []domain.DramaStageItem, target string) (CompileResult, error) {
	p.Items = nil
	if e := domain.ValidatePublicData(p); e != nil {
		return CompileResult{}, e
	}
	ordered := slices.Clone(items)
	slices.SortStableFunc(ordered, func(a, b domain.DramaStageItem) int {
		return cmp.Or(cmp.Compare(slices.Index(domain.DramaStages[:], a.Stage), slices.Index(domain.DramaStages[:], b.Stage)), cmp.Compare(a.Position, b.Position), strings.Compare(a.ID, b.ID))
	})
	res := CompileResult{Target: target, ItemCount: len(items), Warnings: []string{}}
	cards := make([]card, 0, len(items))
	for _, it := range ordered {
		if err := domain.ValidatePublicData(it); err != nil {
			return res, err
		}
		c := card{Stage: it.Stage, Title: it.Title, Prompt: strings.TrimSpace(it.CompiledOutput), SolutionRef: it.SolutionRef, Role: it.Role, Locale: it.Locale, Kit: it.KitCollectionID, Assets: []string{}, Status: it.Status}
		if len(it.VariablesJSON) > 0 {
			if err := json.Unmarshal(it.VariablesJSON, &c.vars); err != nil {
				return res, domain.NewError(domain.ErrInvalidArgument, "invalid item variables")
			}
		}
		// Official template inputs carry photographic notes in their structured
		// JSON strings. Explicit render variables take precedence.
		for _, k := range []string{"direction_json", "style_profile_json", "render_policy_json"} {
			raw, ok := c.vars[k].(string)
			if !ok {
				continue
			}
			var settings map[string]any
			if json.Unmarshal([]byte(raw), &settings) == nil {
				for name, value := range settings {
					if _, ok := c.vars[name]; !ok {
						c.vars[name] = value
					}
				}
			}
		}
		if c.Prompt == "" {
			c.Prompt = c.variable(c.Title, "prompt", "description", "subject")
			res.Warnings = append(res.Warnings, "No compiled output for "+it.Title)
		}
		for _, id := range it.LinkedAssetIDs {
			c.Assets = append(c.Assets, "weft://asset/"+id)
		}
		cards = append(cards, c)
	}
	var out bytes.Buffer
	var payload any
	ext := ".txt"
	res.Format = "text"
	switch target {
	case "eikona_scaena":
		payload = map[string]any{"project": p, "items": cards}
	case "midjourney":
		for _, c := range cards {
			fmt.Fprintf(&out, "/imagine prompt: %s --ar %s", c.Prompt, c.ratio(p.Genre))
			identity := ""
			if c.Stage == "character" && len(c.Assets) > 0 {
				identity = c.Assets[0]
			}
			for _, flag := range []struct{ k, v string }{{"cref", c.variable(identity, "cref", "character_reference")}, {"sref", c.variable("", "sref", "style_reference")}, {"no", c.variable("", "negative", "negative_prompt", "no")}} {
				if flag.v != "" {
					fmt.Fprintf(&out, " --%s %s", flag.k, flag.v)
				}
			}
			out.WriteString("\n\n")
		}
	case "flux":
		for _, c := range cards {
			fmt.Fprintf(&out, "%s\n%s\nFrame the subject in %s with %s. Light the scene with %s, retaining %s.\n\n", c.Title, c.Prompt, c.ratio(p.Genre), c.variable("a 50 mm lens at eye level", "camera", "lens"), c.variable("soft directional light", "lighting", "light"), c.variable("natural surface texture", "material", "texture"))
		}
	case "kling_seedance":
		for i, c := range cards {
			fmt.Fprintf(&out, "镜头编号 / Shot %02d · %s\n%s\n时长 / Duration: %s\n运镜 / Camera: %s\n主体锁定引用 / Subject lock: %s\n光影氛围 / Light: %s\n对白/音效节拍 / Audio: %s\n\n", i+1, c.Title, c.Prompt, c.variable("4s", "duration", "duration_seconds"), c.variable("缓慢推进", "camera_motion", "camera"), strings.Join(append([]string{c.Kit}, c.Assets...), " "), c.variable("柔和侧光", "lighting"), c.variable("环境底噪，收尾留白", "audio", "dialogue", "sound"))
		}
	case "comfyui":
		nodes := make([]map[string]any, 0, len(cards))
		for _, c := range cards {
			w, h := dimensions(c.ratio(p.Genre))
			nodes = append(nodes, map[string]any{"positive": c.Prompt, "negative": c.variable("", "negative", "negative_prompt", "no"), "width": w, "height": h, "references": c.Assets, "stage": c.Stage, "title": c.Title})
		}
		payload = nodes
	case "storyboard_csv":
		res.Format = "csv"
		ext = ".csv"
		cw := csv.NewWriter(&out)
		cw.UseCRLF = true
		_ = cw.Write([]string{"shot_index", "stage", "title", "status", "role", "kit_id", "assets", "prompt"})
		for i, c := range cards {
			_ = cw.Write([]string{strconv.Itoa(i + 1), c.Stage, c.Title, c.Status, c.Role, c.Kit, strings.Join(c.Assets, " "), c.Prompt})
		}
		cw.Flush()
		if err := cw.Error(); err != nil {
			return res, err
		}
	case "production_markdown":
		res.Format = "markdown"
		ext = ".md"
		fmt.Fprintf(&out, "# %s\n\n## Production Bible\n\n%s\n\n", p.Title, p.Summary)
		if len(p.BibleJSON) > 0 {
			var formatted bytes.Buffer
			if err := json.Indent(&formatted, p.BibleJSON, "", "  "); err != nil {
				return res, err
			}
			fmt.Fprintf(&out, "~~~json\n%s\n~~~\n\n", formatted.String())
		}
		out.WriteString("## Shot Sheet\n")
		for _, stage := range domain.DramaStages {
			fmt.Fprintf(&out, "\n### %s\n", stage)
			for _, c := range cards {
				if c.Stage == stage {
					fmt.Fprintf(&out, "\n#### %s\n\n%s\n\n%s · %s\n", c.Title, c.Prompt, c.Role, c.Status)
				}
			}
		}
	default:
		return res, domain.NewError(domain.ErrInvalidArgument, "unsupported export target")
	}
	if payload != nil {
		res.Format = "json"
		ext = ".json"
		enc := json.NewEncoder(&out)
		enc.SetIndent("", "  ")
		enc.SetEscapeHTML(false)
		if err := enc.Encode(payload); err != nil {
			return res, err
		}
	}
	res.Content = out.String()
	res.Filename = strings.Trim(unsafeFile.ReplaceAllString(p.ID, "-"), "-") + "-" + target + ext
	return res, nil
}
