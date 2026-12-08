package engine

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/skills"
	"github.com/yeisme/weft/internal/translate"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	DefaultDedupeWindow = 30 * time.Second
	MaxRecursionDepth   = 2
)

// Engine subscribes to domain events on events.Hub, evaluates automation rules
// against the in-memory index, guards against loops & bursts, persists runs,
// and broadcasts engine.run events.
type Engine struct {
	store     *store.Store
	index     *index.Engine
	hub       kernel.EventHub
	skills    *skills.Engine
	acpMgr    *acp.Manager
	translate *translate.Service
	dataDir   string

	dedupeWindow time.Duration
	dedupeMu     sync.Mutex
	lastFired    map[string]time.Time

	activeDepth atomic.Int32
	stopMu      sync.Mutex
	cancel      context.CancelFunc
	done        chan struct{}
}

// Config configures the event-driven automation engine.
type Config struct {
	Store        *store.Store
	Index        *index.Engine
	Hub          kernel.EventHub
	Skills       *skills.Engine
	ACP          *acp.Manager
	Translate    *translate.Service
	DataDir      string
	DedupeWindow time.Duration
}

func New(cfg Config) *Engine {
	win := cfg.DedupeWindow
	if win <= 0 {
		win = DefaultDedupeWindow
	}
	return &Engine{
		store:        cfg.Store,
		index:        cfg.Index,
		hub:          cfg.Hub,
		skills:       cfg.Skills,
		acpMgr:       cfg.ACP,
		translate:    cfg.Translate,
		dataDir:      strings.TrimSpace(cfg.DataDir),
		dedupeWindow: win,
		lastFired:    make(map[string]time.Time),
	}
}

// Start loads disk-defined rules/skills and subscribes to events.Hub in the background.
func (e *Engine) Start(ctx context.Context) error {
	_, _ = e.Reload(ctx)
	if e.hub == nil {
		return nil
	}
	e.stopMu.Lock()
	if e.cancel != nil {
		e.stopMu.Unlock()
		return nil
	}
	runCtx, cancel := context.WithCancel(ctx)
	sub, err := e.hub.Subscribe(runCtx, 0)
	if err != nil {
		cancel()
		e.stopMu.Unlock()
		return err
	}
	done := make(chan struct{})
	e.cancel = cancel
	e.done = done
	e.stopMu.Unlock()

	go func() {
		defer close(done)
		defer sub.Cancel()
		for {
			select {
			case <-runCtx.Done():
				return
			case ev, open := <-sub.Events:
				if !open {
					return
				}
				e.HandleEvent(runCtx, ev)
			}
		}
	}()
	return nil
}

// Stop terminates the event subscriber goroutine cleanly.
func (e *Engine) Stop() {
	e.stopMu.Lock()
	cancel := e.cancel
	done := e.done
	e.cancel = nil
	e.done = nil
	e.stopMu.Unlock()
	if cancel != nil {
		cancel()
	}
	if done != nil {
		<-done
	}
}

// HandleEvent evaluates all enabled automation rules matching ev.Type with 30s
// deduplication and recursion depth guard (depth <= 2).
func (e *Engine) HandleEvent(ctx context.Context, ev domain.Event) {
	switch ev.Type {
	case domain.EventVaultAsset, domain.EventCreatorTags, domain.EventCreatorProject:
	default:
		return
	}
	if e.store == nil || e.store.ReadOnly() {
		return
	}
	depth := e.activeDepth.Add(1)
	defer e.activeDepth.Add(-1)
	if int(depth) > MaxRecursionDepth {
		return
	}

	rules, err := e.store.ListAutomationRules(ctx)
	if err != nil {
		return
	}
	entityID := extractEventEntityID(ev)
	for _, rule := range rules {
		if !rule.Enabled || rule.TriggerEvent != string(ev.Type) {
			continue
		}
		if !e.matchesEvent(ctx, rule, ev.Type, entityID) {
			continue
		}
		dedupeKey := rule.ID + "|" + entityID
		if !e.allowFire(dedupeKey) {
			continue
		}
		e.executeRule(ctx, rule, ev.Type, entityID)
	}
}

func (e *Engine) allowFire(key string) bool {
	now := time.Now()
	e.dedupeMu.Lock()
	defer e.dedupeMu.Unlock()
	if prev, ok := e.lastFired[key]; ok && now.Sub(prev) < e.dedupeWindow {
		return false
	}
	e.lastFired[key] = now
	if len(e.lastFired) > 1024 {
		for k, ts := range e.lastFired {
			if now.Sub(ts) >= e.dedupeWindow {
				delete(e.lastFired, k)
			}
		}
	}
	return true
}

