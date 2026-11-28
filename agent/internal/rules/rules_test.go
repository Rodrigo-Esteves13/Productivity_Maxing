package rules

import (
	"testing"
	"time"

	"pmaxing-agent/internal/apiclient"
)

func difficultyPtr(d apiclient.Difficulty) *apiclient.Difficulty       { return &d }
func progressPtr(p apiclient.ProgressStatus) *apiclient.ProgressStatus { return &p }

func TestEvaluate_HasOverdueCheckins(t *testing.T) {
	rules := apiclient.TriggerRules{Mode: apiclient.TriggerAny, HasOverdueCheckins: true}

	snap := Snapshot{OverdueCheckins: []apiclient.Task{{ID: "1"}}}
	d := Evaluate(rules, snap)
	if !d.ShouldBlock {
		t.Fatalf("expected active block with pending overdue check-ins, got: %+v", d)
	}

	snap = Snapshot{}
	d = Evaluate(rules, snap)
	if d.ShouldBlock {
		t.Fatalf("did not expect a block without overdue check-ins, got: %+v", d)
	}
}

func TestEvaluate_MinDifficultyToday(t *testing.T) {
	rules := apiclient.TriggerRules{Mode: apiclient.TriggerAny, MinDifficultyToday: difficultyPtr(apiclient.Hard)}

	snap := Snapshot{Today: []apiclient.Task{{Difficulty: apiclient.Medium}}}
	if d := Evaluate(rules, snap); d.ShouldBlock {
		t.Fatalf("MEDIUM should not trigger the HARD threshold, got: %+v", d)
	}

	snap = Snapshot{Today: []apiclient.Task{{Difficulty: apiclient.VeryHard}}}
	if d := Evaluate(rules, snap); !d.ShouldBlock {
		t.Fatalf("VERY_HARD devia ativar threshold HARD, veio: %+v", d)
	}
}

func TestEvaluate_ModeAll(t *testing.T) {
	rules := apiclient.TriggerRules{
		Mode:               apiclient.TriggerAll,
		HasOverdueCheckins: true,
		AnyTaskToday:       true,
	}

	snap := Snapshot{OverdueCheckins: []apiclient.Task{{ID: "1"}}}
	if d := Evaluate(rules, snap); d.ShouldBlock {
		t.Fatalf("mode 'all' should not block with only one condition true, got: %+v", d)
	}

	snap = Snapshot{
		OverdueCheckins: []apiclient.Task{{ID: "1"}},
		Today:           []apiclient.Task{{ID: "2"}},
	}
	if d := Evaluate(rules, snap); !d.ShouldBlock {
		t.Fatalf("mode 'all' should block with both conditions true, got: %+v", d)
	}
}

func TestEvaluate_NoActiveRules(t *testing.T) {
	rules := apiclient.TriggerRules{Mode: apiclient.TriggerAny}
	snap := Snapshot{Today: []apiclient.Task{{ID: "1"}}, OverdueCheckins: []apiclient.Task{{ID: "2"}}}

	d := Evaluate(rules, snap)
	if d.ShouldBlock {
		t.Fatalf("with no active rules in the config, it must never block (fail-safe), got: %+v", d)
	}
}

func TestEvaluate_HasOverdueTasks_IgnoresCheckinAlreadyConfirmedToday(t *testing.T) {
	rules := apiclient.TriggerRules{Mode: apiclient.TriggerAny, HasOverdueTasks: true}
	now := time.Now()
	yesterday := now.AddDate(0, 0, -1)
	checkedInToday := now // lastOverdueCheckAt from today no longer matters for this rule

	snap := Snapshot{
		All: []apiclient.Task{
			{
				Date:               yesterday,
				ProgressStatus:     apiclient.Behind,
				LastOverdueCheckAt: &checkedInToday,
			},
		},
	}

	d := Evaluate(rules, snap)
	if !d.ShouldBlock {
		t.Fatalf("HasOverdueTasks devia ignorar lastOverdueCheckAt e continuar a bloquear, veio: %+v", d)
	}
}

func TestEvaluate_HasOverdueTasks_DeadlinePassedEarlierTodayCounts(t *testing.T) {
	rules := apiclient.TriggerRules{Mode: apiclient.TriggerAny, HasOverdueTasks: true}

	// deadline 1h ago, even if it falls "today" on the calendar, counts.
	// This is the real case that caused the bug: a task with a deadline
	// near midnight UTC could stay on the same local calendar
	// day and never fire the rule.
	pastDeadline := time.Now().Add(-1 * time.Hour)

	snap := Snapshot{
		All: []apiclient.Task{
			{Date: pastDeadline, ProgressStatus: apiclient.Behind},
		},
	}

	d := Evaluate(rules, snap)
	if !d.ShouldBlock {
		t.Fatalf("a past deadline should activate the block regardless of the calendar day, got: %+v", d)
	}
}

