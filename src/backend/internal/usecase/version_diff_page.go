package usecase

import (
	"devtool/internal/domain"
	"encoding/json"
	"strconv"

	"github.com/google/uuid"
)

const (
	maxAgentDiffPageItems = 100
	maxAgentDiffPageBytes = 32 * 1024
)

func diffPageOffset(cursor string) (uint64, error) {
	if cursor == "" {
		return 0, nil
	}
	offset, err := strconv.ParseUint(cursor, 10, 63)
	if err != nil || strconv.FormatUint(offset, 10) != cursor {
		return 0, domain.ErrInvalidVersionInput
	}
	return offset, nil
}

func pageSceneDiff(diff domain.SceneDiff, cursor string, limit int) (domain.SceneDiffPage, error) {
	page := domain.SceneDiffPage{
		AddedIDs: []string{}, RemovedIDs: []string{}, ChangedIDs: []string{}, ChangedAppStateFields: []string{},
		AddedTotal: len(diff.AddedIDs), RemovedTotal: len(diff.RemovedIDs), ChangedTotal: len(diff.ChangedIDs), ChangedAppStateTotal: len(diff.ChangedAppStateFields),
	}
	if limit < 1 || limit > maxAgentDiffPageItems {
		return page, domain.ErrInvalidVersionInput
	}
	offset, err := diffPageOffset(cursor)
	if err != nil {
		return page, err
	}
	groups := [][]string{diff.AddedIDs, diff.RemovedIDs, diff.ChangedIDs, diff.ChangedAppStateFields}
	total := uint64(page.AddedTotal + page.RemovedTotal + page.ChangedTotal + page.ChangedAppStateTotal)
	if offset > total {
		return page, domain.ErrInvalidVersionInput
	}
	bytesUsed := 256 // JSON keys, totals and cursor envelope
	position := uint64(0)
	count := 0
	for groupIndex, group := range groups {
		for _, id := range group {
			if position < offset {
				position++
				continue
			}
			if count == limit {
				page.NextCursor = strconv.FormatUint(position, 10)
				return page, nil
			}
			encoded, err := json.Marshal(id)
			if err != nil || len(encoded)+1 > maxAgentDiffPageBytes-256 {
				return page, domain.ErrAgentProjection
			}
			if bytesUsed+len(encoded)+1 > maxAgentDiffPageBytes {
				page.NextCursor = strconv.FormatUint(position, 10)
				return page, nil
			}
			switch groupIndex {
			case 0:
				page.AddedIDs = append(page.AddedIDs, id)
			case 1:
				page.RemovedIDs = append(page.RemovedIDs, id)
			case 2:
				page.ChangedIDs = append(page.ChangedIDs, id)
			case 3:
				page.ChangedAppStateFields = append(page.ChangedAppStateFields, id)
			}
			bytesUsed += len(encoded) + 1
			position++
			count++
		}
	}
	return page, nil
}

func (s *VersionService) DiffPage(ctx domain.Context, principal domain.Principal, ref domain.SceneRef, id uuid.UUID, againstSequence, cursor string, limit int) (domain.SceneDiffPage, error) {
	if limit < 1 || limit > maxAgentDiffPageItems {
		return domain.SceneDiffPage{}, domain.ErrInvalidVersionInput
	}
	if _, err := diffPageOffset(cursor); err != nil {
		return domain.SceneDiffPage{}, err
	}
	diff, err := s.Diff(ctx, principal, ref, id, againstSequence)
	if err != nil {
		return domain.SceneDiffPage{}, err
	}
	return pageSceneDiff(diff, cursor, limit)
}
