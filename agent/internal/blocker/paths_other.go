//go:build !windows

package blocker

// HostsFilePath returns the hosts file path on Unix-like systems.
// This exists only so the project compiles and runs on Linux/macOS during
// development/testing. The final distribution is always for Windows.
func HostsFilePath() string {
	return "/etc/hosts"
}
