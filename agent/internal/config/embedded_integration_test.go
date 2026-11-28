package config

import (
	"os"
	"testing"
)

// Real integration test (not fake): confirms that the actually compiled vanilla
// .exe (not a test fixture) is read as
// "no embedded config" by loadEmbedded/parseEmbedded. This matters
// because the markers themselves, being Go constants, end up
// embedded in the compiled binary (in the data/rodata section) even
// when no real config has been appended.
func TestParseEmbedded_RealVanillaBinary(t *testing.T) {
	path := os.Getenv("PMAXING_TEST_VANILLA_EXE")
	if path == "" {
		t.Skip("PMAXING_TEST_VANILLA_EXE not set, skipping integration test")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("error reading real binary: %v", err)
	}
	cfg, err := parseEmbedded(data)
	if err != nil {
		t.Fatalf("real vanilla binary should NOT return an error when looking for embedded config, got: %v", err)
	}
	if cfg != nil {
		t.Fatalf("real vanilla binary should NOT have embedded config, found: %+v", cfg)
	}
}
