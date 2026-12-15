package main

import "testing"

func TestReorderFlagArgsMovesFlagsBeforePositionalID(t *testing.T) {
	got := reorderFlagArgs([]string{"prt_123", "--out", "/tmp/dir", "--json"})
	want := []string{"--out", "/tmp/dir", "--json", "prt_123"}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("arg %d = %q, want %q (all=%v)", i, got[i], want[i], got)
		}
	}
}
