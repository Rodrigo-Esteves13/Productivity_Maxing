package config

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
)

// "Self-extracting" technique: Windows (and the ELF/Mach-O loader on the other
// OSes, for that matter) only reads an executable up to the end of the section it needs.
// Data appended after the logical end of the file is ignored by the
// OS itself when running the binary, but remains perfectly readable
// as normal bytes from inside the program. That is what the download
// button on /agent exploits: it takes the "vanilla" .exe (with no key
// at all, the one in frontend/public/downloads/), generates a new API key
// for the user, and appends that key to the end of the file between two
// markers before triggering the download. All in the browser, in
// memory, without going through any server besides Netlify itself
// serving the original .exe.
//
// V2: the payload between the markers is base64, not plaintext JSON (V1 had
// plaintext JSON, so the key showed up literally in a "strings agente.exe" or
// in a hex editor). This is obfuscation, not encryption: anyone who
// reads this file knows how to decode it. The strong long-term defense is to stop
// depending on a static bearer token embedded in the binary (see the
// equivalent comment in DownloadSetupButton.tsx, on the
// frontend side), but this already stops the key from being readable at a glance.
const (
	embeddedMarkerStart = "\n#--PMAXING-AGENT-EMBEDDED-CONFIG-V2-START--#\n"
	embeddedMarkerEnd   = "\n#--PMAXING-AGENT-EMBEDDED-CONFIG-V2-END--#\n"
)

// loadEmbedded looks for a configuration appended to the end of the
// executable itself on disk. Possible cases:
//   - "Vanilla" binary (no marker at all): returns (nil, nil), and
//     Load() then falls back to PMAXING_API_KEY / config.json.
//   - Start marker found but with no end marker after it:
//     treated as an accidental byte coincidence in the middle of the compiled
//     binary (there is no mathematical guarantee that the marker
//     string never appears by chance in the compiled code), not as
//     an error. Returns (nil, nil) and lets Load() continue the chain.
//   - Both markers found but the JSON inside is invalid:
//     this is a real error (e.g. download cut off halfway). Returns
//     the error so that Load() reports it loudly instead of starting with
//     half a key.
func loadEmbedded() (*Config, error) {
	exePath, err := os.Executable()
	if err != nil {
		// Not critical: without knowing its own path, there is simply no
		// way to check for embedded config, so fall back to the other sources.
		return nil, nil
	}

	data, err := os.ReadFile(exePath)
	if err != nil {
		return nil, nil
	}

	return parseEmbedded(data)
}

// parseEmbedded contains the pure marker search/parsing logic,
// separated from loadEmbedded so it can be tested with in-memory bytes
// instead of depending on os.Executable() + Go's real test binary.
func parseEmbedded(data []byte) (*Config, error) {
	startMarker := []byte(embeddedMarkerStart)
	endMarker := []byte(embeddedMarkerEnd)

	// LastIndex, not Index: if by bad luck the marker appears more
	// than once, the real config is always the one appended
	// last (closest to the end of the file).
	startIdx := bytes.LastIndex(data, startMarker)
	if startIdx == -1 {
		return nil, nil // vanilla binary
	}

	payloadStart := startIdx + len(startMarker)
	endIdx := bytes.Index(data[payloadStart:], endMarker)
	if endIdx == -1 {
		// Start marker "found" with no matching end marker after
		// it: treated as an accidental coincidence, not as
		// real config. See the function comment.
		return nil, nil
	}

	rawPayload := data[payloadStart : payloadStart+endIdx]

	rawJSON, err := base64.StdEncoding.DecodeString(string(rawPayload))
	if err != nil {
		return nil, fmt.Errorf("bytes between markers are not valid base64: %w", err)
	}

	var cfg Config
	if err := json.Unmarshal(rawJSON, &cfg); err != nil {
		return nil, fmt.Errorf("decoded payload is not valid JSON: %w", err)
	}
	return &cfg, nil
}
