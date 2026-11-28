package apiclient

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
)

// Difficulty mirrors the Difficulty enum in the backend's schema.prisma.
type Difficulty string

const (
	VeryEasy Difficulty = "VERY_EASY"
	Easy     Difficulty = "EASY"
	Medium   Difficulty = "MEDIUM"
	Hard     Difficulty = "HARD"
	VeryHard Difficulty = "VERY_HARD"
)

var difficultyRank = map[Difficulty]int{
	VeryEasy: 1,
	Easy:     2,
	Medium:   3,
	Hard:     4,
	VeryHard: 5,
}

// Rank returns the numeric weight of the difficulty (0 if it is an unknown value).
func (d Difficulty) Rank() int {
	return difficultyRank[d]
}

// ProgressStatus mirrors the ProgressStatus enum in schema.prisma.
type ProgressStatus string

const (
	Ahead      ProgressStatus = "AHEAD"
	OnTrack    ProgressStatus = "ON_TRACK"
	Behind     ProgressStatus = "BEHIND"
	VeryBehind ProgressStatus = "VERY_BEHIND"
	Completed  ProgressStatus = "COMPLETED"
)

// DateCertainty mirrors the DateCertainty enum in schema.prisma. UNKNOWN and
// SURPRISE only store a guess in Task.Date, so they never count as a
// past deadline (same rule as ACTIONABLE_DEADLINE_WHERE in the backend).
type DateCertainty string

const (
	DateExact       DateCertainty = "EXACT"
	DateApproximate DateCertainty = "APPROXIMATE"
	DateUnknown     DateCertainty = "UNKNOWN"
	DateSurprise    DateCertainty = "SURPRISE"
)

// HasFirmDate says whether the date is a real deadline. Empty (old backend, without
// the field) counts as EXACT to keep the usual behavior.
func (c DateCertainty) HasFirmDate() bool {
	return c == "" || c == DateExact || c == DateApproximate
}

// progressRank orders from the best status to the worst. COMPLETED is left
// out on purpose: it is not a "degree of lateness", it means the task is done, and
// it must never count towards enabling the block (see rules.hasMinProgressStatus).
var progressRank = map[ProgressStatus]int{
	Ahead:      1,
	OnTrack:    2,
	Behind:     3,
	VeryBehind: 4,
}

// Rank returns the numeric weight of the progress (0 if it is COMPLETED or an
// unknown value).
func (p ProgressStatus) Rank() int {
	return progressRank[p]
}

// TriggerMode defines how the rules inside TriggerRules are combined.
type TriggerMode string

const (
	TriggerAny TriggerMode = "ANY"
	TriggerAll TriggerMode = "ALL"
)

// FailMode defines what the agent does when it cannot reach the API.
type FailMode string

const (
	FailClosed FailMode = "CLOSED"
	FailOpen   FailMode = "OPEN"
)

// TriggerRules mirrors the body returned by GET /agent/config. It defines
// when blocking should activate, based on the account's tasks. Editable on
// the site's /agent page; the agent only reads whatever is there.
type TriggerRules struct {
	Mode               TriggerMode     `json:"triggerMode"`
	HasOverdueTasks    bool            `json:"hasOverdueTasks"`
	HasOverdueCheckins bool            `json:"hasOverdueCheckins"`
	MinDifficultyToday *Difficulty     `json:"minDifficultyToday"`
	AnyTaskToday       bool            `json:"anyTaskToday"`
	MinProgressStatus  *ProgressStatus `json:"minProgressStatus"`
	BlockDuringFocus   bool            `json:"blockDuringFocus"`
}

// BlockingConfig lists what must be blocked when the TriggerRules
// decide that blocking should be active.
type BlockingConfig struct {
	Processes []string `json:"blockedProcesses"`
	Domains   []string `json:"blockedDomains"`
	FailMode  FailMode `json:"failMode"`
}

// AgentConfig is the full body returned by GET /agent/config.
type AgentConfig struct {
	TriggerRules        TriggerRules
	Blocking            BlockingConfig
	PollIntervalSeconds int  `json:"pollIntervalSeconds"`
	IsConfigured        bool `json:"isConfigured"`
}