func TestEvaluate_HasOverdueTasks_CompletedDoesNotCount(t *testing.T) {
	rules := apiclient.TriggerRules{Mode: apiclient.TriggerAny, HasOverdueTasks: true}
	yesterday := time.Now().AddDate(0, 0, -1)

	snap := Snapshot{
		All: []apiclient.Task{
			{Date: yesterday, ProgressStatus: apiclient.Completed},
		},
	}

	d := Evaluate(rules, snap)
	if d.ShouldBlock {
		t.Fatalf("an already COMPLETED task should not activate the block, got: %+v", d)
	}
}

func TestEvaluate_MinProgressStatus(t *testing.T) {
	rules := apiclient.TriggerRules{Mode: apiclient.TriggerAny, MinProgressStatus: progressPtr(apiclient.Behind)}

	snap := Snapshot{All: []apiclient.Task{{ProgressStatus: apiclient.OnTrack}}}
	if d := Evaluate(rules, snap); d.ShouldBlock {
		t.Fatalf("ON_TRACK should not trigger the BEHIND threshold, got: %+v", d)
	}

	snap = Snapshot{All: []apiclient.Task{{ProgressStatus: apiclient.VeryBehind}}}
	if d := Evaluate(rules, snap); !d.ShouldBlock {
		t.Fatalf("VERY_BEHIND devia ativar threshold BEHIND, veio: %+v", d)
	}

	snap = Snapshot{All: []apiclient.Task{{ProgressStatus: apiclient.Completed}}}
	if d := Evaluate(rules, snap); d.ShouldBlock {
		t.Fatalf("COMPLETED should never trigger minProgressStatus, got: %+v", d)
	}
}

func TestNeedsAllTasks(t *testing.T) {
	if NeedsAllTasks(apiclient.TriggerRules{}) {
		t.Fatal("without HasOverdueTasks or MinProgressStatus, GET /tasks should not be needed")
	}
	if !NeedsAllTasks(apiclient.TriggerRules{HasOverdueTasks: true}) {
		t.Fatal("with HasOverdueTasks, GET /tasks should be needed")
	}
	if !NeedsAllTasks(apiclient.TriggerRules{MinProgressStatus: progressPtr(apiclient.Behind)}) {
		t.Fatal("with MinProgressStatus, GET /tasks should be needed")
	}
}

func TestEvaluate_HasOverdueTasks_WithoutRealDeadlineOrBlockedDoesNotCount(t *testing.T) {
	rules := apiclient.TriggerRules{Mode: apiclient.TriggerAny, HasOverdueTasks: true}
	yesterday := time.Now().AddDate(0, 0, -1)

	snap := Snapshot{
		All: []apiclient.Task{
			{Date: yesterday, ProgressStatus: apiclient.OnTrack, DateCertainty: apiclient.DateUnknown},
			{Date: yesterday, ProgressStatus: apiclient.OnTrack, DateCertainty: apiclient.DateSurprise},
			{Date: yesterday, ProgressStatus: apiclient.OnTrack, DateCertainty: apiclient.DateExact, IsBlocked: true},
		},
	}

	d := Evaluate(rules, snap)
	if d.ShouldBlock {
		t.Fatalf("tasks with no real deadline or blocked tasks should not activate the block, got: %+v", d)
	}

	snap.All = append(snap.All, apiclient.Task{Date: yesterday, ProgressStatus: apiclient.OnTrack, DateCertainty: apiclient.DateApproximate})
	if d := Evaluate(rules, snap); !d.ShouldBlock {
		t.Fatalf("a past approximate date should count as overdue, got: %+v", d)
	}
}

func TestEvaluate_BlockDuringFocus(t *testing.T) {
	rules := apiclient.TriggerRules{Mode: apiclient.TriggerAny, BlockDuringFocus: true}

	if d := Evaluate(rules, Snapshot{FocusActive: false}); d.ShouldBlock {
		t.Fatalf("without a Focus session it should not block, got: %+v", d)
	}
	if d := Evaluate(rules, Snapshot{FocusActive: true}); !d.ShouldBlock {
		t.Fatalf("with a Focus session it should block, got: %+v", d)
	}
	if !NeedsFocusState(rules) {
		t.Fatal("NeedsFocusState should be true with BlockDuringFocus enabled")
	}
}
