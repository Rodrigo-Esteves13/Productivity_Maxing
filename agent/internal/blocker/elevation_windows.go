//go:build windows

package blocker

import "os/exec"

// IsElevated says whether the current process is running with administrator
// privileges. Uses the classic "net session" trick: this command only
// succeeds (exit code 0) when run as admin, and fails with "Access
// denied" otherwise. It is lighter than pulling in
// golang.org/x/sys/windows just to call OpenProcessToken.
func IsElevated() bool {
	cmd := exec.Command("net", "session")
	cmd.SysProcAttr = hideWindow
	return cmd.Run() == nil
}