// UnmarshalJSON exists because the backend response comes "flattened" (the
// trigger rules fields and the blocking fields are all at the same level of the
// object, not in "triggerRules"/"blocking" sub-objects). We unmarshal into
// a flattened struct and then reorganize it into the tidier shape that the
// rest of the agent uses.
func (a *AgentConfig) UnmarshalJSON(data []byte) error {
	var flat struct {
		TriggerMode         TriggerMode     `json:"triggerMode"`
		HasOverdueTasks     bool            `json:"hasOverdueTasks"`
		HasOverdueCheckins  bool            `json:"hasOverdueCheckins"`
		MinDifficultyToday  *Difficulty     `json:"minDifficultyToday"`
		AnyTaskToday        bool            `json:"anyTaskToday"`
		MinProgressStatus   *ProgressStatus `json:"minProgressStatus"`
		BlockDuringFocus    bool            `json:"blockDuringFocus"`
		BlockedProcesses    []string        `json:"blockedProcesses"`
		BlockedDomains      []string        `json:"blockedDomains"`
		FailMode            FailMode        `json:"failMode"`
		PollIntervalSeconds int             `json:"pollIntervalSeconds"`
		IsConfigured        bool            `json:"isConfigured"`
	}
	if err := json.Unmarshal(data, &flat); err != nil {
		return err
	}

	a.TriggerRules = TriggerRules{
		Mode:               flat.TriggerMode,
		HasOverdueTasks:    flat.HasOverdueTasks,
		HasOverdueCheckins: flat.HasOverdueCheckins,
		MinDifficultyToday: flat.MinDifficultyToday,
		AnyTaskToday:       flat.AnyTaskToday,
		MinProgressStatus:  flat.MinProgressStatus,
		BlockDuringFocus:   flat.BlockDuringFocus,
	}
	a.Blocking = BlockingConfig{
		Processes: flat.BlockedProcesses,
		Domains:   flat.BlockedDomains,
		FailMode:  flat.FailMode,
	}
	a.PollIntervalSeconds = flat.PollIntervalSeconds
	a.IsConfigured = flat.IsConfigured
	return nil
}

// FetchAgentConfig calls GET /agent/config, the same configuration that
// you can edit on the site's /agent page.
func (c *Client) FetchAgentConfig(ctx context.Context) (*AgentConfig, error) {
	url := c.baseURL + "/agent/config"

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, fmt.Errorf("error building request for /agent/config: %w", err)
	}
	req.Header.Set("x-api-key", c.apiKey)
	req.Header.Set("Accept", "application/json")

	resp, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("network error calling /agent/config: %w", err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("error reading response from /agent/config: %w", err)
	}

	if resp.StatusCode == http.StatusUnauthorized {
		return nil, fmt.Errorf("%w (401 on /agent/config) - generate a new one on the /agent page of the site", ErrUnauthorized)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("unexpected response from /agent/config: %d %s", resp.StatusCode, string(body))
	}

	var cfg AgentConfig
	if err := json.Unmarshal(body, &cfg); err != nil {
		return nil, fmt.Errorf("error parsing JSON from /agent/config: %w", err)
	}

	return &cfg, nil
}

// FocusActive calls GET /agent/config/focus: true while a Focus session
// is running on the account. Only requested when the BlockDuringFocus rule
// is enabled (see rules.NeedsFocusState).
func (c *Client) FocusActive(ctx context.Context) (bool, error) {
	const path = "/agent/config/focus"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+path, nil)
	if err != nil {
		return false, fmt.Errorf("error building request for %s: %w", path, err)
	}
	req.Header.Set("x-api-key", c.apiKey)
	req.Header.Set("Accept", "application/json")

	resp, err := c.http.Do(req)
	if err != nil {
		return false, fmt.Errorf("network error calling %s: %w", path, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusUnauthorized {
		return false, fmt.Errorf("%w (401 on %s)", ErrUnauthorized, path)
	}
	if resp.StatusCode != http.StatusOK {
		return false, fmt.Errorf("unexpected response from %s: %d", path, resp.StatusCode)
	}

	var state struct {
		Active bool `json:"active"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, maxFocusBodyBytes)).Decode(&state); err != nil {
		return false, fmt.Errorf("error parsing JSON from %s: %w", path, err)
	}
	return state.Active, nil
}

// The response is {"active":true|false}; anything bigger than this is garbage.
const maxFocusBodyBytes = 1024
