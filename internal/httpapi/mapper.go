package httpapi

import (
	"fmt"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/pkg/apitypes"
)

func toRepoDTO(r domain.RepoSummary) apitypes.RepoDTO {
	return apitypes.RepoDTO{
		ID:              r.ID,
		DisplayLabel:    SanitizeString(r.DisplayLabel),
		Description:     SanitizeString(r.Description),
		DefaultLocale:   r.DefaultLocale,
		TaxonomyVersion: r.TaxonomyVersion,
		RemoteHost:      r.RemoteHost,
		GitBranch:       r.GitBranch,
		CreatedAt:       r.CreatedAt,
		UpdatedAt:       r.UpdatedAt,
	}
}

func toRepoStatusDTO(st domain.RepoStatus) apitypes.RepoStatusDTO {
	var changed []string
	if len(st.ChangedFiles) > 0 {
		changed = make([]string, len(st.ChangedFiles))
		for i, f := range st.ChangedFiles {
			changed[i] = SanitizeString(f)
		}
	}
	return apitypes.RepoStatusDTO{
		RepoID:         st.RepoID,
		DisplayLabel:   SanitizeString(st.DisplayLabel),
		CatalogExists:  st.CatalogExists,
		CatalogDigest:  st.CatalogDigest,
		SolutionCount:  st.SolutionCount,
		GitBranch:      st.GitBranch,
		GitHead:        st.GitHead,
		GitDirty:       st.GitDirty,
		ChangedFiles:   changed,
		ValidationOK:   st.ValidationOK,
		ValidationNote: SanitizeString(st.ValidationNote),
		CheckedAt:      st.CheckedAt,
	}
}

func toFacetBucketsDTO(in []domain.FacetBucket) []apitypes.FacetBucketDTO {
	out := make([]apitypes.FacetBucketDTO, len(in))
	for i, b := range in {
		out[i] = apitypes.FacetBucketDTO{
			Value: b.Value,
			Count: b.Count,
		}
	}
	return out
}

func toRepoFacetsDTO(f domain.RepoFacets) apitypes.RepoFacetsDTO {
	return apitypes.RepoFacetsDTO{
		Categories:   toFacetBucketsDTO(f.Categories),
		Maturities:   toFacetBucketsDTO(f.Maturities),
		Tags:         toFacetBucketsDTO(f.Tags),
		Capabilities: toFacetBucketsDTO(f.Capabilities),
		Rights:       toFacetBucketsDTO(f.Rights),
		Locales:      toFacetBucketsDTO(f.Locales),
	}
}

func toRevisionDTO(rev domain.Revision) apitypes.RevisionDTO {
	return apitypes.RevisionDTO{
		Value:  rev.Value,
		Merkle: rev.Merkle,
		ETag:   formatSolutionETag(rev),
	}
}

func toLocalesDTO(in map[string]domain.LocaleText) map[string]apitypes.LocaleTextDTO {
	out := make(map[string]apitypes.LocaleTextDTO, len(in))
	for k, v := range in {
		out[k] = apitypes.LocaleTextDTO{
			Title:   v.Title,
			Summary: v.Summary,
			Usage:   v.Usage,
			Aliases: v.Aliases,
		}
	}
	return out
}

func toSolutionSummaryDTO(sol domain.Solution) apitypes.SolutionSummaryDTO {
	return apitypes.SolutionSummaryDTO{
		Key: apitypes.SolutionKeyDTO{
			Repo:    sol.Key.Repo,
			Package: sol.Key.Package,
			ID:      sol.Key.ID,
		},
		Version:      sol.Version,
		Digest:       sol.Digest,
		Category:     sol.Category,
		Maturity:     sol.Maturity,
		Rights:       sol.Rights,
		Tags:         sol.Tags,
		Capabilities: sol.Capabilities,
		Locales:      toLocalesDTO(sol.Locales),
		RoleCount:    len(sol.Roles),
		Revision:     toRevisionDTO(sol.Revision),
	}
}

func toSolutionDetailDTO(sol domain.Solution) apitypes.SolutionDetailDTO {
	roles := make([]apitypes.RoleDTO, len(sol.Roles))
	for i, r := range sol.Roles {
		roles[i] = toRoleDTO(r)
	}
	return apitypes.SolutionDetailDTO{
		Key: apitypes.SolutionKeyDTO{
			Repo:    sol.Key.Repo,
			Package: sol.Key.Package,
			ID:      sol.Key.ID,
		},
		Version:      sol.Version,
		Digest:       sol.Digest,
		Category:     sol.Category,
		Maturity:     sol.Maturity,
		Rights:       sol.Rights,
		Tags:         sol.Tags,
		Capabilities: sol.Capabilities,
		Locales:      toLocalesDTO(sol.Locales),
		Roles:        roles,
		Extensions:   sol.Extensions,
		Revision:     toRevisionDTO(sol.Revision),
	}
}

