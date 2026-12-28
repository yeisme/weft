package acp

// ActiveTurns is the number of turns that run now. The daemon does not stop for being idle while there are any.
func (m *Manager) ActiveTurns() int {
	if m == nil {
		return 0
	}
	m.cancelMu.Lock()
	defer m.cancelMu.Unlock()
	return len(m.cancels)
}
