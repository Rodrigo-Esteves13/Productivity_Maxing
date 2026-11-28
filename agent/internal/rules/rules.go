// Package rules evaluates the TriggerRules (from GET /agent/config)
// against the tasks returned by the API, to decide whether blocking must
// be active in this polling cycle.
package rules

import (
	"time"

	"pmaxing-agent/internal/apiclient"
)

// Snapshot gathers the results of the API calls needed to evaluate
// the rules. We keep this separate from apiclient so the rules engine
// can be tested without making HTTP requests.
type Snapshot struct {
	Today           []apiclient.Task
	OverdueCheckins []apiclient.Task
	// All: only populated when HasOverdueTasks or MinProgressStatus are
	// active (see main.go). Contains the result of GET /tasks with no filter
	// at all.
	All []apiclient.Task
	// FocusActive: a Focus session is running. Only filled in when the
	// BlockDuringFocus rule is enabled (see NeedsFocusState).
	FocusActive bool
}

// Decision is the result of the evaluation: whether to block, and a readable
// explanation to show in the logs.
type Decision struct {
	ShouldBlock bool
	Reason      string
}

// Evaluate applies the TriggerRules (managed on the site's /agent page) to a
// Snapshot of tasks.
func Evaluate(rules apiclient.TriggerRules, snap Snapshot) Decision {
	var (
		results []bool
		reasons []string
	)

	if rules.HasOverdueCheckins {
		active := len(snap.OverdueCheckins) > 0
		results = append(results, active)
		if active {
			reasons = append(reasons, "there are overdue check-ins pending")
		}
	}

	if rules.MinDifficultyToday != nil {
		threshold := rules.MinDifficultyToday.Rank()
		active := false
		for _, t := range snap.Today {
			if t.Difficulty.Rank() >= threshold {
				active = true
				break
			}
		}
		results = append(results, active)
		if active {
			reasons = append(reasons, "there is a task today with difficulty >= "+string(*rules.MinDifficultyToday))
		}
	}

	if rules.AnyTaskToday {
		active := len(snap.Today) > 0
		results = append(results, active)
		if active {
			reasons = append(reasons, "there are pending tasks today")
		}
	}

	if rules.HasOverdueTasks {
		active := hasPastDeadline(snap.All)
		results = append(results, active)
		if active {
			reasons = append(reasons, "there are tasks past their deadline (regardless of check-in)")
		}
	}

	if rules.MinProgressStatus != nil {
		threshold := rules.MinProgressStatus.Rank()
		active := false
		for _, t := range snap.All {
			if t.ProgressStatus == apiclient.Completed {
				continue
			}
			if t.ProgressStatus.Rank() >= threshold {
				active = true
				break
			}
		}
		results = append(results, active)
		if active {
			reasons = append(reasons, "there is a task with progress >= "+string(*rules.MinProgressStatus))
		}
	}

	if rules.BlockDuringFocus {
		results = append(results, snap.FocusActive)
		if snap.FocusActive {
			reasons = append(reasons, "a Focus session is running")
		}
	}

	if len(results) == 0 {
		// No active rule in the config: for safety, block
		// nothing (avoids permanent blocking due to a badly written config).
		return Decision{ShouldBlock: false, Reason: "no trigger rule is active in the configuration"}
	}

	shouldBlock := combine(rules.Mode, results)
	if !shouldBlock {
		return Decision{ShouldBlock: false, Reason: "no blocking condition is met"}
	}

	reason := reasons[0]
	for _, r := range reasons[1:] {
		reason += "; " + r
	}
	return Decision{ShouldBlock: true, Reason: reason}
}

// hasPastDeadline triggers if there is any non-completed task whose exact
// deadline has already passed: direct timestamp comparison, with no time zone
// conversion and no notion of "calendar day". A task with a deadline at
// 23:00 UTC yesterday counts as overdue as soon as that instant passes, even
// if locally it still falls "within today". This is how the app
// itself already treats it (see the "Xh overdue" badge on the dashboard).
//
// Exception (E-12): a date-only task (no time) is stored at 00:00 UTC
// of the day and the deadline is the END of that day, as in the frontend (getDeadlineMs /
// isUtcMidnight in utils/taskDateStatus.ts). Without this the agent would block
// from 00:00 UTC on the very day of the exam.
func hasPastDeadline(tasks []apiclient.Task) bool {
	now := time.Now()
	for _, t := range tasks {
		if t.ProgressStatus == apiclient.Completed {
			continue
		}
		// Blocked (cannot be started yet) or with no real deadline (date to be
		// set/surprise): never overdue.
		if t.IsBlocked || !t.DateCertainty.HasFirmDate() {
			continue
		}
		if deadlineOf(t.Date).Before(now) {
			return true
		}
	}
	return false
}

// deadlineOf returns the instant at which the task becomes overdue.
func deadlineOf(date time.Time) time.Time {
	if isUtcMidnight(date) {
		return date.Add(24 * time.Hour)
	}
	return date
}

func isUtcMidnight(date time.Time) bool {
	u := date.UTC()
	return u.Hour() == 0 && u.Minute() == 0 && u.Second() == 0 && u.Nanosecond() == 0
}

// NeedsAllTasks says whether the current config needs GET /tasks (full
// history) in order to be evaluated. Used by main.go to make
// that extra request only when it is really needed.
func NeedsAllTasks(rules apiclient.TriggerRules) bool {
	return rules.HasOverdueTasks || rules.MinProgressStatus != nil
}

// NeedsFocusState says whether the API must be asked if there is a Focus session.
func NeedsFocusState(rules apiclient.TriggerRules) bool {
	return rules.BlockDuringFocus
}

func combine(mode apiclient.TriggerMode, results []bool) bool {
	if mode == apiclient.TriggerAll {
		for _, r := range results {
			if !r {
				return false
			}
		}
		return true
	}
	// TriggerAny (default)
	for _, r := range results {
		if r {
			return true
		}
	}
	return false
}