func toRoleDTO(r domain.Role) apitypes.RoleDTO {
	variants := make([]apitypes.TemplateVariantDTO, len(r.Templates))
	for i, tv := range r.Templates {
		variants[i] = apitypes.TemplateVariantDTO{
			Locale:         tv.Locale,
			RelPath:        tv.RelPath,
			Title:          tv.Title,
			Summary:        tv.Summary,
			Media:          tv.Media,
			Consumers:      tv.Consumers,
			TemplateDigest: tv.TemplateDigest,
		}
	}

	var contractDTO *apitypes.ContractViewDTO
	if r.Contract != nil {
		inputs := make([]apitypes.InputSpecDTO, len(r.Contract.Inputs))
		for i, inp := range r.Contract.Inputs {
			inputs[i] = apitypes.InputSpecDTO{
				Name:         inp.Name,
				Type:         string(inp.Type),
				Required:     inp.Required,
				Default:      inp.Default,
				Examples:     inp.Examples,
				Enum:         inp.Enum,
				Regex:        inp.Regex,
				Min:          inp.Min,
				Max:          inp.Max,
				MinLength:    inp.MinLength,
				MaxLength:    inp.MaxLength,
				Labels:       inp.Labels,
				Descriptions: inp.Descriptions,
				Sensitive:    inp.Sensitive,
				Sensitivity:  inp.Sensitivity,
			}
		}
		contractDTO = &apitypes.ContractViewDTO{
			Role:           r.Contract.Role,
			Locale:         r.Contract.Locale,
			RelPath:        r.Contract.RelPath,
			Inputs:         inputs,
			TemplateDigest: r.Contract.TemplateDigest,
			Digest:         r.Contract.Digest,
			DigestFresh:    r.Contract.DigestFresh,
			License:        r.Contract.License,
			Permissions:    r.Contract.Permissions,
		}
	}

	cases := make([]apitypes.FixtureCaseDTO, len(r.Fixtures.Cases))
	for i, c := range r.Fixtures.Cases {
		cases[i] = apitypes.FixtureCaseDTO{
			Name:          c.Name,
			RelPath:       c.RelPath,
			Role:          c.Role,
			Locale:        c.Locale,
			Variables:     c.Variables,
			ExpectedError: c.ExpectedError,
		}
	}

	var tutorials []apitypes.TutorialRefDTO
	if len(r.Tutorials) > 0 {
		tutorials = make([]apitypes.TutorialRefDTO, len(r.Tutorials))
		for i, t := range r.Tutorials {
			tutorials[i] = apitypes.TutorialRefDTO{
				ID:             t.ID,
				RelPath:        t.RelPath,
				Locale:         t.Locale,
				TemplateDigest: t.TemplateDigest,
				ContractDigest: t.ContractDigest,
				Stale:          t.Stale,
			}
		}
	}

	return apitypes.RoleDTO{
		Name:      r.Name,
		Templates: variants,
		Contract:  contractDTO,
		Consistency: apitypes.ConsistencyDTO{
			Declared:     r.Consistency.Declared,
			Used:         r.Consistency.Used,
			Undeclared:   r.Consistency.Undeclared,
			Unused:       r.Consistency.Unused,
			TypeWarnings: r.Consistency.TypeWarnings,
		},
		Fixtures: apitypes.FixtureSummaryDTO{
			Total: r.Fixtures.Total,
			Cases: cases,
		},
		Tutorials: tutorials,
		Mirror: apitypes.LocaleMirrorDTO{
			Canonical: r.Mirror.Canonical,
			MirrorRel: r.Mirror.MirrorRel,
			State:     string(r.Mirror.State),
			Basis:     r.Mirror.Basis,
		},
	}
}

func toFileContentDTO(fc domain.FileContent) apitypes.FileContentDTO {
	return apitypes.FileContentDTO{
		RelPath:  fc.RelPath,
		Content:  fc.Content,
		SHA256:   fc.SHA256,
		ETag:     formatFileETag(fc),
		ReadOnly: fc.ReadOnly,
	}
}

func toJobDTO(j domain.Job) apitypes.JobDTO {
	return apitypes.JobDTO{
		ID:         j.ID,
		Kind:       string(j.Kind),
		RepoID:     j.RepoID,
		State:      string(j.State),
		Progress:   j.Progress,
		ErrorCode:  string(j.ErrorCode),
		Message:    SanitizeString(j.Message),
		Result:     SanitizeMap(j.Result),
		CreatedAt:  j.CreatedAt,
		FinishedAt: j.FinishedAt,
	}
}

func toJobDTOPtr(j *domain.Job) *apitypes.JobDTO {
	if j == nil {
		return nil
	}
	dto := toJobDTO(*j)
	return &dto
}

func toPreviewResponse(res kernel.PreviewResult) apitypes.PreviewResponse {
	var issues []apitypes.PreviewIssueDTO
	if len(res.Issues) > 0 {
		issues = make([]apitypes.PreviewIssueDTO, len(res.Issues))
		for i, iss := range res.Issues {
			issues[i] = apitypes.PreviewIssueDTO{
				Code:    iss.Code,
				Field:   iss.Field,
				Message: SanitizeString(iss.Message),
			}
		}
	}
	return apitypes.PreviewResponse{
		Rendered:     res.Rendered,
		Placeholders: res.Placeholders,
		Missing:      res.Missing,
		Issues:       issues,
		Ready:        res.Ready,
	}
}

func formatSolutionETag(rev domain.Revision) string {
	if etag := strings.TrimSpace(rev.ETag); etag != "" {
		return ensureQuotedETag(etag)
	}
	if val := strings.TrimSpace(rev.Value); val != "" {
		return ensureQuotedETag(val)
	}
	if merkle := strings.TrimSpace(rev.Merkle); merkle != "" {
		return fmt.Sprintf(`"rev:%s"`, merkle)
	}
	return ""
}

func formatFileETag(fc domain.FileContent) string {
	if etag := strings.TrimSpace(fc.ETag); etag != "" {
		return ensureQuotedETag(etag)
	}
	if sum := strings.TrimSpace(fc.SHA256); sum != "" {
		return fmt.Sprintf(`"sha256:%s"`, sum)
	}
	return ""
}

func ensureQuotedETag(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if strings.HasPrefix(s, `W/"`) && strings.HasSuffix(s, `"`) {
		return s
	}
	if strings.HasPrefix(s, `"`) && strings.HasSuffix(s, `"`) {
		return s
	}
	return `"` + s + `"`
}
