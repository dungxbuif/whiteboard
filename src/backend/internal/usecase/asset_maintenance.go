package usecase

import (
	"context"
	"devtool/internal/domain"
	"fmt"
	"time"
)

const assetObjectCleanupGrace = 10 * time.Minute

type AssetMaintenanceResult struct {
	CandidatesScanned int
	CandidatesDeleted int
	StagingScanned    int
	StagingDeleted    int
	Failed            int
}

// SweepAssetObjects only deletes keys that the database has made
// unpublishable. It never enumerates arbitrary S3 prefixes or touches a
// published final key.
func (u *assetUsecase) SweepAssetObjects(ctx domain.Context, limit int) (AssetMaintenanceResult, error) {
	var result AssetMaintenanceResult
	if limit < 1 || limit > 100 {
		return result, domain.ErrInvalidCapability
	}
	repo, ok := u.assetRepo.(domain.SceneAssetLifecycleRepository)
	if !ok {
		return result, fmt.Errorf("asset repository lacks object lifecycle support")
	}
	candidates, err := repo.ClaimStaleCopyCandidates(ctx, assetObjectCleanupGrace, limit)
	if err != nil {
		return result, err
	}
	result.CandidatesScanned = len(candidates)
	candidateBudget, stopCandidates := context.WithTimeout(ctx, 20*time.Second)
	for _, candidate := range candidates {
		if candidateBudget.Err() != nil {
			break
		}
		bounded, cancel := context.WithTimeout(candidateBudget, 10*time.Second)
		err = u.s3Repo.Delete(bounded, candidate.StorageBucket, candidate.StorageKey)
		cancel()
		if err == nil {
			err = repo.CompleteCopyCandidateDeletion(ctx, candidate.ID)
		}
		if err != nil {
			result.Failed++
		} else {
			result.CandidatesDeleted++
		}
	}
	stopCandidates()
	staging, err := repo.ClaimExpiredStagingObjects(ctx, assetObjectCleanupGrace, limit)
	if err != nil {
		return result, err
	}
	result.StagingScanned = len(staging)
	for _, attempt := range staging {
		bounded, cancel := context.WithTimeout(ctx, 10*time.Second)
		err = u.s3Repo.Delete(bounded, attempt.StagingBucket, attempt.StagingKey)
		cancel()
		if err == nil {
			err = repo.CompleteStagingDeletion(ctx, attempt.ID)
		}
		if err != nil {
			result.Failed++
		} else {
			result.StagingDeleted++
		}
	}
	return result, nil
}
