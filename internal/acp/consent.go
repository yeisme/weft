package acp

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

// Bind consent to the actual endpoint or executable, not the editable display
// name. A change of model within the same provider does not transfer history.
func targetHash(ag domain.ACPAgent, p *domain.AgentProvider) string {
	identity := []any{ag.ID, ag.Kind}
	if p != nil {
		identity = append(identity, p.ID, p.Kind, p.BaseURL)
	} else {
		identity = append(identity, ag.Command, ag.Args, ag.Workdir, ag.RemoteNodeID, ag.EngineID)
	}
	data, _ := json.Marshal(identity)
	return fmt.Sprintf("%x", sha256.Sum256(data))
}

type HistoryPreview struct {
	ConfirmationRequired bool     `json:"confirmation_required"`
	HistoryToken         string   `json:"history_token,omitempty"`
	HistoryCount         int      `json:"history_count"`
	PreviousTarget       string   `json:"previous_target"`
	Target               string   `json:"target"`
	Scopes               []string `json:"scopes"`
}

// A daemon restart or a changed request/history invalidates outstanding grants.
// Signing avoids keeping prompts, secrets or per-preview records in memory.
var consentKey = func() []byte {
	key := make([]byte, 32)
	rand.Read(key)
	return key
}()

func historySignature(sess domain.AgentSession, target turnTarget, req apitypes.AgentPromptRequest, expires int64) string {
	req.HistoryToken = ""
	req.Async, req.Queue = false, false
	last := ""
	if n := len(sess.Messages); n > 0 {
		last = sess.Messages[n-1].ID
	}
	mac := hmac.New(sha256.New, consentKey)
	// Encode AssetIDs separately because nil inherits and [] clears.
	_ = json.NewEncoder(mac).Encode([]any{expires, sess.ID, sess.TargetHash, sess.AgentID, sess.ProviderID,
		sess.AssetIDs, sess.ProjectID, sess.Query, len(sess.Messages), last, collectConversationHistory(sess.Messages),
		target.hash, target.agent.Model, req, req.AssetIDs})
	return strconv.FormatInt(expires, 10) + "." + hex.EncodeToString(mac.Sum(nil))
}

func needsHistoryConsent(sess domain.AgentSession, t turnTarget) bool {
	if len(collectConversationHistory(sess.Messages)) == 0 {
		return false
	}
	if sess.AgentID != t.agent.ID || sess.ProviderID != t.agent.ProviderID {
		return true
	}
	if sess.TargetHash == "" {
		// Legacy threads have no verifiable destination. Offline BYOK stays local.
		return t.agent.Kind != domain.AgentKindBYOK || t.agent.ProviderID != ""
	}
	return sess.TargetHash != t.hash
}

func (m *Manager) checkHistory(_ context.Context, sess domain.AgentSession, t turnTarget, req apitypes.AgentPromptRequest) error {
	if !needsHistoryConsent(sess, t) {
		return nil
	}
	stamp, _, _ := strings.Cut(req.HistoryToken, ".")
	expires, err := strconv.ParseInt(stamp, 10, 64)
	if err != nil || expires <= time.Now().Unix() ||
		!hmac.Equal([]byte(historySignature(sess, t, req, expires)), []byte(req.HistoryToken)) {
		return domain.NewError(domain.ErrHistoryConfirmationRequired, "confirm history transfer to the selected destination before sending")
	}
	return nil
}

// PreviewHistory is local only. It must never contact an external provider,
// execute a tool, append a message, or change the selected session.
func (m *Manager) PreviewHistory(ctx context.Context, sessionID string, req apitypes.AgentPromptRequest) (HistoryPreview, error) {
	sess, err := m.store.GetAgentSession(ctx, sessionID)
	if err != nil {
		return HistoryPreview{}, err
	}
	t, err := m.resolveTarget(ctx, sess, req)
	if err != nil {
		return HistoryPreview{}, err
	}
	zh := strings.HasPrefix(strings.ToLower(firstNonEmpty(req.Locale, sess.Locale)), "zh")
	label := func(cn, en string) string {
		if zh {
			return cn
		}
		return en
	}
	out := HistoryPreview{ConfirmationRequired: needsHistoryConsent(sess, t), HistoryCount: len(collectConversationHistory(sess.Messages)), PreviousTarget: firstNonEmpty(sess.ProviderID, sess.AgentSlug), Target: t.agent.Name, Scopes: []string{}}
	if !out.ConfirmationRequired {
		return out, nil
	}
	if p := t.effectiveProvider(); p != nil {
		addr, _ := url.Parse(p.BaseURL)
		out.Target += " · " + p.Name + " (" + addr.Host + ")"
	} else if t.agent.RemoteNodeID != "" {
		out.Target += " · " + t.agent.RemoteNodeID + " / " + t.agent.EngineID
	}
	if t.agent.Model != "" {
		out.Target += " · " + t.agent.Model
	}
	if ps, err := m.store.Providers(ctx); err == nil {
		for _, p := range ps {
			if p.ID == sess.ProviderID {
				out.PreviousTarget = p.Name
				break
			}
		}
	}
	assets, project := sess.AssetIDs, sess.ProjectID
	w := req.WorkspaceContext
	if req.AssetIDs != nil {
		assets = req.AssetIDs
	} else if w != nil && len(w.SelectedAssetIDs) > 0 {
		assets = w.SelectedAssetIDs
	}
	if req.ProjectID != "" {
		project = req.ProjectID
	} else if w != nil && w.ProjectID != "" {
		project = w.ProjectID
	}
	if len(assets) > 0 {
		out.Scopes = append(out.Scopes, fmt.Sprintf(label("%d 份素材和它们的预览图", "%d assets with their previews"), len(assets)))
	}
	if project != "" {
		out.Scopes = append(out.Scopes, label("文档的简介和一段正文", "The document’s summary and part of its text"))
	}
	if w != nil {
		if len(w.References) > 0 {
			out.Scopes = append(out.Scopes, fmt.Sprintf(label("你提到的 %d 样东西的名字和说明", "Names and descriptions of %d things you mention"), len(w.References)))
		}
		if w.Route != "" || w.TopicID != "" || w.ScreenID != "" {
			out.Scopes = append(out.Scopes, label("你现在打开的是哪一页", "Which page you have open"))
		}
		if w.PrototypeID != "" || w.CanvasBoardID != "" {
			out.Scopes = append(out.Scopes, label("原型或画布现在的样子", "The prototype or canvas as it is now"))
		}
	}
	if m.tools != nil {
		out.Scopes = append(out.Scopes, label("你写下的创作偏好（如果有）", "Your own taste notes, if you wrote any"))
	}
	out.HistoryToken = historySignature(sess, t, req, time.Now().Add(5*time.Minute).Unix())
	return out, nil
}
