//go:build !windows

package winconsole

// AllocDebugConsole does nothing outside Windows: on Linux/macOS the
// process always runs attached to the console that launched it, there is no
// "windowsgui vs console" distinction to replicate.
func AllocDebugConsole() {}
