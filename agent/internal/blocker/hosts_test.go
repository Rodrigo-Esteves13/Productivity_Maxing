package blocker

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func newTestHostsBlocker(t *testing.T) (*HostsBlocker, string) {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "hosts")
	initial := "127.0.0.1 localhost\n::1 localhost\n"
	if err := os.WriteFile(path, []byte(initial), 0644); err != nil {
		t.Fatalf("error preparing test hosts file: %v", err)
	}
	return &HostsBlocker{Path: path}, path
}

func TestHostsBlocker_ApplyAndRemove(t *testing.T) {
	h, path := newTestHostsBlocker(t)

	if err := h.Apply([]string{"youtube.com", "Instagram.com"}); err != nil {
		t.Fatalf("Apply falhou: %v", err)
	}

	content, _ := os.ReadFile(path)
	s := string(content)

	for _, want := range []string{
		"127.0.0.1 youtube.com", "::1 youtube.com",
		"127.0.0.1 www.youtube.com", "::1 www.youtube.com",
		"127.0.0.1 instagram.com", "::1 instagram.com",
	} {
		if !strings.Contains(s, want) {
			t.Errorf("expected to find %q in the hosts file, not found:\n%s", want, s)
		}
	}
	// linhas originais preservadas
	if !strings.Contains(s, "127.0.0.1 localhost") {
		t.Errorf("linha original 'localhost' foi perdida:\n%s", s)
	}

	active, err := h.IsActive()
	if err != nil || !active {
		t.Fatalf("IsActive should be true after Apply, got %v (err %v)", active, err)
	}

	if err := h.Remove(); err != nil {
		t.Fatalf("Remove falhou: %v", err)
	}
	content, _ = os.ReadFile(path)
	s = string(content)
	if strings.Contains(s, "youtube.com") {
		t.Errorf("youtube.com devia ter sido removido:\n%s", s)
	}
	if !strings.Contains(s, "127.0.0.1 localhost") {
		t.Errorf("original 'localhost' line was lost during Remove:\n%s", s)
	}

	active, err = h.IsActive()
	if err != nil || active {
		t.Fatalf("IsActive should be false after Remove, got %v (err %v)", active, err)
	}
}

func TestHostsBlocker_ApplyIsIdempotentAndReplacesBlock(t *testing.T) {
	h, path := newTestHostsBlocker(t)

	if err := h.Apply([]string{"a.com"}); err != nil {
		t.Fatalf("primeiro Apply falhou: %v", err)
	}
	if err := h.Apply([]string{"a.com"}); err != nil {
		t.Fatalf("segundo Apply (idempotente) falhou: %v", err)
	}
	content, _ := os.ReadFile(path)
	if strings.Count(string(content), "a.com") != 4 { // 127.0.0.1+::1 for a.com, and for www.a.com
		t.Fatalf("Apply repetido duplicou entradas:\n%s", string(content))
	}

	// changing the list must replace the block, not accumulate
	if err := h.Apply([]string{"b.com"}); err != nil {
		t.Fatalf("Apply with new list failed: %v", err)
	}
	content, _ = os.ReadFile(path)
	s := string(content)
	if strings.Contains(s, "a.com") {
		t.Errorf("old block (a.com) should have been replaced:\n%s", s)
	}
	if !strings.Contains(s, "b.com") {
		t.Errorf("new block (b.com) missing:\n%s", s)
	}
}

func TestHostsBlocker_RemoveWithoutPriorApplyIsNoop(t *testing.T) {
	h, path := newTestHostsBlocker(t)
	before, _ := os.ReadFile(path)

	if err := h.Remove(); err != nil {
		t.Fatalf("Remove without a previous block should not return an error: %v", err)
	}
	after, _ := os.ReadFile(path)
	if string(before) != string(after) {
		t.Fatalf("Remove without a previous block changed the file:\nbefore:\n%s\nafter:\n%s", before, after)
	}
}

