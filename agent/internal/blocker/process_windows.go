//go:build windows

package blocker

import (
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
)

// protectedProcesses are never terminated, whatever the content of
// blockedProcesses in GET /agent/config. This is a safety net
// against a malicious or corrupted API response (or one from a
// man-in-the-middle on an unencrypted http:// baseUrl), not against the
// user themselves. Killing any of these Windows processes
// causes, at the very least, loss of the graphical session (explorer.exe/dwm.exe) and,
// in the worst case, a system crash (lsass.exe/csrss.exe/wininit.exe/
// winlogon.exe/services.exe/smss.exe), far beyond what "blocking a
// distracting app" ever needs to do.
var protectedProcesses = map[string]bool{
	"system":       true,
	"smss.exe":     true,
	"csrss.exe":    true,
	"wininit.exe":  true,
	"winlogon.exe": true,
	"services.exe": true,
	"lsass.exe":    true,
	"svchost.exe":  true,
	"explorer.exe": true,
	"dwm.exe":      true,
	"userinit.exe": true,
	"taskmgr.exe":  true,
}

// selfProcessName returns the name of the agent's own executable (e.g.
// "pmaxing-agent.exe"), read at runtime instead of hardcoded. This way
// it keeps protecting itself even if the .exe is distributed
// under another file name. If os.Executable() fails (very rare),
// it returns "" and the corresponding filter in Enforce simply finds
// no match, without breaking the rest of the blocking.
func selfProcessName() string {
	exe, err := os.Executable()
	if err != nil {
		return ""
	}
	return strings.ToLower(filepath.Base(exe))
}

// isWildcard says whether `target` uses the taskkill wildcard syntax
// (`*`/`?` in /IM). We never want to act on a wildcard coming from the remote
// API: "*" would kill literally every process on the system, and
// even a narrower pattern like "chrome*" has a blast radius that
// nobody explicitly validated on the /agent page (which only lists exact
// names, see blockedProcesses in the README). Only exact executable
// names are a valid target.
func isWildcard(target string) bool {
	return strings.ContainsAny(target, "*?")
}

// normalizeProcessName cleans a name coming from the remote config. tasklist
// always shows the name with its extension ("steam.exe"), so "steam" typed
// on the /agent page never matched (E-15): without an extension, append ".exe".
func normalizeProcessName(name string) string {
	name = strings.TrimSpace(name)
	if name == "" || isWildcard(name) || filepath.Ext(name) != "" {
		return name
	}
	return name + ".exe"
}

// ProcessBlocker repeatedly kills the processes whose executable name
// is in the configured list. We use the native Windows binaries
// (tasklist/taskkill) via os/exec instead of a dependency such as
// golang.org/x/sys/windows. This keeps zero external modules in go.mod,
// at the cost of one extra process per check. Since polling happens every
// few dozen seconds (not milliseconds), this cost is irrelevant.
type ProcessBlocker struct{}

// NewProcessBlocker creates a ProcessBlocker for Windows.
func NewProcessBlocker() *ProcessBlocker {
	return &ProcessBlocker{}
}

// hideWindow prevents a black console window from appearing every time the
// agent runs tasklist/taskkill in the background.
var hideWindow = &syscall.SysProcAttr{HideWindow: true}

// Enforce walks the list of configured processes and force-kills (/F)
// any running instance. Returns the names that were
// actually terminated in this cycle (for logging).
func (p *ProcessBlocker) Enforce(processNames []string) ([]string, error) {
	running, err := p.runningProcessNames()
	if err != nil {
		return nil, err
	}

	self := selfProcessName()

	var killed []string
	for _, target := range processNames {
		target = normalizeProcessName(target)
		if target == "" {
			continue
		}
		if isWildcard(target) {
			log.Printf("blocker: refusing to act on wildcard process pattern from remote config: %q", target)
			continue
		}
		lower := strings.ToLower(target)
		if protectedProcesses[lower] {
			log.Printf("blocker: refusing to terminate protected system process: %q", target)
			continue
		}
		if self != "" && lower == self {
			log.Printf("blocker: refusing to terminate the agent's own process: %q", target)
			continue
		}
		if !containsFold(running, target) {
			continue
		}
		cmd := exec.Command("taskkill", "/IM", target, "/F", "/T")
		cmd.SysProcAttr = hideWindow
		// taskkill returns exit code != 0 if the process already died
		// between tasklist and now (benign race) or if there is no
		// permission (elevated process). In both cases it was not "terminated"
		// by us: it stays in the log and out of the list (E-15).
		if err := cmd.Run(); err != nil {
			log.Printf("blocker: taskkill failed for %q: %v", target, err)
			continue
		}
		killed = append(killed, target)
	}
	return killed, nil
}

// runningProcessNames runs "tasklist" and returns the list of names of
// processes currently running.
func (p *ProcessBlocker) runningProcessNames() ([]string, error) {
	cmd := exec.Command("tasklist", "/FO", "CSV", "/NH")
	cmd.SysProcAttr = hideWindow
	out, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("error running tasklist: %w", err)
	}

	var names []string
	for _, line := range strings.Split(string(out), "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		// Formato CSV: "nome.exe","PID","Session Name","Session#","Mem Usage"
		fields := strings.Split(line, "\",\"")
		if len(fields) == 0 {
			continue
		}
		name := strings.Trim(fields[0], "\"")
		if name != "" {
			names = append(names, name)
		}
	}
	return names, nil
}

func containsFold(haystack []string, needle string) bool {
	for _, h := range haystack {
		if strings.EqualFold(h, needle) {
			return true
		}
	}
	return false
}
