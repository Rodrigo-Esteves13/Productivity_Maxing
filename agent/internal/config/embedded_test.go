package config

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// encodePayload mirrors what DownloadSetupButton.tsx does on the browser
// side (btoa) before pasting the payload between the markers. The tests
// have to build the same V2 format (base64), not plaintext JSON.
func encodePayload(jsonStr string) string {
	return base64.StdEncoding.EncodeToString([]byte(jsonStr))
}

// buildFakeExe simulates an "executable" with bytes appended at the end, without
// needing to actually compile anything. loadEmbedded only looks at
// os.Executable() + os.ReadFile(), so any file at
// that path works perfectly for the test.
func buildFakeExe(t *testing.T, content string) string {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "fake-agent.exe")
	if err := os.WriteFile(path, []byte(content), 0755); err != nil {
		t.Fatalf("error writing fake exe: %v", err)
	}
	return path
}

// loadEmbeddedFromPath reads the "fake exe" from disk and passes the bytes to
// parseEmbedded, the same logic loadEmbedded uses after obtaining
// the path via os.Executable(), except here with an explicit path
// so as not to depend on Go's real test binary.
func loadEmbeddedFromPath(t *testing.T, path string) (*Config, error) {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("error reading fake exe: %v", err)
	}
	return parseEmbedded(data)
}

func TestLoadEmbedded_NoMarker(t *testing.T) {
	path := buildFakeExe(t, "conteudo qualquer de um binario sem config anexada")
	cfg, err := loadEmbeddedFromPath(t, path)
	if err != nil {
		t.Fatalf("expected nil, got error: %v", err)
	}
	if cfg != nil {
		t.Fatalf("expected nil (vanilla binary), got %+v", cfg)
	}
}

func TestLoadEmbedded_ValidConfig(t *testing.T) {
	json := `{"api":{"baseUrl":"https://api.pmaxing.pt","apiKey":"pmx_test_123"}}`
	content := "binario fake" + embeddedMarkerStart + encodePayload(json) + embeddedMarkerEnd
	path := buildFakeExe(t, content)

	cfg, err := loadEmbeddedFromPath(t, path)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if cfg == nil {
		t.Fatal("esperava config embutida, obtive nil")
	}
	if cfg.API.APIKey != "pmx_test_123" {
		t.Errorf("APIKey = %q, esperava %q", cfg.API.APIKey, "pmx_test_123")
	}
	if cfg.API.BaseURL != "https://api.pmaxing.pt" {
		t.Errorf("BaseURL = %q, esperava %q", cfg.API.BaseURL, "https://api.pmaxing.pt")
	}
}

func TestLoadEmbedded_BaseURLOmitted(t *testing.T) {
	// baseUrl missing from the embedded JSON: Load() (not loadEmbedded) is
	// what resolves this via applyDefaultsAndValidate; here we only
	// confirm that parsing does not blow up with the field missing.
	json := `{"api":{"apiKey":"pmx_test_456"}}`
	content := embeddedMarkerStart + encodePayload(json) + embeddedMarkerEnd
	path := buildFakeExe(t, content)

	cfg, err := loadEmbeddedFromPath(t, path)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if cfg == nil {
		t.Fatal("esperava config embutida, obtive nil")
	}
	if cfg.API.BaseURL != "" {
		t.Errorf("BaseURL should come empty from parsing (resolved later), got %q", cfg.API.BaseURL)
	}
}

func TestApplyDefaultsAndValidate_BaseURLFromEnv(t *testing.T) {
	t.Setenv("PMAXING_BASE_URL", "https://staging.example.test")
	cfg := &Config{API: APIConfig{APIKey: "pmx_test"}}
	if err := cfg.applyDefaultsAndValidate(); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if cfg.API.BaseURL != "https://staging.example.test" {
		t.Errorf("BaseURL = %q, expected it to come from PMAXING_BASE_URL", cfg.API.BaseURL)
	}
}

