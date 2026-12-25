package research

import (
	"slices"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

// RunDTO is a run as the API shows it. AgentName is filled in by the caller.
func RunDTO(r domain.ResearchRun) apitypes.ResearchRunDTO {
	out := apitypes.ResearchRunDTO{
		ID: r.ID, SessionID: r.SessionID, Origin: string(r.Origin), Title: r.Title, Question: r.Question,
		AgentID: r.AgentID, Model: r.Model, Status: string(r.Status), Phase: string(r.Phase), Note: r.Note,
		Links: linkDTOs(r.Links), Steps: []apitypes.ResearchStepDTO{}, Sources: []apitypes.ResearchRunSourceDTO{},
		Suggestions: []apitypes.ResearchSuggestionDTO{}, Counts: countsOf(r),
		Limits: apitypes.ResearchLimitsDTO{MaxPages: r.Limits.MaxPages, MaxSearches: r.Limits.MaxSearches, MaxMinutes: r.Limits.MaxMinutes},
		Error:  domain.RedactSensitiveText(r.Error), Read: !r.ReadAt.IsZero(), CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
	}
	for _, s := range r.Steps {
		out.Steps = append(out.Steps, stepDTO(s))
	}
	for _, s := range r.Sources {
		out.Sources = append(out.Sources, apitypes.ResearchRunSourceDTO{N: s.N, URL: s.URL, Title: s.Title, Site: s.Site,
			From: s.From, Status: s.Status, Excerpt: s.Excerpt, FetchedAt: s.FetchedAt})
	}
	for _, s := range r.Suggestions {
		assets, payload := s.AssetIDs, s.Payload
		if assets == nil {
			assets = []string{}
		}
		if payload == nil {
			payload = map[string]any{}
		}
		out.Suggestions = append(out.Suggestions, apitypes.ResearchSuggestionDTO{ID: s.ID, Kind: s.Kind, Title: s.Title,
			Detail: s.Detail, AssetIDs: assets, Payload: payload, State: s.State})
	}
	if r.Report.Headline != "" {
		report := apitypes.ResearchReportDTO{Headline: r.Report.Headline, Points: []apitypes.ResearchPointDTO{},
			Related: []apitypes.ResearchMatchDTO{}, Gaps: notNil(r.Report.Gaps), Next: notNil(r.Report.Next),
			Markdown: r.Report.Markdown, By: r.Report.By}
		for _, p := range r.Report.Points {
			sources := p.Sources
			if sources == nil {
				sources = []int{}
			}
			report.Points = append(report.Points, apitypes.ResearchPointDTO{Text: p.Text, Sources: sources, Inferred: p.Inferred})
		}
		for _, m := range r.Report.Related {
			report.Related = append(report.Related, apitypes.ResearchMatchDTO{AssetID: m.AssetID, Title: m.Title, Why: m.Why})
		}
		out.Report = &report
	}
	if !r.StartedAt.IsZero() {
		t := r.StartedAt
		out.StartedAt = &t
	}
	if !r.FinishedAt.IsZero() {
		t := r.FinishedAt
		out.FinishedAt = &t
	}
	if r.Usage.Reported {
		out.Usage = &apitypes.AgentUsageDTO{InputTokens: r.Usage.InputTokens, OutputTokens: r.Usage.OutputTokens,
			CachedTokens: r.Usage.CachedTokens, CostUSD: r.Usage.CostUSD}
	}
	return out
}

func notNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return slices.Clone(s)
}

func linkDTOs(links []domain.ResearchLink) []apitypes.ResearchLinkDTO {
	out := []apitypes.ResearchLinkDTO{}
	for _, l := range links {
		out = append(out, apitypes.ResearchLinkDTO{URL: l.URL, Title: l.Title, Host: l.Host, Icon: l.Icon, AssetID: l.AssetID,
			Status: l.Status, Notice: l.Notice})
	}
	return out
}

func stepDTO(s domain.ResearchStep) apitypes.ResearchStepDTO {
	return apitypes.ResearchStepDTO{ID: s.ID, Kind: s.Kind, Label: s.Label, URL: s.URL, Status: s.Status, Note: s.Note,
		StartedAt: s.StartedAt, FinishedAt: s.FinishedAt}
}

func countsOf(r domain.ResearchRun) apitypes.ResearchCountsDTO {
	var c apitypes.ResearchCountsDTO
	for _, s := range r.Sources {
		if s.Status == "ok" {
			c.Read++
		} else {
			c.Failed++
		}
	}
	for _, s := range r.Steps {
		if s.Kind == "search" {
			c.Searches++
		}
	}
	return c
}

func eventOf(r domain.ResearchRun) apitypes.ResearchRunEvent {
	return apitypes.ResearchRunEvent{RunID: r.ID, SessionID: r.SessionID, Status: string(r.Status), Phase: string(r.Phase),
		Note: r.Note, Title: r.Title, Counts: countsOf(r), UpdatedAt: r.UpdatedAt}
}
