//go:build windows

package daemon

import (
	"errors"
	"fmt"
	"os"
	"syscall"
	"unsafe"
)

var (
	modKernel32      = syscall.NewLazyDLL("kernel32.dll")
	procLockFileEx   = modKernel32.NewProc("LockFileEx")
	procUnlockFileEx = modKernel32.NewProc("UnlockFileEx")
)

const (
	lockfileFailImmediately = 0x00000001
	lockfileExclusiveLock   = 0x00000002
	errLockViolation        = syscall.Errno(33)
)

func lockFileNonBlocking(f *os.File) error {
	var ov syscall.Overlapped
	r1, _, e1 := procLockFileEx.Call(
		f.Fd(),
		uintptr(lockfileExclusiveLock|lockfileFailImmediately),
		0,
		1,
		0,
		uintptr(unsafe.Pointer(&ov)),
	)
	if r1 != 0 {
		return nil
	}
	if errors.Is(e1, errLockViolation) || errors.Is(e1, syscall.ERROR_IO_PENDING) {
		return ErrLockHeld
	}
	return fmt.Errorf("LockFileEx: %w", e1)
}

func unlockFile(f *os.File) error {
	var ov syscall.Overlapped
	r1, _, e1 := procUnlockFileEx.Call(
		f.Fd(),
		0,
		1,
		0,
		uintptr(unsafe.Pointer(&ov)),
	)
	if r1 == 0 {
		return fmt.Errorf("UnlockFileEx: %w", e1)
	}
	return nil
}
