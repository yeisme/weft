package acp

import "context"

// inLocale picks the words for the language of a conversation.
func inLocale(locale, zh, en string) string {
	if isChineseLocale(locale) {
		return zh
	}
	return en
}

func interruptedNote(locale string) string {
	return inLocale(locale, "Weft 在 Agent 工作时被关闭了。重新发送这条消息即可继续。", "Weft was closed while the Agent was working. Send the message again to continue.")
}

// Recover ends the turns that a daemon which stopped left open, and says so in their conversations. The
// daemon calls it once, before the first request. Messages that waited stay, and wait to be resumed.
func (m *Manager) Recover(ctx context.Context) error {
	if m.store == nil || m.store.ReadOnly() {
		return nil
	}
	return m.store.InterruptRunningTurns(ctx, interruptedNote)
}
