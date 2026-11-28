// Package blocker handles the actual application and removal of the block:
// domains via the hosts file (hosts.go) and processes via taskkill (process.go).
package blocker

import (
	"bufio"
	"fmt"
	"log"
	"os"
	"regexp"
	"strings"
)

// validHostPattern restricts each domain to the normal hostname charset
// (RFC 1123: letters, digits, hyphen and dot). This exists for a concrete
// security reason, not just style: buildManagedBlock writes
// each domain directly into a line of the hosts file, and writeAtomic
// writes each line followed by "\n". Without this validation, a domain
// coming from GET /agent/config that contained an embedded "\n" (from a
// compromised backend, or from a man-in-the-middle on an unencrypted
// http:// connection, see applyDefaultsAndValidate in internal/config) would stop
// being "a domain to block" and would become an arbitrary new line
// in the hosts file, chosen by whoever controls the API response,
// for example redirecting a banking domain or an antivirus update domain
// to an IP of their choice, instead of only blocking the intended
// domain. A maximum length (253, the limit of a valid
// hostname) also prevents abusing this to inflate the hosts file.
var validHostPattern = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$`)

func isValidHostname(host string) bool {
	return host != "" && len(host) <= 253 && validHostPattern.MatchString(host)
}

const (
	// markerStart/markerEnd delimit the block the agent manages inside the
	// hosts file. We never touch any line outside this block. This way
	// the agent coexists well with other entries already there (VPNs,
	// Docker, etc) and it is always safe to remove the whole block.
	markerStart = "# >>> pmaxing-agent block start (managed automatically, do not edit by hand) >>>"
	markerEnd   = "# <<< pmaxing-agent block end <<<"

	// legacyMarkerStart: earlier versions of the agent (before this
	// translation) wrote the start marker in Portuguese. The end marker
	// was already the same in both versions, so we only need a
	// second case for the start one. Without this, a machine that already
	// had the old block would keep it orphaned forever: the
	// new binary would never recognize it as "the managed block" and
	// would append a new block (in English) after it,
	// duplicating entries instead of replacing them. So we
	// recognize both when reading (see readWithoutManagedBlock), but
	// always write with the new marker.
	legacyMarkerStart = "# >>> pmaxing-agent block start (gerido automaticamente, não editar à mão) >>>"

	// redirectIP/redirectIPv6: where the blocked domains point to.
	// 127.0.0.1 instead of 0.0.0.0 because some browsers treat 0.0.0.0
	// inconsistently; 127.0.0.1 always gives an immediate "cannot
	// connect". Blocking only the A record (IPv4) is not enough: on a network with
	// IPv6 enabled, the browser prefers the AAAA record returned by normal
	// DNS whenever there is no IPv6 entry in hosts saying
	// otherwise. So we also block the AAAA with ::1.
	redirectIP   = "127.0.0.1"
	redirectIPv6 = "::1"
)

// HostsBlocker applies/removes the domain block by editing the operating
// system's hosts file.
type HostsBlocker struct {
	// Path is the absolute path to the hosts file. On Windows it is
	// C:\Windows\System32\drivers\etc\hosts (see HostsFilePath() in
	// paths_windows.go).
	Path string
}

// New creates a HostsBlocker pointed at the correct hosts file path
// for the current operating system.
func New() *HostsBlocker {
	return &HostsBlocker{Path: HostsFilePath()}
}

// Apply ensures that all domains in `domains` are blocked. It is
// idempotent: calling it twice in a row with the same list does not duplicate
// entries, and calling it with a list different from the previous one updates the
// whole block to reflect the new list.
func (h *HostsBlocker) Apply(domains []string) error {
	lines, blockStart, blockEnd, _, err := h.readWithoutManagedBlock()
	if err != nil {
		return err
	}

	managed := buildManagedBlock(domains)

	var out []string
	out = append(out, lines[:blockStart]...)
	out = append(out, managed...)
	out = append(out, lines[blockEnd:]...)

	return writeAtomic(h.Path, out)
}

// Remove takes the agent-managed block out of the hosts file, without touching
// anything else. Called when the trigger rules no longer require blocking.
func (h *HostsBlocker) Remove() error {
	lines, blockStart, blockEnd, found, err := h.readWithoutManagedBlock()
	if err != nil {
		return err
	}
	if !found {
		// there was no block anymore, nothing to do.
		return nil
	}

	var out []string
	out = append(out, lines[:blockStart]...)
	out = append(out, lines[blockEnd:]...)

	return writeAtomic(h.Path, out)
}

// IsActive says whether the agent-managed block is currently present in the
// hosts file (useful for logging/status, without having to repeat Apply).
func (h *HostsBlocker) IsActive() (bool, error) {
	_, _, _, found, err := h.readWithoutManagedBlock()
	if err != nil {
		return false, err
	}
	return found, nil
}

// readWithoutManagedBlock reads the hosts file and returns all lines outside
// the agent-managed block, plus the indices [blockStart:blockEnd) in
// `lines` where that block must be reinserted, and `found` indicating whether the
// block already existed in the file (distinct from "existed but was empty",
// so this cannot be inferred from blockStart==blockEnd alone,
// which also happens legitimately when the block does not exist at all).
func (h *HostsBlocker) readWithoutManagedBlock() (lines []string, blockStart, blockEnd int, found bool, err error) {
	f, err := os.Open(h.Path)
	if err != nil {
		return nil, 0, 0, false, fmt.Errorf("could not open the hosts file (%s) - the agent needs to run as administrator: %w", h.Path, err)
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	inBlock := false
	start, end := -1, -1
	for scanner.Scan() {
		line := scanner.Text()
		switch {
		case strings.TrimSpace(line) == markerStart || strings.TrimSpace(line) == legacyMarkerStart:
			start = len(lines)
			inBlock = true
			continue
		case strings.TrimSpace(line) == markerEnd:
			end = len(lines)
			inBlock = false
			continue
		}
		if inBlock {
			// line inside the old block: ignored, it will be
			// replaced by the new block.
			continue
		}
		lines = append(lines, line)
	}
	if err := scanner.Err(); err != nil {
		return nil, 0, 0, false, fmt.Errorf("error reading %s: %w", h.Path, err)
	}

	if start == -1 {
		// there was no block, the "gap" goes at the end of the file.
		return lines, len(lines), len(lines), false, nil
	}
	return lines, start, end, true, nil
}

func buildManagedBlock(domains []string) []string {
	if len(domains) == 0 {
		return nil
	}
	block := []string{markerStart}
	seen := make(map[string]bool)
	addHost := func(host string) {
		if host == "" || seen[host] {
			return
		}
		seen[host] = true
		// One IPv4 line and one IPv6 line per name (see the redirectIPv6
		// comment above): without the IPv6 line, a browser on a network
		// with IPv6 enabled ignores the IPv4 block and connects anyway via
		// the normal DNS AAAA record.
		block = append(block, fmt.Sprintf("%s %s", redirectIP, host))
		block = append(block, fmt.Sprintf("%s %s", redirectIPv6, host))
	}
	for _, d := range domains {
		d = strings.ToLower(strings.TrimSpace(d))
		if d == "" {
			continue
		}
		if !isValidHostname(d) {
			// Not a valid hostname (includes the case of containing an embedded "\n"
			// or "\r", see the validHostPattern comment):
			// ignored instead of blindly written to the hosts file.
			log.Printf("blocker: ignoring invalid domain from remote config: %q", d)
			continue
		}
		addHost(d)
		// we also block the explicit www. subdomain: the hosts file
		// does not do wildcard matching, each name has to be listed.
		addHost("www." + d)
	}
	block = append(block, markerEnd)
	return block
}

// writeAtomic writes the lines to a temporary file in the same
// directory and then renames it. This avoids leaving the hosts file half
// corrupted if the process is interrupted in the middle of writing.
func writeAtomic(path string, lines []string) error {
	tmpPath := path + ".pmaxing-tmp"

	f, err := os.OpenFile(tmpPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
	if err != nil {
		return fmt.Errorf("could not write temporary hosts file (you need to run as administrator): %w", err)
	}

	w := bufio.NewWriter(f)
	for _, line := range lines {
		if _, err := w.WriteString(line + "\n"); err != nil {
			f.Close()
			os.Remove(tmpPath)
			return fmt.Errorf("error writing %s: %w", tmpPath, err)
		}
	}
	if err := w.Flush(); err != nil {
		f.Close()
		os.Remove(tmpPath)
		return err
	}
	if err := f.Close(); err != nil {
		os.Remove(tmpPath)
		return err
	}

	// The Windows hosts file is often marked as "read-only"
	// (a file attribute, not an ACL permission), sometimes by
	// Windows' own default, sometimes set there by
	// antivirus/security software as protection against hosts hijacking.
	// MoveFileEx (used by os.Rename on Windows) refuses to replace a
	// read-only destination even when running as administrator, and fails with
	// "Access is denied". So we always clear the attribute before
	// attempting the rename. If the file does not exist yet (first time),
	// Chmod fails and we ignore the error on purpose.
	_ = os.Chmod(path, 0644)

	if err := os.Rename(tmpPath, path); err != nil {
		os.Remove(tmpPath)
		return fmt.Errorf("error replacing %s with the updated file: %w (if the error is \"Access is denied\", check that no antivirus is blocking writes to the hosts file, and that the file is not marked read-only)", path, err)
	}
	return nil
}