// TestHostsBlocker_ApplyClearsReadOnlyBeforeReplacing covers the scenario
// that caused the real "Access is denied" on Windows: the hosts file
// marked as read-only before Apply(). On Windows, MoveFileEx
// refuses to replace a read-only destination even when running as
// administrator, so writeAtomic has to clear that attribute
// before the rename (see hosts.go). On Linux the POSIX rename() does not
// look at the permissions of the destination file itself (only at those of the
// directory), so this test does not reproduce the Windows bug exactly,
// but it confirms that the added os.Chmod does not break the normal
// flow when the file already comes read-only.
func TestHostsBlocker_ApplyClearsReadOnlyBeforeReplacing(t *testing.T) {
	h, path := newTestHostsBlocker(t)

	if err := os.Chmod(path, 0444); err != nil {
		t.Fatalf("error marking test hosts file as read-only: %v", err)
	}

	if err := h.Apply([]string{"youtube.com"}); err != nil {
		t.Fatalf("Apply failed with read-only hosts file: %v", err)
	}

	content, _ := os.ReadFile(path)
	if !strings.Contains(string(content), "127.0.0.1 youtube.com") {
		t.Errorf("block was not applied despite the Chmod: %s", content)
	}
}

// TestHostsBlocker_RejectsInvalidDomains covers the security fix in
// isValidHostname/buildManagedBlock: a domain coming from GET
// /agent/config with an embedded "\n" must not result in an extra,
// arbitrary line in the hosts file. It must be ignored entirely, and the rest
// of the list is still applied normally.
func TestHostsBlocker_RejectsInvalidDomains(t *testing.T) {
	h, path := newTestHostsBlocker(t)

	malicious := "evil.com\n0.0.0.0 example.com"
	if err := h.Apply([]string{malicious, "safe.com"}); err != nil {
		t.Fatalf("Apply falhou: %v", err)
	}

	content, _ := os.ReadFile(path)
	s := string(content)

	if strings.Contains(s, "example.com") {
		t.Fatalf("malicious domain injected an extra line into the hosts file:\n%s", s)
	}
	if strings.Contains(s, "evil.com") {
		t.Fatalf("malicious domain should not have been written at all:\n%s", s)
	}
	if !strings.Contains(s, "127.0.0.1 safe.com") {
		t.Errorf("valid domain in the same list should still be applied:\n%s", s)
	}
}

func TestIsValidHostname(t *testing.T) {
	cases := map[string]bool{
		"youtube.com":            true,
		"sub.example.co.uk":      true,
		"a.com":                  true,
		"evil.com\nextra line":   false,
		"evil.com\r\nextra line": false,
		"":                       false,
		" ":                      false,
		"has space.com":          false,
		strings.Repeat("a", 260): false,
	}
	for host, want := range cases {
		if got := isValidHostname(host); got != want {
			t.Errorf("isValidHostname(%q) = %v, want %v", host, got, want)
		}
	}
}

// a machine that still has the block from an earlier agent version
// (start marker in Portuguese) must be correctly recognized
// and replaced by the new English block, without duplicating entries.
func TestHostsBlocker_CleansUpLegacyPortugueseMarker(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "hosts")
	legacyContent := `127.0.0.1 localhost
# >>> pmaxing-agent block start (gerido automaticamente, não editar à mão) >>>
127.0.0.1 oldsite.com
# <<< pmaxing-agent block end <<<
`
	if err := os.WriteFile(path, []byte(legacyContent), 0644); err != nil {
		t.Fatalf("error writing test hosts file: %v", err)
	}

	h := &HostsBlocker{Path: path}
	if err := h.Apply([]string{"newsite.com"}); err != nil {
		t.Fatalf("Apply falhou: %v", err)
	}

	content, _ := os.ReadFile(path)
	s := string(content)
	if strings.Contains(s, "oldsite.com") {
		t.Errorf("legacy block was not cleared, oldsite.com still present:\n%s", s)
	}
	if strings.Count(s, "# >>> pmaxing-agent block start") != 1 {
		t.Errorf("expected exactly one managed block, found duplication:\n%s", s)
	}
	if !strings.Contains(s, "127.0.0.1 newsite.com") {
		t.Errorf("new domain was not applied:\n%s", s)
	}
}
