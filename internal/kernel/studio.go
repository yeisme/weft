package kernel

import (
	"context"

	"github.com/yeisme/weft/internal/domain"
)

type StudioStore interface {
	EvidenceActivity(ctx context.Context, repoID, since string) (int, []domain.EvidenceDay, error)
	ListDramaProjects(ctx context.Context) ([]domain.DramaProject, error)
	GetDramaProject(ctx context.Context, id string) (domain.DramaProject, error)
	CreateDramaProject(ctx context.Context, p domain.DramaProject) (domain.DramaProject, error)
	UpdateDramaProject(ctx context.Context, id string, expectedRev int64, patch domain.DramaProjectPatch) (domain.DramaProject, error)
	DeleteDramaProject(ctx context.Context, id string, expectedRev int64) error
	CreateDramaStageItem(ctx context.Context, projectID string, item domain.DramaStageItem) (domain.DramaStageItem, error)
	UpdateDramaStageItem(ctx context.Context, projectID, id string, patch domain.DramaStageItemPatch) (domain.DramaStageItem, error)
	DeleteDramaStageItem(ctx context.Context, projectID, id string) error
	ListRemoteSources(ctx context.Context) ([]domain.RemoteSource, error)
	GetRemoteSource(ctx context.Context, id string) (domain.RemoteSource, error)
	CreateRemoteSource(ctx context.Context, source domain.RemoteSource) (domain.RemoteSource, error)
	UpdateRemoteSource(ctx context.Context, source domain.RemoteSource) (domain.RemoteSource, error)
	DeleteRemoteSource(ctx context.Context, id string) error
}
