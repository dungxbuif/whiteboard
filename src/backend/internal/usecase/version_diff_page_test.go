package usecase

import (
	"devtool/internal/domain"
	"strings"
	"testing"
)

func TestPageSceneDiffPreservesAllCategories(t *testing.T) {
	diff := domain.SceneDiff{AddedIDs: []string{"a", "b"}, RemovedIDs: []string{"c"}, ChangedIDs: []string{"d"}, ChangedAppStateFields: []string{"gridSize"}}
	first, err := pageSceneDiff(diff, "", 2)
	if err != nil || len(first.AddedIDs) != 2 || first.NextCursor != "2" || first.AddedTotal != 2 || first.RemovedTotal != 1 || first.ChangedTotal != 1 || first.ChangedAppStateTotal != 1 {
		t.Fatalf("first=%+v err=%v", first, err)
	}
	second, err := pageSceneDiff(diff, first.NextCursor, 2)
	if err != nil || len(second.RemovedIDs) != 1 || len(second.ChangedIDs) != 1 || second.NextCursor != "4" {
		t.Fatalf("second=%+v err=%v", second, err)
	}
	third, err := pageSceneDiff(diff, second.NextCursor, 2)
	if err != nil || len(third.ChangedAppStateFields) != 1 || third.NextCursor != "" {
		t.Fatalf("third=%+v err=%v", third, err)
	}
	if _, err := pageSceneDiff(diff, "06", 2); err != domain.ErrInvalidVersionInput {
		t.Fatalf("noncanonical cursor accepted: %v", err)
	}
	if _, err := pageSceneDiff(diff, "6", 2); err != domain.ErrInvalidVersionInput {
		t.Fatalf("out-of-range cursor accepted: %v", err)
	}
}

func TestPageSceneDiffByteBound(t *testing.T) {
	diff := domain.SceneDiff{AddedIDs: []string{strings.Repeat("a", 20000), strings.Repeat("b", 20000), "tail"}}
	first, err := pageSceneDiff(diff, "", 100)
	if err != nil || len(first.AddedIDs) != 1 || first.NextCursor != "1" {
		t.Fatalf("first=%d cursor=%q err=%v", len(first.AddedIDs), first.NextCursor, err)
	}
	second, err := pageSceneDiff(diff, first.NextCursor, 100)
	if err != nil || len(second.AddedIDs) != 2 || second.NextCursor != "" {
		t.Fatalf("second=%d cursor=%q err=%v", len(second.AddedIDs), second.NextCursor, err)
	}
	if _, err := pageSceneDiff(domain.SceneDiff{AddedIDs: []string{strings.Repeat("x", 33000)}}, "", 1); err != domain.ErrAgentProjection {
		t.Fatalf("oversized ID accepted: %v", err)
	}
}
