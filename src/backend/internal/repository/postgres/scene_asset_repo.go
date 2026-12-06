package postgres

import (
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"devtool/internal/domain"
)

type sceneAssetRepository struct {
	db *gorm.DB
}

func NewSceneAssetRepository(db *gorm.DB) domain.SceneAssetRepository {
	return &sceneAssetRepository{db: db}
}

func (r *sceneAssetRepository) Create(ctx domain.Context, asset *domain.SceneAsset) error {
	return accessDB(ctx, r.db).Create(asset).Error
}

func (r *sceneAssetRepository) GetByFileIDs(ctx domain.Context, workspaceID, sceneID uuid.UUID, fileIDs []string) ([]domain.SceneAsset, error) {
	var assets []domain.SceneAsset
	err := accessDB(ctx, r.db).
		Where("workspace_id = ? AND scene_id = ? AND file_id IN ? AND deleted_at IS NULL", workspaceID, sceneID, fileIDs).
		Find(&assets).Error
	if err != nil {
		return nil, err
	}
	return assets, nil
}

func (r *sceneAssetRepository) UpdatePresignedURL(ctx domain.Context, id uuid.UUID, url string, expiresAt time.Time) error {
	return accessDB(ctx, r.db).
		Model(&domain.SceneAsset{}).
		Where("id = ?", id).
		Updates(map[string]interface{}{
			"presigned_url":  url,
			"url_expires_at": expiresAt,
		}).Error
}

func assetConflictOnUnique(err error) error {
	var pg *pgconn.PgError
	if errors.As(err, &pg) && pg.Code == "23505" {
		return domain.ErrAssetConflict
	}
	return err
}

func (r *sceneAssetRepository) CreateUploadAttempt(ctx domain.Context, asset domain.SceneAsset, attempt domain.SceneAssetUploadAttempt) error {
	err := accessDB(ctx, r.db).Transaction(func(tx *gorm.DB) error {
		var current domain.SceneAsset
		err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", asset.ID).First(&current).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			if asset.ObjectState != domain.SceneAssetStaging {
				return domain.ErrAssetConflict
			}
			if err = tx.Create(&asset).Error; err != nil {
				return err
			}
		} else if err != nil {
			return err
		} else {
			if current.WorkspaceID != attempt.WorkspaceID || current.SceneID == nil || *current.SceneID != attempt.SceneID ||
				current.FileID == nil || *current.FileID != attempt.FileID || current.DeletedAt != nil ||
				current.AssetKind != domain.SceneAssetKindExcalidrawFile ||
				current.MimeType != attempt.ExpectedMimeType || current.ByteSize != attempt.ExpectedByteSize ||
				current.ObjectState != domain.SceneAssetStaging && current.ObjectState != domain.SceneAssetLegacy {
				return domain.ErrAssetConflict
			}
			if current.ObjectState == domain.SceneAssetLegacy {
				var pins int64
				if err = tx.Table("version_assets").Where("asset_id = ?", asset.ID).Count(&pins).Error; err != nil {
					return err
				}
				if pins > 0 {
					return domain.ErrAssetConflict
				}
			}
		}
		return tx.Create(&attempt).Error
	})
	return assetConflictOnUnique(err)
}

func (r *sceneAssetRepository) FindUploadAttempt(ctx domain.Context, ref domain.SceneRef, principal domain.Principal, id uuid.UUID) (domain.SceneAssetUploadAttempt, domain.SceneAsset, error) {
	var attempt domain.SceneAssetUploadAttempt
	var asset domain.SceneAsset
	err := accessDB(ctx, r.db).Where("id = ? AND workspace_id = ? AND scene_id = ? AND principal_type = ? AND principal_id = ?", id, ref.WorkspaceID, ref.SceneID, principal.Kind, principal.ID).First(&attempt).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return attempt, asset, domain.ErrInaccessible
	}
	if err != nil {
		return attempt, asset, err
	}
	err = accessDB(ctx, r.db).Where("id = ? AND workspace_id = ? AND scene_id = ? AND file_id = ?", attempt.AssetID, ref.WorkspaceID, ref.SceneID, attempt.FileID).First(&asset).Error
	if errors.Is(err, gorm.ErrRecordNotFound) || asset.DeletedAt != nil {
		return attempt, asset, domain.ErrInaccessible
	}
	return attempt, asset, err
}

