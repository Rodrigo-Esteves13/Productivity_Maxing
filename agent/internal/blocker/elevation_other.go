//go:build !windows

package blocker

import "os"

// IsElevated on non-Windows systems checks whether we are running as
// root. Only relevant for development/testing outside Windows.
func IsElevated() bool {
	return os.Geteuid() == 0
}
