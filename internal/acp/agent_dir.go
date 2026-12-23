package acp

import (
	"os"
	"path/filepath"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

// agentDir returns where an ACP or headless agent runs. A configured workdir is validated as ever.
// Without one the agent gets a folder of its own under the data directory, made on demand, so it
// never runs beside the vault database, the login token and the provider keys; own reports that.
func (m *Manager) agentDir(ag domain.ACPAgent) (dir string, own bool, err error) {
	if strings.TrimSpace(ag.Workdir) != "" {
		dir, err = ValidateWorkdir(ag.Workdir, ag.AllowedDirs, m.dataDir)
		return dir, false, err
	}
	if m.dataDir == "" || !domain.ValidSlug(ag.ID) { // the ID becomes a path element
		return "", false, domain.NewError(domain.ErrPathDenied, "workdir is not permitted: no folder can be made for this agent")
	}
	dir, err = filepath.Abs(filepath.Join(m.dataDir, "agents", ag.ID))
	if err == nil {
		err = os.MkdirAll(dir, 0o700)
	}
	if err != nil {
		return "", false, domain.WrapError(domain.ErrPathDenied, "cannot create the agent's folder", err)
	}
	return dir, true, nil
}
