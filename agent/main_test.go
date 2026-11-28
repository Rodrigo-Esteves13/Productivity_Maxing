package main

import (
	"strings"
	"testing"

	"pmaxing-agent/internal/rules"
)

// TestBuildKeptDecision_DoesNotAccumulateAcrossCycles is the regression test for the
// real bug: tick() used to save the already annotated Decision back into
// a.lastDecision, making the "(kept: ...)" suffix stack without limit on
// every cycle in which the tasks API stayed unreachable (it reached a
// Reason with hundreds of repetitions of the same suffix, see real history).
// This test simulates exactly that scenario: it calls buildKeptDecision
// repeatedly from the SAME `last` (just as tick() now does,
// never reassigning a.lastDecision in this branch), and confirms that the
// length of Reason does not grow between calls.
func TestBuildKeptDecision_DoesNotAccumulateAcrossCycles(t *testing.T) {
	lastGood := rules.Decision{ShouldBlock: true, Reason: "there are tasks past their deadline"}

	var firstLen int
	for cycle := 0; cycle < 50; cycle++ {
		kept := buildKeptDecision(lastGood)
		if cycle == 0 {
			firstLen = len(kept.Reason)
		} else if len(kept.Reason) != firstLen {
			t.Fatalf("cycle %d: Reason length changed (%d -> %d) - it is accumulating: %q",
				cycle, firstLen, len(kept.Reason), kept.Reason)
		}
		if strings.Count(kept.Reason, "(kept:") != 1 {
			t.Fatalf("cycle %d: expected exactly one '(kept:' annotation, found %d: %q",
				cycle, strings.Count(kept.Reason, "(kept:"), kept.Reason)
		}
	}
}

func TestBuildKeptDecision_PreservesShouldBlockAndReason(t *testing.T) {
	last := rules.Decision{ShouldBlock: true, Reason: "there are pending tasks today"}
	kept := buildKeptDecision(last)

	if kept.ShouldBlock != true {
		t.Errorf("ShouldBlock = %v, expected true (preserved from last)", kept.ShouldBlock)
	}
	if !strings.HasPrefix(kept.Reason, "there are pending tasks today") {
		t.Errorf("Reason does not preserve the original reason: %q", kept.Reason)
	}
	if !strings.Contains(kept.Reason, "kept: API unreachable, failMode=CLOSED") {
		t.Errorf("Reason does not have the expected annotation: %q", kept.Reason)
	}
}

func TestBuildKeptDecision_NoPreviousDecisionYet(t *testing.T) {
	kept := buildKeptDecision(rules.Decision{}) // zero-value: decide() never succeeded
	if !strings.HasPrefix(kept.Reason, "no previous decision known yet") {
		t.Errorf("expected fallback for empty Reason, got: %q", kept.Reason)
	}
}
