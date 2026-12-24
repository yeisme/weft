package httpapi

import "net/http"

// registerAgentActivityRoutes serves the routes listed in pkg/apitypes/agent_activity.go.
//
// TODO(lane runs)
func (s *Server) registerAgentActivityRoutes(_ *http.ServeMux) {}

// activeWork counts what would be lost if the daemon stopped now.
func (s *Server) activeWork() int { return s.acpMgr.ActiveTurns() + s.linkRunner.Active() }
