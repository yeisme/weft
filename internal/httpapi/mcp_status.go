package httpapi

import (
	"net/http"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) handleMCPStatus(w http.ResponseWriter, r *http.Request) {
	vault, ok := s.ensureVault(w)
	if !ok {
		return
	}
	ctx := r.Context()
	assets, err := vault.ListAssets(ctx, kernel.ListAssetsQuery{Limit: 1, IncludeRestricted: true, IncludeUserPrivate: true})
	if err != nil {
		WriteError(w, err)
		return
	}
	kits, err := vault.ListCollections(ctx, domain.CollectionSubjectKit)
	if err != nil {
		WriteError(w, err)
		return
	}
	repos, err := s.svc.ListRepos(ctx)
	if err != nil {
		WriteError(w, err)
		return
	}
	schemas := mcpserver.ListToolSchemas(false)
	tools := make([]apitypes.MCPToolSummaryDTO, len(schemas))
	for i, spec := range schemas {
		tools[i] = apitypes.MCPToolSummaryDTO{Name: spec.Name, Description: spec.Description}
	}
	WriteJSON(w, http.StatusOK, apitypes.MCPStatusResponse{
		Ready: true, Transport: "stdio", Command: "weft", Args: []string{"mcp"},
		Tools: tools, ToolCount: len(tools),
		VaultAssetCount: assets.Total, KitCount: len(kits), RepoCount: len(repos),
	})
}
