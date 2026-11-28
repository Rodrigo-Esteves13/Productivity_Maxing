// Package config handles reading the agent's local configuration:
// since Phase 5.1, only the essentials to authenticate (baseUrl + apiKey).
// It supports three sources, in order of priority:
//  1. Configuration appended to the end of the executable itself
//     ("self-extracting" technique, see embedded.go). This is how the
//     download button on /agent produces a ready-to-use .exe, without the
//     user having to copy the key by hand.
//  2. Environment variable PMAXING_API_KEY (+ optional PMAXING_BASE_URL)
//  3. A local JSON file (path passed in -config)
//
// The environment variable exists for those who just want to run
// `pmaxing-agent.exe -set-key YOUR_KEY` and never touch any JSON
// again. See main.go for the -set-key flag.
//
// IMPORTANT: there is no API domain hardcoded anywhere in this
// package. If `api.baseUrl` comes empty from any of the three sources
// above, applyDefaultsAndValidate tries PMAXING_BASE_URL from the environment before
// giving up. It never silently assumes a fixed production domain.
// The same applies on the frontend side: DownloadSetupButton.tsx reads
// import.meta.env.VITE_API_URL instead of any fixed string, so that the
// generated .exe always points to the real backend of this build (production,
// staging, or local), never to a hardcoded domain that would ignore that.
package config

import (
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"time"
)

// APIConfig groups everything needed to talk to the backend.
type APIConfig struct {
	BaseURL string `json:"baseUrl"`
	APIKey  string `json:"apiKey"`
	// RequestTimeoutSeconds: timeout of each individual HTTP request.
	RequestTimeoutSeconds int `json:"requestTimeoutSeconds"`
	// BootstrapPollIntervalSeconds: interval used only until the agent
	// manages to fetch the real configuration from the backend for the first time.
	// After that, the value saved on the /agent page is what applies.
	BootstrapPollIntervalSeconds int `json:"bootstrapPollIntervalSeconds"`
}

// RequestTimeout returns the timeout of each HTTP request, already converted.
func (a APIConfig) RequestTimeout() time.Duration {
	return time.Duration(a.RequestTimeoutSeconds) * time.Second
}

// BootstrapPollInterval returns the startup interval, already converted.
func (a APIConfig) BootstrapPollInterval() time.Duration {
	return time.Duration(a.BootstrapPollIntervalSeconds) * time.Second
}

// Config is the root of the agent's local configuration.
type Config struct {
	API APIConfig `json:"api"`
}

// Load reads the configuration in the priority order described at the top of the
// file: first it tries the config embedded in the .exe itself, then
// PMAXING_API_KEY in the environment, and only falls back to the file at `path` if
// none of the previous ones exists.
func Load(path string) (*Config, error) {
	embedded, err := loadEmbedded()
	if err != nil {
		// This only happens if the markers exist but the content
		// between them is corrupted (e.g. .exe download cut
		// off halfway). In that case it is better to fail loudly than to silently
		// ignore a config that should be there.
		return nil, fmt.Errorf("config embedded in the executable is corrupted: %w", err)
	}
	if embedded != nil {
		if err := embedded.applyDefaultsAndValidate(); err != nil {
			return nil, err
		}
		return embedded, nil
	}

	if apiKey := os.Getenv("PMAXING_API_KEY"); apiKey != "" {
		// BaseURL is left empty here on purpose: applyDefaultsAndValidate
		// is what resolves it from PMAXING_BASE_URL (single source, never
		// duplicated), and fails loudly if that one is not set either.
		cfg := &Config{API: APIConfig{BaseURL: os.Getenv("PMAXING_BASE_URL"), APIKey: apiKey}}
		if err := cfg.applyDefaultsAndValidate(); err != nil {
			return nil, err
		}
		return cfg, nil
	}

	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("no embedded config, no PMAXING_API_KEY set in the environment, and could not read %q: %w (download the pre-configured .exe from /agent, run \"pmaxing-agent.exe -set-key YOUR_KEY\", or create the file)", path, err)
	}

	var cfg Config
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return nil, fmt.Errorf("invalid config.json: %w", err)
	}
	if err := cfg.applyDefaultsAndValidate(); err != nil {
		return nil, err
	}
	return &cfg, nil
}

// loopbackHosts: the only hosts where http:// (without TLS) is accepted, for
// local development. Exact comparison of the already parsed hostname: a
// text prefix would accept "http://localhost.atacante.com".
var loopbackHosts = map[string]bool{"localhost": true, "127.0.0.1": true, "::1": true}

// validateBaseURL rejects an api.baseUrl without TLS outside loopback. Without TLS the
// x-api-key would travel in cleartext and the GET /agent/config response (domains and
// processes to block) could be swapped by any attacker on the network.
func validateBaseURL(raw string) error {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return fmt.Errorf("api.baseUrl %q is not a valid URL", raw)
	}
	if u.Scheme == "https" {
		return nil
	}
	if u.Scheme == "http" && loopbackHosts[u.Hostname()] {
		return nil
	}
	return fmt.Errorf("api.baseUrl %q must use https:// (plain http:// is only allowed for localhost)", raw)
}

func (c *Config) applyDefaultsAndValidate() error {
	if c.API.BaseURL == "" {
		// Never a fixed domain here, only the environment variable. If
		// not even that one is set, we fail loudly instead of silently
		// assuming production (or any other domain).
		if envURL := os.Getenv("PMAXING_BASE_URL"); envURL != "" {
			c.API.BaseURL = envURL
		} else {
			return fmt.Errorf("api.baseUrl is not set and PMAXING_BASE_URL is not set in the environment - there is no hardcoded fallback domain, set one of the two explicitly")
		}
	}
	if err := validateBaseURL(c.API.BaseURL); err != nil {
		return err
	}
	if c.API.APIKey == "" {
		return fmt.Errorf("api.apiKey is required - generate one on the /agent page of the site")
	}
	if c.API.RequestTimeoutSeconds <= 0 {
		// 45s, not 10s: Render (free tier) hibernates the backend
		// instance after a period of inactivity, and the first
		// request after that can take 30-50s to "wake up" the
		// instance before it responds. With 10s the agent always gave up
		// in that scenario with "context deadline exceeded", even
		// with a healthy backend.
		c.API.RequestTimeoutSeconds = 45
	}
	if c.API.BootstrapPollIntervalSeconds <= 0 {
		c.API.BootstrapPollIntervalSeconds = 60
	}
	return nil
}
