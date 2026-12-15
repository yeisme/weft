package main

import (
	"context"
	"fmt"
	"io"
)

// runShare is the Phase 0 command seam. Lane B supplies command parsing and
// delegates persistence and export work to internal/share.
func runShare(_ context.Context, args []string, _ io.Writer, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintln(stderr, "share: expected export, ls, show, codes, link, or open")
		return 2
	}
	fmt.Fprintf(stderr, "share %q is not implemented\n", args[0])
	return 2
}
