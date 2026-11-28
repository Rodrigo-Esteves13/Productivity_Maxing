//go:build windows

package blocker

import "testing"

func TestIsWildcard(t *testing.T) {
	cases := map[string]bool{
		"steam.exe":    false,
		"discord.exe":  false,
		"*":            true,
		"*.exe":        true,
		"chrome*":      true,
		"notepad?.exe": true,
	}
	for target, want := range cases {
		if got := isWildcard(target); got != want {
			t.Errorf("isWildcard(%q) = %v, want %v", target, got, want)
		}
	}
}

// TestProtectedProcesses_CoversCriticalSystemProcesses covers the security
// fix: a malicious or corrupted blockedProcesses list coming from
// GET /agent/config must never be able to cause a critical system process
// to be killed. This tests the denylist directly (Enforce itself needs
// real tasklist/taskkill, out of reach for a unit test).
func TestProtectedProcesses_CoversCriticalSystemProcesses(t *testing.T) {
	mustBeProtected := []string{
		"lsass.exe", "csrss.exe", "winlogon.exe", "wininit.exe",
		"services.exe", "smss.exe", "svchost.exe", "explorer.exe",
		"dwm.exe", "userinit.exe", "system",
	}
	for _, name := range mustBeProtected {
		if !protectedProcesses[name] {
			t.Errorf("%q should be in the denylist and is not", name)
		}
	}
}

func TestNormalizeProcessName(t *testing.T) {
	cases := map[string]string{
		"steam":       "steam.exe",
		" steam.exe ": "steam.exe",
		"Discord.EXE": "Discord.EXE",
		"chrome*":     "chrome*",
		"":            "",
		"   ":         "",
	}
	for in, want := range cases {
		if got := normalizeProcessName(in); got != want {
			t.Errorf("normalizeProcessName(%q) = %q, want %q", in, got, want)
		}
	}
}