func (e *Engine) matchesEvent(ctx context.Context, rule domain.AutomationRule, evType domain.EventType, entityID string) bool {
	q := strings.TrimSpace(rule.FilterQuery)
	if evType == domain.EventCreatorProject {
		if entityID == "" {
			return q == ""
		}
		proj, err := e.store.GetProject(ctx, entityID)
		if err != nil {
			return false
		}
		return projectMatchesQuery(proj, q)
	}
	if e.index == nil {
		return false
	}
	res := e.index.Search(index.SearchRequest{Query: q, Limit: 200, IncludeUserPrivate: true})
	if res.Total == 0 {
		return false
	}
	if entityID == "" {
		return true
	}
	for _, a := range res.Items {
		if a.ID == entityID {
			return true
		}
	}
	return false
}

func (e *Engine) executeRule(ctx context.Context, rule domain.AutomationRule, evType domain.EventType, entityID string) {
	started := time.Now()
	status := "ok"
	var summary string

	switch rule.ActionKind {
	case domain.RuleActionRunSkill:
		slug := strField(rule.ActionConfig, "skill_slug")
		if slug == "" {
			slug = "auto-tagger"
		}
		if e.skills == nil {
			status, summary = "skipped", "skills engine unavailable"
		} else {
			req := apitypes.RunSkillRequest{Query: rule.FilterQuery}
			if evType == domain.EventCreatorProject && entityID != "" {
				req.ProjectID = entityID
			} else if entityID != "" {
				req.AssetIDs = []string{entityID}
			}
			run, err := e.skills.Run(ctx, slug, req)
			if err != nil {
				status, summary = "error", domain.RedactSensitiveText(err.Error())
			} else {
				summary = fmt.Sprintf("Ran skill %s (%s, %d proposals)", slug, run.Mode, len(run.Proposals))
			}
		}
	case domain.RuleActionRunAgent:
		agentSlug := firstStr(strField(rule.ActionConfig, "agent_slug"), strField(rule.ActionConfig, "agent_id"), "weft-byok")
		prompt := firstStr(strField(rule.ActionConfig, "prompt"), "Review matched items and propose improvements.")
		if e.acpMgr == nil {
			status, summary = "skipped", "acp manager unavailable"
		} else {
			_, mode, err := e.acpMgr.CompleteWithAgent(ctx, agentSlug, "", prompt)
			if err != nil {
				status, summary = "error", domain.RedactSensitiveText(err.Error())
			} else {
				summary = fmt.Sprintf("Ran agent %s (%s)", agentSlug, mode)
			}
		}
	case domain.RuleActionAutoTranslate:
		targetLocale := firstStr(strField(rule.ActionConfig, "target_locale"), "en")
		if e.translate == nil || entityID == "" {
			status, summary = "skipped", "translate service unavailable or missing target entity"
		} else {
			eType := "asset"
			if evType == domain.EventCreatorProject {
				eType = "project"
			}
			res, err := e.translate.Run(ctx, apitypes.TranslateRunRequest{
				EntityType:   eType,
				EntityID:     entityID,
				TargetLocale: targetLocale,
				AgentID:      strField(rule.ActionConfig, "agent_id"),
				Persist:      true,
			})
			if err != nil {
				status, summary = "error", domain.RedactSensitiveText(err.Error())
			} else {
				summary = fmt.Sprintf("Translated %s:%s -> %s (%s, %d tokens preserved)", eType, entityID, res.TargetLocale, res.ProviderMode, res.PreservedTokens)
			}
		}
	case domain.RuleActionAddTags:
		tagsRaw := strSliceField(rule.ActionConfig, "tags")
		if len(tagsRaw) == 0 {
			if single := strField(rule.ActionConfig, "tag"); single != "" {
				tagsRaw = []string{single}
			}
		}
		var parsed []domain.AssetTag
		for _, raw := range tagsRaw {
			if t, err := domain.ParseTag(raw); err == nil {
				parsed = append(parsed, t)
			}
		}
		if len(parsed) == 0 || entityID == "" {
			status, summary = "skipped", "no valid tags or target asset"
		} else {
			res, err := e.store.BatchMutateAssets(ctx, store.BatchMutationSpec{
				Actor:    "engine:" + rule.Slug,
				Summary:  fmt.Sprintf("Automation %s added tags", rule.Name),
				AssetIDs: []string{entityID},
				AddTags:  parsed,
			})
			if err != nil {
				status, summary = "error", domain.RedactSensitiveText(err.Error())
			} else {
				if e.index != nil {
					for _, id := range res.UpdatedIDs {
						e.index.SyncAssetFromStore(ctx, e.store, id)
					}
				}
				summary = fmt.Sprintf("Added %d tag(s) to %s (change_id=%s)", len(parsed), entityID, res.ChangeID)
			}
		}
	default:
		status, summary = "error", "unsupported action_kind"
	}

	runRecord, _ := e.store.RecordAutomationRun(ctx, domain.AutomationRun{
		RuleID:       rule.ID,
		RuleName:     rule.Name,
		TriggerEvent: string(evType),
		TriggerRef:   entityID,
		Status:       status,
		Summary:      summary,
		DurationMS:   time.Since(started).Milliseconds(),
		CreatedAt:    time.Now().UTC(),
	})
	if e.hub != nil {
		if pub, ok := e.hub.(events.Publisher); ok {
			_, _ = pub.Publish(ctx, domain.EventEngineRun, map[string]any{
				"run_id":        runRecord.ID,
				"rule_id":       rule.ID,
				"rule_slug":     rule.Slug,
				"rule_name":     rule.Name,
				"trigger_event": string(evType),
				"trigger_ref":   entityID,
				"status":        status,
				"summary":       summary,
				"duration_ms":   runRecord.DurationMS,
			})
		}
	}
}

