package acp

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"html"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
)

var hiddenHTML = regexp.MustCompile("(?is)<!--.*?(?:-->|$)|<script\\b[^>]*>.*?(?:</script\\s*>|$)|<style\\b[^>]*>.*?(?:</style\\s*>|$)")
var markup = regexp.MustCompile("(?is)<!doctype[^>]*>|</?[a-z][^>]*>")
var codeLine = regexp.MustCompile("(?m)^\\s*(?:import |export |func |function |const |let |var |class |package |def |return |#include|[{}]|\x60\x60\x60)")

func assetLinkTitle(title string) string {
	return strings.NewReplacer("\\", "\\\\", "[", "\\[", "]", "\\]", "\n", " ").Replace(title)
}
func cleanAssetSummaryForAgent(a domain.Asset, locale string) string {
	mime := ""
	if a.Blob != nil {
		mime = a.Blob.MIME
	}
	isHTML := mime == "text/html" || strings.Contains(strings.ToLower(a.Excerpt), "<!doctype html") || strings.Contains(strings.ToLower(a.Excerpt), "<html")
	for i, raw := range []string{a.Summary, a.Note, a.Excerpt} {
		if i == 2 && (isHTML || a.Language != "" && strings.Contains(raw, "\n")) {
			continue
		}
		clean := markup.ReplaceAllString(hiddenHTML.ReplaceAllString(html.UnescapeString(raw), " "), " ")
		if codeLine.MatchString(clean) || strings.Contains(clean, "\n") && strings.ContainsAny(clean, "{};") {
			continue
		}
		clean = strings.Join(strings.Fields(clean), " ")
		if clean != "" {
			return truncateRunes(domain.RedactSensitiveText(clean), 89)
		}
	}
	zh := isChineseLocale(locale)
	if isHTML {
		if zh {
			return "交互式 HTML 样张"
		}
		return "Interactive HTML sample"
	}
	if a.Language != "" {
		lang := a.Language
		if strings.EqualFold(lang, "typescript") {
			lang = "TypeScript"
		}
		if zh {
			return lang + " 代码片段"
		}
		return lang + " code snippet"
	}
	if mime != "" {
		return mime
	}
	if zh {
		return "参考素材"
	}
	return "Reference asset"
}

// Keep already-incremental provider tokens immediate, and split buffered CLI
// lines and offline paragraphs into bounded, cancellable display deltas.
func smoothText(ctx context.Context, text string, emit func(string)) {
	start, count := 0, 0
	for i, r := range text {
		if ctx.Err() != nil {
			return
		}
		count++
		end := i + len(string(r))
		if count < 40 && r != '\n' && !(count >= 8 && (unicode.IsPunct(r) || unicode.IsSpace(r))) {
			continue
		}
		emit(text[start:end])
		start, count = end, 0
		if end < len(text) {
			timer := time.NewTimer(8 * time.Millisecond)
			select {
			case <-ctx.Done():
				timer.Stop()
				return
			case <-timer.C:
			}
		}
	}
	if start < len(text) && ctx.Err() == nil {
		emit(text[start:])
	}
}
func (m *Manager) streamProvider(ctx context.Context, system, prompt string, emit func(StreamChunk)) (string, bool, error) {
	if m.creds == nil {
		return "", false, nil
	}
	ps, err := m.store.Providers(ctx)
	if err != nil {
		return "", false, err
	}
	for _, entry := range ps {
		p := entry.AgentProvider
		key, err := m.creds.GetToken(entry.CredentialRef)
		if err != nil {
			return "", false, err
		}
		if key == "" && p.Kind != "openai_compatible" {
			if p.IsDefault {
				break
			}
			continue
		}
		if p.Kind != "openai" && p.Kind != "openai_compatible" {
			text, err := (agent.Runner{Client: m.httpClient}).Complete(ctx, p, key, "", system, prompt)
			if err == nil {
				emit(StreamChunk{Kind: "text", Content: text})
			}
			return text, true, err
		}
		if err = agent.NormalizeProvider(&p); err != nil {
			return "", false, err
		}
		raw, err := json.Marshal(map[string]any{"model": p.DefaultModel, "stream": true, "messages": []map[string]string{{"role": "system", "content": system}, {"role": "user", "content": prompt}}})
		if err != nil {
			return "", true, err
		}
		req, err := http.NewRequestWithContext(ctx, "POST", p.BaseURL+"/chat/completions", bytes.NewReader(raw))
		if err != nil {
			return "", true, err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept", "text/event-stream")
		if key != "" {
			req.Header.Set("Authorization", "Bearer "+key)
		}
		c := http.Client{Timeout: 90 * time.Second}
		if m.httpClient != nil {
			c = *m.httpClient
		}
		c.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
		resp, err := c.Do(req)
		if err != nil {
			return "", true, err
		}
		defer resp.Body.Close()
		if resp.StatusCode/100 != 2 {
			return "", true, errors.New("model provider rejected stream")
		}
		if !strings.Contains(resp.Header.Get("Content-Type"), "text/event-stream") {
			var v struct {
				Choices []struct{ Message struct{ Content string } }
			}
			if json.NewDecoder(io.LimitReader(resp.Body, 2<<20)).Decode(&v) != nil || len(v.Choices) == 0 {
				return "", true, errors.New("invalid model response")
			}
			text := v.Choices[0].Message.Content
			if err = domain.ValidatePublicData(text, key); err != nil {
				return "", true, err
			}
			emit(StreamChunk{Kind: "text", Content: text})
			return text, true, nil
		}
		return readModelStream(resp.Body, key, emit)
	}
	return "", false, nil
}
func readModelStream(r io.Reader, key string, emit func(StreamChunk)) (string, bool, error) {
	scanner := bufio.NewScanner(io.LimitReader(r, 16<<20))
	scanner.Buffer(make([]byte, 8192), 1<<20)
	var full strings.Builder
	var pending string
	emitSafe := func(delta string, final bool) {
		pending += delta
		if key != "" {
			pending = strings.ReplaceAll(pending, key, "[REDACTED]")
		}
		n := len(pending)
		if !final {
			for i := 1; i < len(key) && i <= len(pending); i++ {
				if strings.HasSuffix(pending, key[:i]) {
					n = len(pending) - i
				}
			}
		}
		if n > 0 {
			safe := pending[:n]
			pending = pending[n:]
			full.WriteString(safe)
			emit(StreamChunk{Kind: "text", Content: safe})
		}
	}
	finished := false
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "[DONE]" {
			finished = true
			break
		}
		var v struct {
			Choices []struct {
				Delta  struct{ Content string }
				Finish string `json:"finish_reason"`
			}
			Error json.RawMessage
		}
		if json.Unmarshal([]byte(data), &v) != nil || len(v.Error) > 0 {
			return full.String(), true, errors.New("invalid model stream")
		}
		if len(v.Choices) > 0 {
			emitSafe(v.Choices[0].Delta.Content, false)
			if v.Choices[0].Finish != "" {
				finished = true
			}
		}
	}
	if err := scanner.Err(); err != nil {
		return full.String(), true, err
	}
	if !finished {
		return full.String(), true, io.ErrUnexpectedEOF
	}
	emitSafe("", true)
	if full.Len() == 0 {
		return "", true, errors.New("empty model stream")
	}
	return full.String(), true, nil
}
