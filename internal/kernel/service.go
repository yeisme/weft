package kernel

import (
	"context"
	"strings"
	"time"

	"github.com/yeisme/weft/pkg/apitypes"
)

// CoreServiceConfig configures the lean kernel CoreService.
type CoreServiceConfig struct {
	Version  string
	Role     string
	Mode     string
	ReadOnly bool
	Vault    VaultStore
	Events   EventHub
}

// CoreService implements Service by coordinating VaultStore and EventHub.
type CoreService struct {
	version   string
	role      string
	mode      string
	readOnly  bool
	startedAt time.Time
	vault     VaultStore
	events    EventHub
}

// NewCoreService constructs a lean Creator Workbench CoreService.
func NewCoreService(cfg CoreServiceConfig) *CoreService {
	ver := strings.TrimSpace(cfg.Version)
	if ver == "" {
		ver = apitypes.ReleaseVersion
	}
	role := strings.TrimSpace(cfg.Role)
	mode := strings.TrimSpace(cfg.Mode)
	if cfg.ReadOnly {
		if role == "" {
			role = "readonly"
		}
		if mode == "" {
			mode = "ro"
		}
	} else {
		if role == "" {
			role = "leader"
		}
		if mode == "" {
			mode = "rw"
		}
	}
	return &CoreService{
		version:   ver,
		role:      role,
		mode:      mode,
		readOnly:  cfg.ReadOnly,
		startedAt: time.Now().UTC(),
		vault:     cfg.Vault,
		events:    cfg.Events,
	}
}

func (s *CoreService) Health(_ context.Context) (HealthInfo, error) {
	return HealthInfo{
		Version:    s.version,
		API:        1,
		Role:       s.role,
		Mode:       s.mode,
		ActiveJobs: 0,
		StartedAt:  s.startedAt,
	}, nil
}

func (s *CoreService) Vault() VaultStore { return s.vault }
func (s *CoreService) Events() EventHub  { return s.events }
