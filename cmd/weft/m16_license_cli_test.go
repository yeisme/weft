package main

import (
	"bytes"
	"context"
	"strings"
	"testing"
)

func TestLicenseCLIHelpAndStatus(t *testing.T) {
	t.Setenv("WEFT_DATA", t.TempDir())
	var out, errOut bytes.Buffer
	if code := runLicense(context.Background(), []string{"status", "--json"}, &out, &errOut); code != 0 {
		t.Fatalf("status code=%d err=%s", code, errOut.String())
	}
	if !strings.Contains(out.String(), "tier") {
		t.Fatalf("status output=%s", out.String())
	}
}
