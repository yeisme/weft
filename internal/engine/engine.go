package engine

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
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
	acpMgr              *acp.Manager
	translate           *translate.Service
	mcpCaller           MCPCaller
	webhookClient       *http.Client
	webhookAllowedHosts []string
	dataDir             string

	dedupeWindow time.Duration
	dedupeMu     sync.Mutex
	lastFired    map[string]time.Time

	cursorMu   sync.RWMutex
	cursorSeq  uint64
	cursorRing []CursorEvent

	v3RulesMu sync.RWMutex
	v3Rules   map[string]domain.AutomationRule

	activeDepth atomic.Int32
	stopMu      sync.Mutex
	cancel      context.CancelFunc
	done        chan struct{}
}

// Config configures the event-driven automation engine.
type Config struct {
	Store               *store.Store
	Index               *index.Engine
	Hub                 kernel.EventHub
	Skills              *skills.Engine
	ACP                 *acp.Manager
	Translate           *translate.Service
	MCPCaller           MCPCaller
	WebhookHTTPClient   *http.Client
	WebhookAllowedHosts []string
	DataDir             string
	DedupeWindow        time.Duration
}

func New(cfg Config) *Engine {
	win := cfg.DedupeWindow
	if win <= 0 {
		win = DefaultDedupeWindow
	}
	return &Engine{
		store:               cfg.Store,
		index:               cfg.Index,
		hub:                 cfg.Hub,
		skills:              cfg.Skills,
		acpMgr:              cfg.ACP,
		translate:           cfg.Translate,
		mcpCaller:           cfg.MCPCaller,
		webhookClient:       cfg.WebhookHTTPClient,
		webhookAllowedHosts: append([]string(nil), cfg.WebhookAllowedHosts...),
		dataDir:             strings.TrimSpace(cfg.DataDir),
		dedupeWindow:        win,
		lastFired:           make(map[string]time.Time),
		v3Rules:             make(map[string]domain.AutomationRule),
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
	if !isSubscribedEvent(ev.Type) {
		return
	}
	op := extractEventOp(ev)
	entityID := extractEventEntityID(ev)
	e.recordCursorEvent(ev, entityID, op)
	if e.store == nil || e.store.ReadOnly() {
		return
	}
	switch op {
	case "deleted", "node_deleted", "edge_deleted", "starter_seeded":
		return
	}
	evDepth := extractEventEngineDepth(ev)
	if evDepth >= MaxRecursionDepth {
		return
	}
	depth := e.activeDepth.Add(1)
	defer e.activeDepth.Add(-1)
	effectiveDepth := int(depth)
	if evDepth+1 > effectiveDepth {
		effectiveDepth = evDepth + 1
	}
	if effectiveDepth > MaxRecursionDepth {
		return
	}

	rules := e.listEffectiveRules(ctx)
	for _, rule := range rules {
		if !rule.Enabled || rule.TriggerEvent != string(ev.Type) {
			continue
		}
		if !e.matchesEvent(ctx, rule, ev, entityID) {
			continue
		}
		dedupeKey := rule.ID + "|" + entityID
		if !e.allowFire(dedupeKey) {
			continue
		}
		e.executeRule(ctx, rule, ev.Type, entityID, effectiveDepth)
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

func (e *Engine) matchesEvent(ctx context.Context, rule domain.AutomationRule, ev domain.Event, entityID string) bool {
	evType := ev.Type
	q := strings.TrimSpace(rule.FilterQuery)
	if isV3EntityEvent(evType) {
		return matchesV3EventQuery(ev, entityID, q)
	}
	switch evType {
	case domain.EventCreatorProject:
		if entityID == "" {
			return q == ""
		}
		proj, err := e.store.GetProject(ctx, entityID)
		if err != nil {
			return false
		}
		return projectMatchesQuery(proj, q)
	case domain.EventResearchDigest:
		if entityID == "" {
			return q == ""
		}
		d, err := e.store.GetResearchDigest(ctx, entityID)
		if err != nil {
			return false
		}
		return digestMatchesQuery(d, q)
	case domain.EventCreatorTask:
		if entityID == "" {
			return q == ""
		}
		tsk, err := e.store.GetTask(ctx, entityID)
		if err != nil {
			return false
		}
		return taskMatchesQuery(tsk, q)
	case domain.EventCanvasUpdated:
		if entityID == "" {
			return q == ""
		}
		node, err := e.store.GetCanvasNode(ctx, entityID)
		if err != nil {
			return false
		}
		return canvasNodeMatchesQuery(node, q)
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

func (e *Engine) executeRule(ctx context.Context, rule domain.AutomationRule, evType domain.EventType, entityID string, effectiveDepth int) {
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
			} else if evType == domain.EventVaultAsset && entityID != "" {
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
		if evType == domain.EventCreatorTask && entityID != "" {
			if tsk, err := e.store.GetTask(ctx, entityID); err == nil {
				prompt = fmt.Sprintf("%s\n\nTask [%s/%s]: %s\n%s", prompt, strings.ToUpper(string(tsk.Priority)), tsk.Status, tsk.Title, tsk.DescriptionMD)
			}
		}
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
	case domain.RuleActionAddCanvasNode:
		status, summary = e.executeAddCanvasNode(ctx, rule, evType, entityID, effectiveDepth)
	case domain.RuleActionCreateTask:
		status, summary = e.executeCreateTask(ctx, rule, evType, entityID, effectiveDepth)
	case domain.RuleActionCallMCPTool:
		status, summary = e.executeCallMCPTool(ctx, rule, evType, entityID)
	case domain.RuleActionWebhookPost:
		status, summary = e.executeWebhookPost(ctx, rule, evType, entityID)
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

func (e *Engine) executeAddCanvasNode(ctx context.Context, rule domain.AutomationRule, evType domain.EventType, entityID string, effectiveDepth int) (string, string) {
	boardID := firstStr(strField(rule.ActionConfig, "board_id"), "default")
	kind := resolveCanvasNodeKind(strField(rule.ActionConfig, "kind"), evType)
	refID := strings.TrimSpace(entityID)
	title := strField(rule.ActionConfig, "title")
	bodyMD := strField(rule.ActionConfig, "body_md")
	color := strField(rule.ActionConfig, "color")
	meta := map[string]any{
		"source":    "engine",
		"rule_slug": rule.Slug,
	}

	switch evType {
	case domain.EventResearchDigest:
		if entityID != "" {
			if d, err := e.store.GetResearchDigest(ctx, entityID); err == nil {
				refID = d.ID
				if title == "" {
					title = d.Title
				}
				if bodyMD == "" {
					if len(d.DiffHighlights) > 0 {
						bodyMD = strings.Join(d.DiffHighlights, "\n- ")
					} else {
						bodyMD = d.SummaryMD
					}
				}
				if color == "" {
					color = "#2F855A"
				}
				meta["watch_id"] = d.WatchID
				meta["provider_mode"] = d.ProviderMode
			}
		}
	case domain.EventCreatorTask:
		if entityID != "" {
			if tsk, err := e.store.GetTask(ctx, entityID); err == nil {
				refID = tsk.ID
				if title == "" {
					title = tsk.Title
				}
				if bodyMD == "" {
					bodyMD = tsk.DescriptionMD
				}
				meta["status"] = string(tsk.Status)
				meta["priority"] = string(tsk.Priority)
				meta["assignee_kind"] = string(tsk.AssigneeKind)
			}
		}
	case domain.EventVaultAsset, domain.EventCreatorTags:
		if entityID != "" {
			if a, err := e.store.GetAsset(ctx, entityID); err == nil {
				refID = a.ID
				if title == "" {
					title = a.Title
				}
				if bodyMD == "" {
					bodyMD = firstStr(a.Summary, a.Note, a.Excerpt)
				}
				meta["stage"] = string(a.Stage)
			}
		}
	case domain.EventCreatorProject:
		if entityID != "" {
			if p, err := e.store.GetProject(ctx, entityID); err == nil {
				refID = p.ID
				if title == "" {
					title = p.Title
				}
				if bodyMD == "" {
					bodyMD = p.Summary
				}
			}
		}
	case domain.EventCanvasUpdated:
		if entityID != "" {
			if n, err := e.store.GetCanvasNode(ctx, entityID); err == nil {
				refID = n.ID
				if title == "" {
					title = "Follow-up: " + firstStr(n.Title, n.ID)
				}
				if bodyMD == "" {
					bodyMD = n.BodyMD
				}
			}
		}
	}
	if title == "" {
		title = firstStr(rule.Name, "Automation Card")
	}

	existing, _, err := e.store.GetCanvasBoard(ctx, boardID)
	if err != nil {
		return "error", domain.RedactSensitiveText(err.Error())
	}
	for _, n := range existing {
		if refID != "" && n.RefID == refID {
			return "skipped", fmt.Sprintf("Canvas node already exists on %s for ref_id=%s", boardID, refID)
		}
		if refID == "" && strings.EqualFold(strings.TrimSpace(n.Title), strings.TrimSpace(title)) {
			return "skipped", fmt.Sprintf("Canvas node %q already exists on %s", title, boardID)
		}
	}

	// Place cleanly below existing cards without overlapping.
	posX, posY := 48.0, 48.0
	if len(existing) > 0 {
		maxBottom := 48.0
		for _, n := range existing {
			bottom := n.Y + n.H
			if bottom > maxBottom {
				maxBottom = bottom
			}
		}
		posY = maxBottom + 48.0
	}

	created, err := e.store.CreateCanvasNode(ctx, domain.CanvasNode{
		BoardID: boardID,
		Kind:    kind,
		RefID:   refID,
		Title:   title,
		BodyMD:  bodyMD,
		X:       posX,
		Y:       posY,
		W:       276,
		H:       164,
		Color:   color,
		ZIndex:  2 + len(existing),
		Meta:    meta,
	})
	if err != nil {
		return "error", domain.RedactSensitiveText(err.Error())
	}
	if e.hub != nil {
		if pub, ok := e.hub.(events.Publisher); ok {
			_, _ = pub.Publish(ctx, domain.EventCanvasUpdated, map[string]any{
				"op":           "node_created",
				"board_id":     created.BoardID,
				"node_id":      created.ID,
				"source":       "engine",
				"engine_depth": effectiveDepth,
			})
		}
	}
	return "ok", fmt.Sprintf("Added %s canvas node %s on board %s", created.Kind, created.ID, created.BoardID)
}

func (e *Engine) executeCreateTask(ctx context.Context, rule domain.AutomationRule, evType domain.EventType, entityID string, effectiveDepth int) (string, string) {
	var srcTitle, srcDesc, topicID, projectID string
	var assetIDs []string
	switch evType {
	case domain.EventResearchDigest:
		if entityID != "" {
			if d, err := e.store.GetResearchDigest(ctx, entityID); err == nil {
				srcTitle = d.Title
				srcDesc = firstStr(strings.Join(d.DiffHighlights, "\n- "), d.SummaryMD)
				if d.TargetKind == string(domain.ResearchTargetTopic) {
					topicID = d.TargetID
				}
				assetIDs = append(assetIDs, d.AttachedAssetIDs...)
			}
		}
	case domain.EventVaultAsset, domain.EventCreatorTags:
		if entityID != "" {
			if a, err := e.store.GetAsset(ctx, entityID); err == nil {
				srcTitle = a.Title
				srcDesc = firstStr(a.Summary, a.Note, a.Excerpt)
				assetIDs = []string{a.ID}
			}
		}
	case domain.EventCreatorProject:
		if entityID != "" {
			if p, err := e.store.GetProject(ctx, entityID); err == nil {
				srcTitle = p.Title
				srcDesc = p.Summary
				projectID = p.ID
			}
		}
	case domain.EventCanvasUpdated:
		if entityID != "" {
			if n, err := e.store.GetCanvasNode(ctx, entityID); err == nil {
				srcTitle = n.Title
				srcDesc = n.BodyMD
			}
		}
	case domain.EventCreatorTask:
		if entityID != "" {
			if tsk, err := e.store.GetTask(ctx, entityID); err == nil {
				srcTitle = tsk.Title
				srcDesc = tsk.DescriptionMD
				topicID = tsk.TopicID
				projectID = tsk.ProjectID
			}
		}
	}

	titleTpl := strField(rule.ActionConfig, "title")
	title := ""
	switch {
	case titleTpl != "" && strings.Contains(titleTpl, "{{title}}"):
		title = strings.ReplaceAll(titleTpl, "{{title}}", firstStr(srcTitle, entityID, rule.Name))
	case titleTpl != "":
		title = titleTpl
	case srcTitle != "":
		title = "Follow up: " + srcTitle
	default:
		title = "Follow up: " + rule.Name
	}
	title = strings.TrimSpace(title)

	desc := firstStr(strField(rule.ActionConfig, "description_md"), strField(rule.ActionConfig, "body_md"), srcDesc)
	sourceTag := "engine:" + rule.Slug
	if entityID != "" {
		sourceMarker := fmt.Sprintf("<!-- source:%s:%s -->", rule.Slug, entityID)
		if !strings.Contains(desc, sourceMarker) {
			if desc != "" {
				desc += "\n\n"
			}
			desc += sourceMarker
		}
	}

	existingTasks, err := e.store.ListTasks(ctx, store.TaskFilter{})
	if err != nil {
		return "error", domain.RedactSensitiveText(err.Error())
	}
	for _, t := range existingTasks {
		if strings.EqualFold(strings.TrimSpace(t.Title), title) {
			return "skipped", fmt.Sprintf("Task %q already exists (%s)", title, t.ID)
		}
		if entityID != "" && strings.Contains(t.DescriptionMD, fmt.Sprintf("source:%s:%s", rule.Slug, entityID)) {
			return "skipped", fmt.Sprintf("Task already created for %s (%s)", entityID, t.ID)
		}
	}

	priority := domain.TaskPriority(strings.ToLower(firstStr(strField(rule.ActionConfig, "priority"), string(domain.PriorityP1))))
	if !priority.Valid() {
		priority = domain.PriorityP1
	}
	taskStatus := domain.TaskStatus(strings.ToLower(firstStr(strField(rule.ActionConfig, "status"), string(domain.TaskTodo))))
	if !taskStatus.Valid() {
		taskStatus = domain.TaskTodo
	}
	if cfgTopic := strField(rule.ActionConfig, "topic_id"); cfgTopic != "" {
		topicID = cfgTopic
	}
	if cfgProject := strField(rule.ActionConfig, "project_id"); cfgProject != "" {
		projectID = cfgProject
	}
	tags := append([]string{sourceTag}, strSliceField(rule.ActionConfig, "tags")...)

	created, err := e.store.CreateTask(ctx, domain.CreatorTask{
		Title:         title,
		DescriptionMD: desc,
		Status:        taskStatus,
		Priority:      priority,
		TopicID:       topicID,
		ProjectID:     projectID,
		AssetIDs:      assetIDs,
		Tags:          tags,
		AssigneeKind:  domain.AssigneeUser,
	})
	if err != nil {
		return "error", domain.RedactSensitiveText(err.Error())
	}
	if e.hub != nil {
		if pub, ok := e.hub.(events.Publisher); ok {
			_, _ = pub.Publish(ctx, domain.EventCreatorTask, map[string]any{
				"op":           "created",
				"id":           created.ID,
				"status":       string(created.Status),
				"source":       "engine",
				"engine_depth": effectiveDepth,
			})
		}
	}
	return "ok", fmt.Sprintf("Created task %s (%s)", created.ID, created.Title)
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
	switch rule.TriggerEvent {
	case string(domain.EventCreatorProject):
		if projects, err := e.store.ListProjects(ctx, ""); err == nil {
			for _, p := range projects {
				if projectMatchesQuery(p, rule.FilterQuery) {
					matched++
					if len(sampleIDs) < 10 {
						sampleIDs = append(sampleIDs, p.ID)
					}
				}
			}
		}
	case string(domain.EventResearchDigest):
		if digests, _, err := e.store.ListResearchDigests(ctx, store.ResearchDigestFilter{Limit: 200}); err == nil {
			for _, d := range digests {
				if digestMatchesQuery(d, rule.FilterQuery) {
					matched++
					if len(sampleIDs) < 10 {
						sampleIDs = append(sampleIDs, d.ID)
					}
				}
			}
		}
	case string(domain.EventCreatorTask):
		if tasks, err := e.store.ListTasks(ctx, store.TaskFilter{}); err == nil {
			for _, tsk := range tasks {
				if taskMatchesQuery(tsk, rule.FilterQuery) {
					matched++
					if len(sampleIDs) < 10 {
						sampleIDs = append(sampleIDs, tsk.ID)
					}
				}
			}
		}
	case string(domain.EventCanvasUpdated):
		if boards, err := e.store.ListCanvasBoards(ctx); err == nil {
			for _, b := range boards {
				if nodes, _, nErr := e.store.GetCanvasBoard(ctx, b.BoardID); nErr == nil {
					for _, n := range nodes {
						if canvasNodeMatchesQuery(n, rule.FilterQuery) {
							matched++
							if len(sampleIDs) < 10 {
								sampleIDs = append(sampleIDs, n.ID)
							}
						}
					}
				}
			}
		}
	default:
		if e.index != nil {
			res := e.index.Search(index.SearchRequest{Query: rule.FilterQuery, Limit: 10, IncludeUserPrivate: true})
			matched = res.Total
			for _, a := range res.Items {
				sampleIDs = append(sampleIDs, a.ID)
			}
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
	case domain.RuleActionAddCanvasNode:
		boardID := firstStr(strField(rule.ActionConfig, "board_id"), "default")
		kind := resolveCanvasNodeKind(strField(rule.ActionConfig, "kind"), domain.EventType(rule.TriggerEvent))
		return fmt.Sprintf("add_canvas_node(board=%s,kind=%s)", boardID, kind)
	case domain.RuleActionCreateTask:
		title := firstStr(strField(rule.ActionConfig, "title"), "Follow up")
		priority := firstStr(strField(rule.ActionConfig, "priority"), "p1")
		return fmt.Sprintf("create_task(title=%s,priority=%s)", title, priority)
	case domain.RuleActionCallMCPTool:
		tool := firstStr(strField(rule.ActionConfig, "tool"), strField(rule.ActionConfig, "prefixed_tool"), "ext__unknown")
		return fmt.Sprintf("call_mcp_tool(%s)", tool)
	case domain.RuleActionWebhookPost:
		target := strField(rule.ActionConfig, "url")
		if u, err := url.Parse(target); err == nil && u.Hostname() != "" {
			return fmt.Sprintf("webhook_post(%s)", u.Hostname())
		}
		return "webhook_post"
	default:
		return string(rule.ActionKind)
	}
}

func resolveCanvasNodeKind(raw string, evType domain.EventType) domain.CanvasNodeKind {
	k := domain.CanvasNodeKind(strings.ToLower(strings.TrimSpace(raw)))
	if k.Valid() {
		return k
	}
	switch evType {
	case domain.EventResearchDigest:
		return domain.CanvasNodeDigest
	case domain.EventCreatorTask:
		return domain.CanvasNodeTask
	case domain.EventVaultAsset, domain.EventCreatorTags:
		return domain.CanvasNodeAsset
	default:
		return domain.CanvasNodeNote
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
	for _, k := range []string{
		"asset_id", "project_id", "digest_id", "task_id", "node_id",
		"prototype_id", "playbook_id", "design_system_id", "plugin_id",
		"handoff_id", "connector_id", "share_id", "id",
	} {
		if s, ok := m[k].(string); ok && strings.TrimSpace(s) != "" {
			return strings.TrimSpace(s)
		}
	}
	return ""
}

func extractEventOp(ev domain.Event) string {
	if len(ev.Data) == 0 {
		return ""
	}
	var m map[string]any
	if err := json.Unmarshal(ev.Data, &m); err != nil {
		return ""
	}
	if s, ok := m["op"].(string); ok {
		return strings.ToLower(strings.TrimSpace(s))
	}
	return ""
}

func extractEventEngineDepth(ev domain.Event) int {
	if len(ev.Data) == 0 {
		return 0
	}
	var m map[string]any
	if err := json.Unmarshal(ev.Data, &m); err != nil {
		return 0
	}
	if v, ok := m["engine_depth"].(float64); ok && v > 0 {
		return int(v)
	}
	return 0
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

func digestMatchesQuery(d domain.ResearchDigest, query string) bool {
	q := strings.ToLower(strings.TrimSpace(query))
	if q == "" {
		return true
	}
	for _, tok := range strings.Fields(q) {
		if strings.HasPrefix(tok, "target_kind:") {
			if strings.ToLower(d.TargetKind) != strings.TrimPrefix(tok, "target_kind:") {
				return false
			}
			continue
		}
		if strings.HasPrefix(tok, "target:") || strings.HasPrefix(tok, "target_id:") {
			_, want, _ := strings.Cut(tok, ":")
			if strings.ToLower(d.TargetID) != want {
				return false
			}
			continue
		}
		if strings.HasPrefix(tok, "watch:") || strings.HasPrefix(tok, "watch_id:") {
			_, want, _ := strings.Cut(tok, ":")
			if strings.ToLower(d.WatchID) != want {
				return false
			}
			continue
		}
		if strings.HasPrefix(tok, "mode:") {
			if strings.ToLower(d.ProviderMode) != strings.TrimPrefix(tok, "mode:") {
				return false
			}
			continue
		}
		hay := strings.ToLower(d.Title + " " + d.SummaryMD + " " + strings.Join(d.DiffHighlights, " "))
		if !strings.Contains(hay, tok) {
			return false
		}
	}
	return true
}

func taskMatchesQuery(t domain.CreatorTask, query string) bool {
	q := strings.ToLower(strings.TrimSpace(query))
	if q == "" {
		return true
	}
	for _, tok := range strings.Fields(q) {
		if strings.HasPrefix(tok, "priority:") {
			if strings.ToLower(string(t.Priority)) != strings.TrimPrefix(tok, "priority:") {
				return false
			}
			continue
		}
		if strings.HasPrefix(tok, "status:") {
			if strings.ToLower(string(t.Status)) != strings.TrimPrefix(tok, "status:") {
				return false
			}
			continue
		}
		if strings.HasPrefix(tok, "assignee:") {
			if strings.ToLower(string(t.AssigneeKind)) != strings.TrimPrefix(tok, "assignee:") {
				return false
			}
			continue
		}
		if strings.HasPrefix(tok, "topic:") {
			if strings.ToLower(t.TopicID) != strings.TrimPrefix(tok, "topic:") {
				return false
			}
			continue
		}
		if strings.HasPrefix(tok, "project:") {
			if strings.ToLower(t.ProjectID) != strings.TrimPrefix(tok, "project:") {
				return false
			}
			continue
		}
		if strings.HasPrefix(tok, "tag:") || strings.HasPrefix(tok, "#") {
			want := strings.TrimPrefix(strings.TrimPrefix(tok, "tag:"), "#")
			found := false
			for _, tg := range t.Tags {
				if strings.EqualFold(strings.TrimPrefix(tg, "#"), want) {
					found = true
					break
				}
			}
			if !found {
				return false
			}
			continue
		}
		hay := strings.ToLower(t.Title + " " + t.DescriptionMD + " " + strings.Join(t.Tags, " "))
		if !strings.Contains(hay, tok) {
			return false
		}
	}
	return true
}

func canvasNodeMatchesQuery(n domain.CanvasNode, query string) bool {
	q := strings.ToLower(strings.TrimSpace(query))
	if q == "" {
		return true
	}
	for _, tok := range strings.Fields(q) {
		if strings.HasPrefix(tok, "board:") {
			if strings.ToLower(n.BoardID) != strings.TrimPrefix(tok, "board:") {
				return false
			}
			continue
		}
		if strings.HasPrefix(tok, "kind:") {
			if strings.ToLower(string(n.Kind)) != strings.TrimPrefix(tok, "kind:") {
				return false
			}
			continue
		}
		hay := strings.ToLower(n.Title + " " + n.BodyMD + " " + n.RefID)
		if !strings.Contains(hay, tok) {
			return false
		}
	}
	return true
}
