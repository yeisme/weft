// Package agent builds bounded, read-only model requests for Weft's creative agents.
package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

func invalid(msg string) error { return domain.NewError(domain.ErrInvalidArgument, msg) }

var defaults = map[string]string{"openai": "https://api.openai.com/v1", "anthropic": "https://api.anthropic.com/v1", "gemini": "https://generativelanguage.googleapis.com/v1beta", "openai_compatible": "http://127.0.0.1:11434/v1"}

// NormalizeProvider validates a saved provider: kind, display name, default model and endpoint.
func NormalizeProvider(p *domain.AgentProvider) error {
	if _, ok := defaults[p.Kind]; !ok || strings.TrimSpace(p.DefaultModel) == "" || strings.TrimSpace(p.Name) == "" {
		return invalid("valid provider kind, name and default model are required")
	}
	return NormalizeEndpoint(p)
}

// NormalizeEndpoint validates only what is needed to reach a provider: a supported kind and a
// base URL that is HTTPS or loopback HTTP (defaulted per kind when empty). It deliberately
// ignores name and default model so an unsaved provider can list its model catalogue.
func NormalizeEndpoint(p *domain.AgentProvider) error {
	base, ok := defaults[p.Kind]
	if !ok {
		return invalid("valid provider kind is required")
	}
	if p.BaseURL == "" {
		p.BaseURL = base
	}
	u, e := url.Parse(p.BaseURL)
	if e != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Opaque != "" {
		return invalid("invalid provider base URL")
	}
	ip := net.ParseIP(u.Hostname())
	if u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "localhost" || ip.IsLoopback())) {
		return invalid("use HTTPS or local loopback HTTP")
	}
	p.BaseURL = strings.TrimRight(u.String(), "/")
	return domain.ValidatePublicData(p)
}

type Runner struct{ Client *http.Client }

func (r Runner) Complete(ctx context.Context, p domain.AgentProvider, key, model, system, prompt string) (string, error) {
	if e := NormalizeProvider(&p); e != nil {
		return "", e
	}
	if model == "" {
		model = p.DefaultModel
	}
	if strings.ContainsAny(model, "/\\?#") && p.Kind == "gemini" {
		return "", invalid("invalid Gemini model")
	}
	endpoint := p.BaseURL
	var payload any
	msgs := []map[string]string{{"role": "system", "content": system}, {"role": "user", "content": prompt}}
	switch p.Kind {
	case "anthropic":
		endpoint += "/messages"
		payload = map[string]any{"model": model, "max_tokens": 4096, "system": system, "messages": msgs[1:]}
	case "gemini":
		endpoint += "/models/" + url.PathEscape(model) + ":generateContent"
		parts := func(t string) map[string]any { return map[string]any{"parts": []map[string]string{{"text": t}}} }
		payload = map[string]any{"systemInstruction": parts(system), "contents": []any{parts(prompt)}}
	default:
		endpoint += "/chat/completions"
		payload = map[string]any{"model": model, "messages": msgs}
	}
	b, e := json.Marshal(payload)
	if e != nil {
		return "", e
	}
	req, e := http.NewRequestWithContext(ctx, "POST", endpoint, bytes.NewReader(b))
	if e != nil {
		return "", invalid("invalid model request")
	}
	req.Header.Set("Content-Type", "application/json")
	setProviderHeaders(req, p.Kind, key)
	client := http.Client{Timeout: 90 * time.Second}
	if r.Client != nil {
		client = *r.Client
	}
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	resp, e := client.Do(req)
	if e != nil {
		return "", errors.New("model provider unavailable")
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", invalid("model provider rejected the request")
	}
	var reply struct {
		Choices    []struct{ Message struct{ Content string } }
		Content    []struct{ Text string }
		Candidates []struct {
			Content struct{ Parts []struct{ Text string } }
		}
	}
	body, e := io.ReadAll(io.LimitReader(resp.Body, (2<<20)+1))
	if e != nil || len(body) > 2<<20 || json.Unmarshal(body, &reply) != nil {
		return "", invalid("invalid model response")
	}
	var text strings.Builder
	switch p.Kind {
	case "anthropic":
		for _, p := range reply.Content {
			text.WriteString(p.Text)
		}
	case "gemini":
		if len(reply.Candidates) > 0 {
			for _, p := range reply.Candidates[0].Content.Parts {
				text.WriteString(p.Text)
			}
		}
	default:
		if len(reply.Choices) > 0 {
			text.WriteString(reply.Choices[0].Message.Content)
		}
	}
	result := strings.TrimSpace(text.String())
	if result == "" {
		return "", invalid("empty model response")
	}
	if e := domain.ValidatePublicData(result, key); e != nil {
		return "", e
	}
	return result, nil
}

func setProviderHeaders(req *http.Request, kind, key string) {
	switch kind {
	case "anthropic":
		req.Header.Set("anthropic-version", "2023-06-01")
		req.Header.Set("x-api-key", key)
	case "gemini":
		req.Header.Set("x-goog-api-key", key)
	default:
		if key != "" {
			req.Header.Set("Authorization", "Bearer "+key)
		}
	}
}
