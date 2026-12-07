package httpapi

import (
	"context"
	"net/http"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/pkg/apitypes"
)

func percent(n, d int) int {
	if d == 0 {
		return 0
	}
	return (100*n + d/2) / d
}

func (s *Server) analyticsOverview(w http.ResponseWriter, r *http.Request) {
	out, e := s.overview(r.Context(), r.URL.Query().Get("repo_id"))
	if e != nil {
		WriteError(w, e)
		return
	}
	WriteJSON(w, 200, out)
}
func (s *Server) overview(ctx context.Context, repoID string) (apitypes.OverviewAnalyticsResponse, error) {
	out := apitypes.OverviewAnalyticsResponse{RepoID: repoID}
	if e := domain.ValidatePublicData(repoID); e != nil {
		return out, e
	}
	if s.svc == nil || s.svc.Vault() == nil {
		return out, domain.NewError(domain.ErrDaemonRequired, "vault unavailable")
	}
	v := s.svc.Vault()
	projects, e := v.ListDramaProjects(ctx)
	if e != nil {
		return out, e
	}
	stages := map[string]apitypes.DramaStageCountDTO{}
	total, ready := 0, 0
	for _, p := range projects {
		if repoID != "" && p.RepoID != repoID {
			continue
		}
		dto := dramaDTO(p)
		out.Summary.DramaProjectCount++
		if out.ActiveProject == nil || p.UpdatedAt.After(out.ActiveProject.UpdatedAt) {
			out.ActiveProject = &dto
		}
		for k, n := range dto.StageCounts {
			v := stages[k]
			v.Total += n.Total
			v.Ready += n.Ready
			v.Approved += n.Approved
			stages[k] = v
			total += n.Total
			ready += n.Ready
		}
	}
	for _, stage := range domain.DramaStages {
		out.DramaStages = append(out.DramaStages, apitypes.OverviewStageDTO{Stage: stage, DramaStageCountDTO: stages[stage]})
	}
	out.Summary.DramaCompletionPct = percent(ready, total)
	repos, e := s.svc.ListRepos(ctx)
	if e != nil {
		return out, e
	}
	var solutions []domain.Solution
	categories := map[string]int{}
	for _, repo := range repos {
		if repoID != "" && repo.ID != repoID {
			continue
		}
		page, e := s.svc.ListSolutions(ctx, repo.ID, kernel.ListSolutionsQuery{})
		if e != nil {
			return out, e
		}
		solutions = append(solutions, page.Items...)
		out.Summary.LocalTemplateCount += page.Total
		facets, e := s.svc.RepoFacets(ctx, repo.ID)
		if e != nil {
			return out, e
		}
		for _, b := range facets.Categories {
			categories[SanitizeString(b.Value)] += b.Count
		}
	}
	out.TemplateSources.Local = out.Summary.LocalTemplateCount
	out.TemplateCategories = facetBuckets(categories)
	sources, e := s.remoteSources(ctx, v)
	if e != nil {
		return out, e
	}
	out.Summary.RemoteSourceCount = len(sources)
	for _, src := range sources {
		out.Summary.RemotePackCount += src.ItemCount
		if !src.Builtin {
			out.TemplateSources.RemoteSubscribed += src.ItemCount
		}
	}
	out.TemplateSources.RemoteAvailable = out.Summary.RemotePackCount
	facets, e := vaultFacets(ctx, v)
	if e != nil {
		return out, e
	}
	out.VaultSpectrum = facets.TopColors
	out.VaultAspects = facets.ByAspect
	out.VaultQA = facets.ByQA
	out.Summary.VaultAssetCount = facets.Total
	out.Summary.VaultApprovedPct = percent(facets.ByQA.Approved, facets.Total)
	start := time.Now().UTC().AddDate(0, 0, -13)
	count, days, e := v.EvidenceActivity(ctx, repoID, start.Format(time.DateOnly))
	if e != nil {
		return out, e
	}
	out.Summary.EvidenceCount = count
	byDate := map[string]domain.EvidenceDay{}
	for _, d := range days {
		byDate[d.Date] = d
	}
	for i := 0; i < 14; i++ {
		date := start.AddDate(0, 0, i).Format(time.DateOnly)
		d := byDate[date]
		out.EvidenceTrend = append(out.EvidenceTrend, apitypes.EvidenceDayDTO{Date: date, Total: d.Total, Approved: d.Approved})
	}
	if e := s.insights(ctx, &out, solutions); e != nil {
		return out, e
	}
	return out, domain.ValidatePublicData(out)
}
