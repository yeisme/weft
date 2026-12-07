package httpapi

import (
	"context"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/export"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) compileProject(ctx context.Context, p domain.DramaProject, req apitypes.CompileExportRequest) (out apitypes.CompileExportResponse, err error) {
	start := time.Now()
	defer func() {
		name, status := out.Target, "ok"
		if err != nil {
			name, status = "invalid", "error"
		}
		s.recordRepoTelemetry(ctx, "export_compile", name, status, time.Since(start), p.RepoID)
	}()
	items := p.Items
	if len(req.ItemIDs) > 0 {
		want := map[string]bool{}
		for _, id := range req.ItemIDs {
			want[id] = true
		}
		items = nil
		for _, it := range p.Items {
			if want[it.ID] {
				items = append(items, it)
				delete(want, it.ID)
			}
		}
		if len(want) > 0 {
			return out, bad("unknown item selection")
		}
	}
	result, e := export.CompileDramaExport(p, items, req.Target)
	if e != nil {
		return out, e
	}
	return apitypes.CompileExportResponse{ProjectID: p.ID, Target: result.Target, Format: result.Format, Filename: result.Filename, Content: result.Content, ItemCount: result.ItemCount, Warnings: result.Warnings}, nil
}
