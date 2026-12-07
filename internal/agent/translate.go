package agent

import (
	"regexp"
	"sort"
	"strings"
)

var placeholder = regexp.MustCompile(`\{\{[^{}\r\n]+\}\}`)
var references = regexp.MustCompile(`weft://asset/[A-Za-z0-9_-]+|"(?:role|role_id|character_id)"\s*:\s*"[^"]+"|"(?:[^"\\]|\\.)*"\s*:|\b(?:role|character)_id\s*[:=]\s*[A-Za-z0-9_-]+`)

func tokens(re *regexp.Regexp, body string) []string {
	out := append([]string{}, re.FindAllString(body, -1)...)
	sort.Strings(out)
	return out
}

func compare(a, b []string) (kept, missing, extra []string) {
	kept, missing, extra = []string{}, []string{}, []string{}
	counts := map[string]int{}
	for _, v := range b {
		counts[v]++
	}
	for _, v := range a {
		if counts[v] > 0 {
			counts[v]--
			kept = append(kept, v)
		} else {
			missing = append(missing, v)
		}
	}
	for _, v := range b {
		if counts[v] > 0 {
			extra = append(extra, v)
			counts[v]--
		}
	}
	return
}

func Fidelity(a, b string) (source, kept, missing, extra, warnings []string, ok bool) {
	source = tokens(placeholder, a)
	kept, missing, extra = compare(source, tokens(placeholder, b))
	_, lost, added := compare(tokens(references, a), tokens(references, b))
	warnings = []string{}
	if len(lost)+len(added) > 0 {
		warnings = append(warnings, "Asset references, schema keys or role identifiers changed.")
	}
	return source, kept, missing, extra, warnings, len(missing)+len(extra)+len(warnings) == 0
}

// Draft translates known production terms and the supplied glossary. Unmatched
// prose is retained for human review when there is no model.
func Draft(body, locale string, glossary map[string]string) string {
	words := map[string][]string{"Character": {"角色", "Character", "人物", "인물"}, "Scene": {"场景", "Scene", "シーン", "장면"}, "Storyboard": {"分镜", "Storyboard", "絵コンテ", "스토리보드"}, "Lighting": {"灯光", "Lighting", "照明", "조명"}, "Summary": {"摘要", "Summary", "概要", "개요"}, "Instructions": {"指令", "Instructions", "指示", "지침"}, "Output": {"输出", "Output", "出力", "출력"}, "Camera": {"镜头", "Camera", "カメラ", "카메라"}}
	dict := map[string]string{}
	n := map[string]int{"zh-CN": 0, "en": 1, "ja": 2, "ko": 3}[locale]
	for _, vs := range words {
		for _, s := range vs {
			if s != vs[n] {
				dict[s] = vs[n]
			}
		}
	}
	for k, v := range glossary {
		if k != "" {
			dict[k] = v
		}
	}
	keys := make([]string, 0, len(dict))
	for k := range dict {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool {
		if len(keys[i]) != len(keys[j]) {
			return len(keys[i]) > len(keys[j])
		}
		return keys[i] < keys[j]
	})
	var pairs []string
	for _, k := range keys {
		pairs = append(pairs, k, dict[k])
	}
	replace := strings.NewReplacer(pairs...)
	protected := regexp.MustCompile(placeholder.String() + "|" + references.String())
	var out strings.Builder
	off := 0
	for _, ix := range protected.FindAllStringIndex(body, -1) {
		out.WriteString(replace.Replace(body[off:ix[0]]))
		out.WriteString(body[ix[0]:ix[1]])
		off = ix[1]
	}
	out.WriteString(replace.Replace(body[off:]))
	return out.String()
}
