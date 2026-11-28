//go:build windows

package blocker

import (
	"os"
	"path/filepath"
)

// HostsFilePath returns the hosts file path on Windows:
// C:\Windows\System32\drivers\etc\hosts. Built from
// %SystemRoot% instead of a hardcoded "C:\Windows", so it also works
// on the (rare) systems where Windows is installed on another drive.
func HostsFilePath() string {
	root := os.Getenv("SystemRoot")
	if root == "" {
		root = `C:\Windows`
	}
	return filepath.Join(root, "System32", "drivers", "etc", "hosts")
}
