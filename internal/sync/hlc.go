// Package sync implements Weft's peer replication protocol.
package sync

import (
	"fmt"
	"github.com/yeisme/weft/internal/domain"
	"strconv"
	"strings"
	stdsync "sync"
	"time"
)

type Clock struct {
	mu     stdsync.Mutex
	device string
	value  int64
	now    func() time.Time
}

func NewClock(device string) *Clock { return &Clock{device: device, now: time.Now} }
func parseClock(raw string) (int64, error) {
	parts := strings.SplitN(raw, "-", 3)
	if len(parts) != 3 || len(parts[0]) != 16 || len(parts[1]) != 4 || !domain.ValidSlug(parts[2]) {
		return 0, invalid("invalid hybrid logical clock")
	}
	ms, e := strconv.ParseUint(parts[0], 16, 47)
	logical, f := strconv.ParseUint(parts[1], 16, 16)
	if e != nil || f != nil || ms >= 1<<47-1 {
		return 0, invalid("invalid hybrid logical clock")
	}
	return int64(ms<<16 | logical), nil
}
func formatClock(n int64, id string) string { return fmt.Sprintf("%016x-%04x-%s", n>>16, n&65535, id) }
func (c *Clock) Tick() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.value = max(c.value+1, c.now().UnixMilli()<<16)
	return formatClock(c.value, c.device)
}
func (c *Clock) Receive(remote string) (string, error) {
	n, err := parseClock(remote)
	if err != nil {
		return "", err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	c.value = max(c.value+1, n+1, c.now().UnixMilli()<<16)
	return formatClock(c.value, c.device), nil
}
func invalid(s string) error { return domain.NewError(domain.ErrInvalidArgument, s) }