// TestRule runs a non-mutating dry-run evaluation for ruleID against the live index/store.
func (e *Engine) TestRule(ctx context.Context, ruleID string) (apitypes.AutomationRuleTestResponse, error) {
	if e.store == nil {
		return apitypes.AutomationRuleTestResponse{}, domain.NewError(domain.ErrDaemonRequired, "store unavailable")
	}
	rule, err := e.store.GetAutomationRule(ctx, ruleID)
	if err != nil {
		return apitypes.AutomationRuleTestResponse{}, err
	}
	sampleIDs := []string{}
	matched := 0
	if rule.TriggerEvent == string(domain.EventCreatorProject) {
		projects, err := e.store.ListProjects(ctx, "")
		if err == nil {
			for _, p := range projects {
				if projectMatchesQuery(p, rule.FilterQuery) {
					matched++
					if len(sampleIDs) < 10 {
						sampleIDs = append(sampleIDs, p.ID)
					}
				}
			}
		}
	} else if e.index != nil {
		res := e.index.Search(index.SearchRequest{Query: rule.FilterQuery, Limit: 10, IncludeUserPrivate: true})
		matched = res.Total
		for _, a := range res.Items {
			sampleIDs = append(sampleIDs, a.ID)
		}
	}
	return apitypes.AutomationRuleTestResponse{
		RuleID:         rule.ID,
		MatchedCount:   matched,
		SampleAssetIDs: sampleIDs,
		PlannedAction:  describePlannedAction(rule),
	}, nil
}

func describePlannedAction(rule domain.AutomationRule) string {
	switch rule.ActionKind {
	case domain.RuleActionRunSkill:
		return fmt.Sprintf("run_skill(%s)", firstStr(strField(rule.ActionConfig, "skill_slug"), "auto-tagger"))
	case domain.RuleActionRunAgent:
		return fmt.Sprintf("run_agent(%s)", firstStr(strField(rule.ActionConfig, "agent_slug"), strField(rule.ActionConfig, "agent_id"), "weft-byok"))
	case domain.RuleActionAutoTranslate:
		return fmt.Sprintf("auto_translate(%s)", firstStr(strField(rule.ActionConfig, "target_locale"), "en"))
	case domain.RuleActionAddTags:
		tags := strSliceField(rule.ActionConfig, "tags")
		return fmt.Sprintf("add_tags(%s)", strings.Join(tags, ","))
	default:
		return string(rule.ActionKind)
	}
}

func extractEventEntityID(ev domain.Event) string {
	if len(ev.Data) == 0 {
		return ""
	}
	var m map[string]any
	if err := json.Unmarshal(ev.Data, &m); err != nil {
		return ""
	}
	for _, k := range []string{"asset_id", "project_id", "id"} {
		if s, ok := m[k].(string); ok && strings.TrimSpace(s) != "" {
			return strings.TrimSpace(s)
		}
	}
	return ""
}

func projectMatchesQuery(p domain.CreatorProject, query string) bool {
	q := strings.ToLower(strings.TrimSpace(query))
	if q == "" {
		return true
	}
	for _, tok := range strings.Fields(q) {
		if strings.HasPrefix(tok, "stage:") {
			want := strings.TrimPrefix(tok, "stage:")
			if strings.ToLower(string(p.Stage)) != want {
				return false
			}
			continue
		}
		if strings.HasPrefix(tok, "tier:") || strings.HasPrefix(tok, "license:") {
			_, want, _ := strings.Cut(tok, ":")
			if strings.ToLower(string(p.LicenseTier)) != want {
				return false
			}
			continue
		}
		hay := strings.ToLower(p.Title + " " + p.Summary + " " + p.Slug + " " + strings.Join(p.Tags, " "))
		if !strings.Contains(hay, tok) {
			return false
		}
	}
	return true
}
