// Package translate implements placeholder-preserving bilingual translation
// (`[[WEFT_KEEP_N]]` sentinels), locked glossary substitution, SHA-256 source
// hash staleness tracking, and multi-backend (BYOK / ACP / offline_glossary) execution.
package translate

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

var (
	// Fenced code blocks: ```...``` or ~~~...~~~ (multiline)
	reFencedCode = regexp.MustCompile("(?ms)^[ \t]*(```|~~~)[^\\n]*\\n[\\s\\S]*?^[ \t]*(```|~~~)[ \t]*$")
	// Inline code spans: `...` (non-greedy single line)
	reInlineCode = regexp.MustCompile("`[^`\\n]+`")
	// Readable Weft entity mentions: @[Label](weft://asset|task|topic|module/<id>)
	reReadableWeftRef = regexp.MustCompile(`@\[[^\]\n]*\]\(weft://(?:asset|task|topic|module)/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\)`)
	// Bare Weft entity references: weft://asset|task|topic|module/<id>
	reWeftRef = regexp.MustCompile(`weft://(?:asset|task|topic|module)/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*`)
	// HTTP/HTTPS URLs
	reURL = regexp.MustCompile(`https?://[^\s\)\]>"]+`)
	// Sentinel restore pattern (tolerates optional inner whitespace from LLMs)
	reSentinel = regexp.MustCompile(`\[\[\s*WEFT_KEEP_(\d+)\s*\]\]`)
)

// ProtectedText holds a text string whose sensitive structural tokens and
// locked glossary terms have been replaced with immutable [[WEFT_KEEP_N]] sentinels.
type ProtectedText struct {
	Masked string
	Tokens []string
}

// ProtectTokens masks YAML frontmatter keys, fenced code blocks, inline code,
// weft://asset/<id> references, URLs, and locked glossary terms using [[WEFT_KEEP_N]] sentinels.
func ProtectTokens(input string, glossary []domain.GlossaryTerm) ProtectedText {
	if input == "" {
		return ProtectedText{}
	}
	var tokens []string
	stash := func(val string) string {
		idx := len(tokens)
		tokens = append(tokens, val)
		return fmt.Sprintf("[[WEFT_KEEP_%d]]", idx)
	}

	out := input

	// 1. Protect YAML frontmatter delimiters and keys at start of document.
	out = protectFrontmatter(out, stash)

	// 2. Protect fenced code blocks first so internal URLs/code are untouched.
	out = reFencedCode.ReplaceAllStringFunc(out, func(m string) string {
		return stash(m)
	})

	// 3. Protect inline code spans.
	out = reInlineCode.ReplaceAllStringFunc(out, func(m string) string {
		return stash(m)
	})

	// 4. Protect readable @[label](weft://(asset|task|topic|module)/<id>) mentions first,
	//    then any bare weft://(asset|task|topic|module)/<id> internal links.
	out = reReadableWeftRef.ReplaceAllStringFunc(out, func(m string) string {
		return stash(m)
	})
	out = reWeftRef.ReplaceAllStringFunc(out, func(m string) string {
		return stash(m)
	})

	// 5. Protect HTTP/HTTPS URLs.
	out = reURL.ReplaceAllStringFunc(out, func(m string) string {
		return stash(m)
	})

	// 6. Protect locked glossary terms (longest source_term first to prevent shadowing).
	if len(glossary) > 0 {
		locked := make([]domain.GlossaryTerm, 0, len(glossary))
		for _, g := range glossary {
			if g.Locked && strings.TrimSpace(g.SourceTerm) != "" && strings.TrimSpace(g.TargetTerm) != "" {
				locked = append(locked, g)
			}
		}
		sort.Slice(locked, func(i, j int) bool {
			if len(locked[i].SourceTerm) != len(locked[j].SourceTerm) {
				return len(locked[i].SourceTerm) > len(locked[j].SourceTerm)
			}
			return locked[i].SourceTerm < locked[j].SourceTerm
		})
		for _, g := range locked {
			out = replaceOutsideSentinels(out, g.SourceTerm, func() string {
				return stash(g.TargetTerm)
			})
		}
	}

	return ProtectedText{Masked: out, Tokens: tokens}
}

func protectFrontmatter(input string, stash func(string) string) string {
	if !strings.HasPrefix(input, "---\n") && !strings.HasPrefix(input, "---\r\n") {
		return input
	}
	lines := strings.Split(input, "\n")
	endIdx := -1
	for i := 1; i < len(lines); i++ {
		if strings.TrimSpace(lines[i]) == "---" {
			endIdx = i
			break
		}
	}
	if endIdx <= 0 {
		return input
	}
	lines[0] = stash(lines[0])
	for i := 1; i < endIdx; i++ {
		line := lines[i]
		if colon := strings.IndexByte(line, ':'); colon > 0 {
			keyPart := line[:colon+1]
			// Preserve trailing single space after colon with the key sentinel.
			rest := line[colon+1:]
			if strings.HasPrefix(rest, " ") {
				keyPart += " "
				rest = rest[1:]
			}
			lines[i] = stash(keyPart) + rest
		}
	}
	lines[endIdx] = stash(lines[endIdx])
	return strings.Join(lines, "\n")
}

func replaceOutsideSentinels(text, needle string, repl func() string) string {
	if needle == "" || !strings.Contains(text, needle) {
		return text
	}
	var b strings.Builder
	pos := 0
	for pos < len(text) {
		// Skip existing [[WEFT_KEEP_N]] sentinels completely.
		if strings.HasPrefix(text[pos:], "[[WEFT_KEEP_") {
			if end := strings.Index(text[pos:], "]]"); end > 0 {
				b.WriteString(text[pos : pos+end+2])
				pos += end + 2
				continue
			}
		}
		if strings.HasPrefix(text[pos:], needle) {
			b.WriteString(repl())
			pos += len(needle)
			continue
		}
		b.WriteByte(text[pos])
		pos++
	}
	return b.String()
}

// RestoreTokens restores every [[WEFT_KEEP_N]] sentinel back to its exact saved token.
func RestoreTokens(translated string, tokens []string) string {
	if len(tokens) == 0 || translated == "" {
		return translated
	}
	return reSentinel.ReplaceAllStringFunc(translated, func(m string) string {
		sub := reSentinel.FindStringSubmatch(m)
		if len(sub) != 2 {
			return m
		}
		idx, err := strconv.Atoi(sub[1])
		if err != nil || idx < 0 || idx >= len(tokens) {
			return m
		}
		return tokens[idx]
	})
}

// ComputeSourceHash returns a deterministic SHA-256 hex digest of source fields for staleness detection.
func ComputeSourceHash(title, summary, note, markdownDoc string) string {
	h := sha256.New()
	h.Write([]byte(strings.TrimSpace(title)))
	h.Write([]byte{0})
	h.Write([]byte(strings.TrimSpace(summary)))
	h.Write([]byte{0})
	h.Write([]byte(strings.TrimSpace(note)))
	h.Write([]byte{0})
	h.Write([]byte(strings.TrimSpace(markdownDoc)))
	return hex.EncodeToString(h.Sum(nil))
}
