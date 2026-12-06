package postgres

import (
	"devtool/internal/domain"
	"errors"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// ClaimStaleCopyCandidates makes an abandoned private key unpublishable before
// returning it for deletion. A recent superseded copy waits out the bounded
// object operation, so a slow old worker cannot recreate a deleted key.
func (r *sceneAssetRepository) ClaimStaleCopyCandidates(ctx domain.Context, grace time.Duration, limit int) ([]domain.SceneAssetCopyCandidate, error) {
	if grace < time.Minute || limit < 1 || limit > 100 {
		return nil, domain.ErrInvalidCapability
	}
	cutoff := time.Now().Add(-grace)
	var garbage []domain.SceneAssetCopyCandidate
	err := accessDB(ctx, r.db).Transaction(func(tx *gorm.DB) error {
		var candidates []domain.SceneAssetCopyCandidate
		if err := tx.Raw(`SELECT c.* FROM scene_asset_copy_candidates c
			WHERE c.state IN ('copying','garbage') AND c.updated_at <= ?
			ORDER BY c.updated_at,c.id LIMIT ? FOR UPDATE OF c SKIP LOCKED`, cutoff, limit).Scan(&candidates).Error; err != nil {
			return err
		}
		for _, candidate := range candidates {
			if candidate.State == domain.SceneAssetCandidateCopying {
				if err := tx.Model(&domain.SceneAssetCopyCandidate{}).Where("id=? AND state=?", candidate.ID, domain.SceneAssetCandidateCopying).Updates(map[string]any{"state": domain.SceneAssetCandidateGarbage, "updated_at": time.Now().UTC()}).Error; err != nil {
					return err
				}
				if err := tx.Model(&domain.SceneAssetUploadAttempt{}).Where("id=? AND active_candidate_id=? AND status=?", candidate.AttemptID, candidate.ID, domain.SceneAssetStaging).Update("status", domain.SceneAssetRepair).Error; err != nil {
					return err
				}
				continue
			}
			var references int64
			if err := tx.Model(&domain.SceneAsset{}).Where("storage_bucket=? AND storage_key=?", candidate.StorageBucket, candidate.StorageKey).Count(&references).Error; err != nil {
				return err
			}
			if references != 0 {
				return domain.ErrAssetConflict
			}
			garbage = append(garbage, candidate)
		}
		return nil
	})
	return garbage, err
}

func (r *sceneAssetRepository) CompleteCopyCandidateDeletion(ctx domain.Context, id uuid.UUID) error {
	return accessDB(ctx, r.db).Transaction(func(tx *gorm.DB) error {
		var candidate domain.SceneAssetCopyCandidate
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=?", id).First(&candidate).Error; err != nil {
			return err
		}
		if candidate.State == domain.SceneAssetCandidateDeleted {
			return nil
		}
		if candidate.State != domain.SceneAssetCandidateGarbage {
			return domain.ErrAssetConflict
		}
		var references int64
		if err := tx.Model(&domain.SceneAsset{}).Where("storage_bucket=? AND storage_key=?", candidate.StorageBucket, candidate.StorageKey).Count(&references).Error; err != nil {
			return err
		}
		if references != 0 {
			return domain.ErrAssetConflict
		}
		return tx.Model(&domain.SceneAssetCopyCandidate{}).Where("id=? AND state=?", id, domain.SceneAssetCandidateGarbage).Updates(map[string]any{"state": domain.SceneAssetCandidateDeleted, "deleted_at": time.Now().UTC()}).Error
	})
}

func (r *sceneAssetRepository) ClaimExpiredStagingObjects(ctx domain.Context, grace time.Duration, limit int) ([]domain.SceneAssetUploadAttempt, error) {
	if grace < time.Minute || limit < 1 || limit > 100 {
		return nil, domain.ErrInvalidCapability
	}
	cutoff := time.Now().Add(-grace)
	var attempts []domain.SceneAssetUploadAttempt
	err := accessDB(ctx, r.db).Transaction(func(tx *gorm.DB) error {
		if err := tx.Raw(`SELECT a.* FROM scene_asset_upload_attempts a
			LEFT JOIN scene_asset_copy_candidates c ON c.id=a.active_candidate_id
			WHERE a.grant_expires_at <= ? AND a.staging_deleted_at IS NULL
			AND (c.id IS NULL OR c.state <> 'copying')
			ORDER BY a.grant_expires_at,a.id LIMIT ? FOR UPDATE OF a SKIP LOCKED`, cutoff, limit).Scan(&attempts).Error; err != nil {
			return err
		}
		for i := range attempts {
			if attempts[i].StagingRetiredAt == nil {
				now := time.Now().UTC()
				if err := tx.Exec("UPDATE scene_asset_upload_attempts SET staging_retired_at=? WHERE id=? AND staging_retired_at IS NULL", now, attempts[i].ID).Error; err != nil {
					return err
				}
				attempts[i].StagingRetiredAt = &now
			}
		}
		return nil
	})
	return attempts, err
}

func (r *sceneAssetRepository) CompleteStagingDeletion(ctx domain.Context, id uuid.UUID) error {
	return accessDB(ctx, r.db).Exec("UPDATE scene_asset_upload_attempts SET staging_deleted_at=? WHERE id=? AND staging_retired_at IS NOT NULL AND staging_deleted_at IS NULL", time.Now().UTC(), id).Error
}

func (r *sceneAssetRepository) BeginCopyCandidate(ctx domain.Context, requested domain.SceneAssetUploadAttempt, candidate domain.SceneAssetCopyCandidate) error {
	if candidate.ID == uuid.Nil || candidate.AttemptID != requested.ID || candidate.StorageKey == "" || candidate.StorageBucket != requested.StagingBucket {
		return domain.ErrInvalidCapability
	}
	return accessDB(ctx, r.db).Transaction(func(tx *gorm.DB) error {
		var attempt domain.SceneAssetUploadAttempt
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=? AND workspace_id=? AND scene_id=? AND asset_id=? AND principal_type=? AND principal_id=?", requested.ID, requested.WorkspaceID, requested.SceneID, requested.AssetID, requested.PrincipalType, requested.PrincipalID).First(&attempt).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return domain.ErrInaccessible
			}
			return err
		}
		if attempt.Status != domain.SceneAssetStaging && attempt.Status != domain.SceneAssetRepair || attempt.StagingRetiredAt != nil || attempt.StagingKey != requested.StagingKey {
			return domain.ErrAssetConflict
		}
		if attempt.ActiveCandidateID != nil {
			if err := tx.Model(&domain.SceneAssetCopyCandidate{}).Where("id=? AND attempt_id=? AND state=?", *attempt.ActiveCandidateID, attempt.ID, domain.SceneAssetCandidateCopying).Update("state", domain.SceneAssetCandidateGarbage).Error; err != nil {
				return err
			}
		}
		candidate.State = domain.SceneAssetCandidateCopying
		if err := tx.Create(&candidate).Error; err != nil {
			return err
		}
		return tx.Model(&domain.SceneAssetUploadAttempt{}).Where("id=?", attempt.ID).Updates(map[string]any{"active_candidate_id": candidate.ID, "updated_at": time.Now().UTC()}).Error
	})
}

func (r *sceneAssetRepository) MarkCopyCandidateGarbage(ctx domain.Context, id uuid.UUID) error {
	return accessDB(ctx, r.db).Model(&domain.SceneAssetCopyCandidate{}).
		Where("id=? AND state=?", id, domain.SceneAssetCandidateCopying).
		Updates(map[string]any{"state": domain.SceneAssetCandidateGarbage, "updated_at": time.Now().UTC()}).Error
}
