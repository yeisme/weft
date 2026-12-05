//go:build unix

package daemon

import (
	"errors"
	"fmt"
	"os"
	"syscall"
)

func lockFileNonBlocking(f *os.File) error {
	err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB)
	if err == nil {
		return nil
	}
	if errors.Is(err, syscall.EWOULDBLOCK) || errors.Is(err, syscall.EAGAIN) {
		return ErrLockHeld
	}
	return fmt.Errorf("flock acquire: %w", err)
}

func unlockFile(f *os.File) error {
	if err := syscall.Flock(int(f.Fd()), syscall.LOCK_UN); err != nil {
		return fmt.Errorf("flock release: %w", err)
	}
	return nil
}