func (r *sceneAssetRepository) PublishUploadAttempt(ctx domain.Context, requested domain.SceneAssetUploadAttempt, candidate domain.SceneAssetCopyCandidate, digest string, width, height int, verifiedAt time.Time) (domain.SceneAsset, error) {
	var published domain.SceneAsset
	err := accessDB(ctx, r.db).Transaction(func(tx *gorm.DB) error {
		var attempt domain.SceneAssetUploadAttempt
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND workspace_id = ? AND scene_id = ? AND asset_id = ? AND principal_type = ? AND principal_id = ?", requested.ID, requested.WorkspaceID, requested.SceneID, requested.AssetID, requested.PrincipalType, requested.PrincipalID).First(&attempt).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return domain.ErrInaccessible
			}
			return err
		}
		if attempt.Status == domain.SceneAssetReady {
			return tx.Where("id = ? AND object_state = ?", attempt.AssetID, domain.SceneAssetReady).First(&published).Error
		}
		if attempt.Status != domain.SceneAssetStaging && attempt.Status != domain.SceneAssetRepair {
			return domain.ErrAssetConflict
		}
		if attempt.ActiveCandidateID == nil || *attempt.ActiveCandidateID != candidate.ID || attempt.StagingRetiredAt != nil {
			return domain.ErrAssetConflict
		}
		var currentCandidate domain.SceneAssetCopyCandidate
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=? AND attempt_id=? AND state=? AND storage_bucket=? AND storage_key=?", candidate.ID, attempt.ID, domain.SceneAssetCandidateCopying, candidate.StorageBucket, candidate.StorageKey).First(&currentCandidate).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return domain.ErrAssetConflict
			}
			return err
		}
		if attempt.StagingKey != requested.StagingKey || attempt.ExpectedByteSize != requested.ExpectedByteSize || attempt.ExpectedMimeType != requested.ExpectedMimeType {
			return domain.ErrAssetConflict
		}
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND workspace_id = ? AND scene_id = ?", attempt.AssetID, attempt.WorkspaceID, attempt.SceneID).First(&published).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return domain.ErrInaccessible
			}
			return err
		}
		if published.DeletedAt != nil || published.FileID == nil || *published.FileID != attempt.FileID ||
			published.ObjectState != domain.SceneAssetStaging && published.ObjectState != domain.SceneAssetLegacy {
			return domain.ErrAssetConflict
		}
		if published.ObjectState == domain.SceneAssetLegacy {
			var pins int64
			if err := tx.Table("version_assets").Where("asset_id = ?", published.ID).Count(&pins).Error; err != nil {
				return err
			}
			if pins > 0 {
				return domain.ErrAssetConflict
			}
		}
		if published.SHA256 != nil && *published.SHA256 != digest || attempt.ExpectedSHA256 != nil && *attempt.ExpectedSHA256 != digest {
			return domain.ErrAssetConflict
		}
		if published.Width != nil && *published.Width != width || published.Height != nil && *published.Height != height {
			return domain.ErrAssetConflict
		}
		if err := tx.Model(&domain.SceneAsset{}).Where("id = ?", published.ID).Updates(map[string]any{
			"storage_key": candidate.StorageKey, "object_state": domain.SceneAssetReady, "object_sha256": digest,
			"verified_at": verifiedAt, "sha256": digest, "width": width, "height": height,
			"presigned_url": nil, "url_expires_at": nil,
		}).Error; err != nil {
			return err
		}
		if err := tx.Model(&domain.SceneAssetUploadAttempt{}).Where("id = ?", attempt.ID).Updates(map[string]any{
			"status": domain.SceneAssetReady, "object_sha256": digest, "verified_at": verifiedAt,
		}).Error; err != nil {
			return err
		}
		if err := tx.Model(&domain.SceneAssetCopyCandidate{}).Where("id=? AND state=?", candidate.ID, domain.SceneAssetCandidateCopying).Update("state", domain.SceneAssetCandidatePublished).Error; err != nil {
			return err
		}
		published.StorageKey = candidate.StorageKey
		published.ObjectState = domain.SceneAssetReady
		published.ObjectSHA256 = &digest
		published.VerifiedAt = &verifiedAt
		published.SHA256 = &digest
		published.Width, published.Height = &width, &height
		return nil
	})
	return published, assetConflictOnUnique(err)
}

func (r *sceneAssetRepository) MarkUploadAttemptRepair(ctx domain.Context, id uuid.UUID) error {
	return accessDB(ctx, r.db).Model(&domain.SceneAssetUploadAttempt{}).
		Where("id = ? AND status = ?", id, domain.SceneAssetStaging).
		Update("status", domain.SceneAssetRepair).Error
}
