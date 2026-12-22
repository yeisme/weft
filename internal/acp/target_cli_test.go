package acp

import (
	"slices"
	"testing"
)

func TestHeadlessModelArgs(t *testing.T) {
	for _, tc := range []struct {
		command    string
		args, want []string
	}{
		{"codex", nil, []string{"--model", "selected", "exec", "--json", "prompt"}},
		{"claude", []string{"-p", "--model=old", "{{prompt}}"}, []string{"--model", "selected", "-p", "prompt"}},
		{"/bin/codex", []string{"exec", "-m", "old", "--json"}, []string{"--model", "selected", "exec", "--json", "prompt"}},
	} {
		args, err := headlessModelArgs(tc.command, tc.args, "selected")
		if err != nil {
			t.Fatal(err)
		}
		got, _ := buildHeadlessArgs(tc.command, args, "prompt")
		if !slices.Equal(got, tc.want) {
			t.Fatal(got, tc.want)
		}
	}
	if _, err := headlessModelArgs("unknown", nil, "selected"); err == nil {
		t.Fatal("unsupported cli accepted")
	}
}
