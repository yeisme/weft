package kernel_test

import (
	"context"
	"testing"

	"github.com/yeisme/weft/internal/kernel"
)

func TestCoreServiceHealth(t *testing.T) {
	rw := kernel.NewCoreService(kernel.CoreServiceConfig{Version: "0.8.0"})
	h, err := rw.Health(context.Background())
	if err != nil || h.Role != "leader" || h.Mode != "rw" || h.API != 1 {
		t.Fatalf("Health rw = (%+v, %v)", h, err)
	}
	ro := kernel.NewCoreService(kernel.CoreServiceConfig{Version: "0.8.0", ReadOnly: true})
	h, err = ro.Health(context.Background())
	if err != nil || h.Role != "readonly" || h.Mode != "ro" {
		t.Fatalf("Health ro = (%+v, %v)", h, err)
	}
}