func TestApplyDefaultsAndValidate_NoBaseURLAnywhereFailsHard(t *testing.T) {
	// No baseUrl in the config AND no PMAXING_BASE_URL in the environment: there is
	// no hardcoded domain to fall back to, it must fail
	// loudly instead of silently assuming production (or another domain).
	t.Setenv("PMAXING_BASE_URL", "")
	cfg := &Config{API: APIConfig{APIKey: "pmx_test"}}
	err := cfg.applyDefaultsAndValidate()
	if err == nil {
		t.Fatal("expected error with neither baseUrl nor PMAXING_BASE_URL set, got nil")
	}
	if !strings.Contains(err.Error(), "PMAXING_BASE_URL") {
		t.Errorf("error message should mention PMAXING_BASE_URL: %v", err)
	}
}

func TestLoadEmbedded_InvalidBase64(t *testing.T) {
	// Bytes between the markers that are not even valid base64 (e.g.
	// .exe download cut off halfway).
	content := embeddedMarkerStart + "isto nao e base64 valido!!!" + embeddedMarkerEnd
	path := buildFakeExe(t, content)

	_, err := loadEmbeddedFromPath(t, path)
	if err == nil {
		t.Fatal("expected error with invalid base64 between markers, got nil")
	}
	if !strings.Contains(err.Error(), "valid base64") {
		t.Errorf("unexpected error message: %v", err)
	}
}

func TestLoadEmbedded_ValidBase64ButInvalidJSON(t *testing.T) {
	// valid base64, but what it decodes to is not valid JSON.
	content := embeddedMarkerStart + encodePayload("{isto nao e json valido") + embeddedMarkerEnd
	path := buildFakeExe(t, content)

	_, err := loadEmbeddedFromPath(t, path)
	if err == nil {
		t.Fatal("expected error with invalid JSON after decoding, got nil")
	}
	if !strings.Contains(err.Error(), "valid JSON") {
		t.Errorf("unexpected error message: %v", err)
	}
}

func TestLoadEmbedded_AccidentalStartMarkerCollision(t *testing.T) {
	// Simulates the start marker appearing "by chance" in the middle of the
	// compiled binary (e.g. debug strings, symbols), but without the
	// matching end marker after it: not real config.
	content := "lixo antes" + embeddedMarkerStart + "isto nao e uma config, e so uma coincidencia de bytes sem marcador de fim"
	path := buildFakeExe(t, content)

	cfg, err := loadEmbeddedFromPath(t, path)
	if err != nil {
		t.Fatalf("accidental collision should not return an error, it should be ignored: %v", err)
	}
	if cfg != nil {
		t.Fatalf("expected nil (treated as a coincidence, not real config), got %+v", cfg)
	}
}

func TestLoadEmbedded_LastOccurrenceWins(t *testing.T) {
	// If the marker appears more than once (should not happen
	// in normal use, but it costs little to guarantee), the config appended
	// last (closest to the end of the file) is the one that counts.
	oldJSON := `{"api":{"apiKey":"pmx_old_key"}}`
	newJSON := `{"api":{"apiKey":"pmx_new_key"}}`
	content := embeddedMarkerStart + encodePayload(oldJSON) + embeddedMarkerEnd +
		embeddedMarkerStart + encodePayload(newJSON) + embeddedMarkerEnd
	path := buildFakeExe(t, content)

	cfg, err := loadEmbeddedFromPath(t, path)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if cfg == nil || cfg.API.APIKey != "pmx_new_key" {
		t.Fatalf("esperava a key mais recente 'pmx_new_key', obtive %+v", cfg)
	}
}

func TestValidateBaseURL(t *testing.T) {
	cases := map[string]bool{
		"https://api.pmaxing.pt":        true,
		"http://localhost:3000":         true,
		"http://127.0.0.1:3000":         true,
		"http://[::1]:3000":             true,
		"http://api.pmaxing.pt":         false,
		"http://localhost.evil.example": false,
		"ftp://api.pmaxing.pt":          false,
		"not a url":                     false,
	}
	for raw, ok := range cases {
		err := validateBaseURL(raw)
		if ok && err != nil {
			t.Errorf("%q: esperava aceite, obtive %v", raw, err)
		}
		if !ok && err == nil {
			t.Errorf("%q: esperava recusado", raw)
		}
	}
}
