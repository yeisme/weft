package acp

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

// LocalProviderURL is shared by queue admission and final dispatch.
func LocalProviderURL(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && u.User == nil && (u.Scheme == "http" || u.Scheme == "https") && (u.Hostname() == "127.0.0.1" || u.Hostname() == "::1" || u.Hostname() == "localhost")
}

// completeWithProvider asks the model of the built-in Agent: the chosen provider and model and no other. A research run
// that quietly moved to another model would send the person's pages somewhere they did not pick.
func (m *Manager) completeWithProvider(ctx context.Context, ag domain.ACPAgent, req ToolFreeRequest, res ToolFreeResult) (ToolFreeResult, error) {
	target, err := m.resolveTarget(ctx, domain.AgentSession{}, apitypes.AgentPromptRequest{AgentID: ag.ID, ProviderID: req.ProviderID, Model: req.Model})
	if err != nil {
		return ToolFreeResult{}, err
	}
	if len(target.providers) == 0 {
		return ToolFreeResult{}, domain.NewError(domain.ErrPreconditionRequired, "no model provider is available")
	}
	p := target.providers[0] // resolveTarget puts the chosen one, or the default one, first
	if req.LocalOnly && (p.ID != req.ProviderID || !LocalProviderURL(p.BaseURL)) {
		return ToolFreeResult{}, domain.NewError(domain.ErrPreconditionRequired, "local review provider changed")
	}
	key, err := m.creds.GetToken(p.CredentialRef)
	if err != nil {
		return ToolFreeResult{}, err
	}
	timeout := time.Duration(ag.TimeoutSec) * time.Second
	if timeout <= 0 {
		timeout = 2 * time.Minute
	}
	watch := &replyTap{base: http.DefaultTransport}
	if m.httpClient != nil && m.httpClient.Transport != nil {
		watch.base = m.httpClient.Transport
	}
	text, err := (agent.Runner{Client: &http.Client{Transport: watch, Timeout: timeout}}).Complete(ctx, p.AgentProvider, key, "", req.System, req.Prompt)
	if ctx.Err() != nil {
		return ToolFreeResult{}, ctx.Err()
	}
	said, usage := readProviderReply(p.Kind, watch.body)
	if err != nil {
		// Runner refuses a whole answer that names a local path, which pages about software often do. Weft removes the
		// path and keeps the answer, as it does for other replies.
		if !watch.ok || said == "" {
			return ToolFreeResult{}, err
		}
		if key != "" {
			said = strings.ReplaceAll(said, key, "[REDACTED_SECRET]")
		}
		text = domain.RedactSensitiveText(said)
	}
	res.Text, res.Usage, res.ProviderID, res.Model = text, usage, p.ID, p.DefaultModel
	if req.OnText != nil {
		req.OnText(text)
	}
	return res, nil
}

// replyTap keeps a copy of the provider's reply, which is where the token counts are.
type replyTap struct {
	base http.RoundTripper
	body []byte
	ok   bool
}

func (t *replyTap) RoundTrip(r *http.Request) (*http.Response, error) {
	resp, err := t.base.RoundTrip(r)
	if err != nil {
		return nil, err
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, (2<<20)+1))
	_ = resp.Body.Close()
	if err != nil {
		return nil, errors.New("model reply could not be read")
	}
	t.body, t.ok = body, resp.StatusCode >= 200 && resp.StatusCode < 300
	resp.Body = io.NopCloser(bytes.NewReader(body))
	return resp, nil
}

// readProviderReply takes the text and the token counts out of an OpenAI, Anthropic or Gemini reply. Usage is reported
// only when the provider reports it; InputTokens is everything that went in, cached or not.
func readProviderReply(kind string, body []byte) (string, domain.AgentUsage) {
	var r struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
		Content []struct {
			Text string `json:"text"`
		} `json:"content"`
		Candidates []struct {
			Content struct {
				Parts []struct {
					Text string `json:"text"`
				} `json:"parts"`
			} `json:"content"`
		} `json:"candidates"`
		Usage *struct {
			Prompt     int64 `json:"prompt_tokens"`
			Completion int64 `json:"completion_tokens"`
			Details    struct {
				Cached int64 `json:"cached_tokens"`
			} `json:"prompt_tokens_details"`
			Input      int64 `json:"input_tokens"`
			Output     int64 `json:"output_tokens"`
			CacheRead  int64 `json:"cache_read_input_tokens"`
			CacheWrite int64 `json:"cache_creation_input_tokens"`
		} `json:"usage"`
		Gemini *struct {
			Prompt     int64 `json:"promptTokenCount"`
			Candidates int64 `json:"candidatesTokenCount"`
			Thoughts   int64 `json:"thoughtsTokenCount"`
			Cached     int64 `json:"cachedContentTokenCount"`
		} `json:"usageMetadata"`
	}
	if json.Unmarshal(body, &r) != nil {
		return "", domain.AgentUsage{}
	}
	var text strings.Builder
	var u domain.AgentUsage
	switch kind {
	case "anthropic":
		for _, part := range r.Content {
			text.WriteString(part.Text)
		}
		if r.Usage != nil {
			u = domain.AgentUsage{InputTokens: r.Usage.Input + r.Usage.CacheRead + r.Usage.CacheWrite, CachedTokens: r.Usage.CacheRead, OutputTokens: r.Usage.Output, Reported: true}
		}
	case "gemini":
		if len(r.Candidates) > 0 {
			for _, part := range r.Candidates[0].Content.Parts {
				text.WriteString(part.Text)
			}
		}
		if g := r.Gemini; g != nil {
			u = domain.AgentUsage{InputTokens: g.Prompt, CachedTokens: g.Cached, OutputTokens: g.Candidates + g.Thoughts, Reported: true}
		}
	default:
		if len(r.Choices) > 0 {
			text.WriteString(r.Choices[0].Message.Content)
		}
		if r.Usage != nil {
			u = domain.AgentUsage{InputTokens: r.Usage.Prompt, CachedTokens: r.Usage.Details.Cached, OutputTokens: r.Usage.Completion, Reported: true}
		}
	}
	return strings.TrimSpace(text.String()), u
}
