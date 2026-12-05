//go:build windows

package daemon

import (
	"os/exec"
	"syscall"
)

const (
	winDetachedProcess        = 0x00000008
	winCreateNewProcessGroup  = 0x00000200
)

func configureDetachedProc(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{
		CreationFlags: winDetachedProcess | winCreateNewProcessGroup,
	}
}
