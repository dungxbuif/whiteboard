package postgres

import (
	"context"
	"fmt"
	"time"

	"devtool/internal/domain"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

type FolderRepository struct {
	db *gorm.DB
}

func NewFolderRepository(db *gorm.DB) *FolderRepository {
	return &FolderRepository{
		db: db,
	}
}

func (r *FolderRepository) FindByID(ctx context.Context, workspaceID uuid.UUID, id uuid.UUID) (*domain.Folder, error) {
	var f domain.Folder
	if err := accessDB(ctx, r.db).First(&f, "workspace_id = ? AND id = ?", workspaceID, id).Error; err != nil {
		return nil, fmt.Errorf("failed to find folder: %w", err)
	}
	return &f, nil
}

func (r *FolderRepository) ListByWorkspace(ctx context.Context, workspaceID uuid.UUID) ([]domain.Folder, error) {
	var folders []domain.Folder
	if err := accessDB(ctx, r.db).Find(&folders, "workspace_id = ?", workspaceID).Error; err != nil {
		return nil, fmt.Errorf("failed to list folders: %w", err)
	}
	return folders, nil
}

func (r *FolderRepository) ListByParent(ctx context.Context, workspaceID uuid.UUID, parentID *uuid.UUID) ([]domain.Folder, error) {
	var folders []domain.Folder
	query := accessDB(ctx, r.db).Where("workspace_id = ?", workspaceID)
	if parentID == nil {
		query = query.Where("parent_id IS NULL")
	} else {
		query = query.Where("parent_id = ?", parentID)
	}

	if err := query.Find(&folders).Error; err != nil {
		return nil, fmt.Errorf("failed to list folders by parent: %w", err)
	}
	return folders, nil
}

func (r *FolderRepository) Save(ctx context.Context, f *domain.Folder) error {
	if err := accessDB(ctx, r.db).Save(f).Error; err != nil {
		return fmt.Errorf("failed to save folder: %w", err)
	}
	return nil
}

func (r *FolderRepository) MaxDepthByPath(ctx context.Context, workspaceID uuid.UUID, pathPrefix string) (int, error) {
	var maxDepth int
	if err := accessDB(ctx, r.db).Model(&domain.Folder{}).
		Where("workspace_id = ? AND path LIKE ?", workspaceID, pathPrefix+"%").
		Select("COALESCE(MAX(depth), 0)").
		Scan(&maxDepth).Error; err != nil {
		return 0, fmt.Errorf("failed to find maximum folder depth: %w", err)
	}
	return maxDepth, nil
}

func (r *FolderRepository) DeleteRecursive(ctx context.Context, workspaceID uuid.UUID, folderID uuid.UUID) error {
	return accessDB(ctx, r.db).Transaction(func(tx *gorm.DB) error {
		var folder domain.Folder
		if err := tx.First(&folder, "workspace_id = ? AND id = ?", workspaceID, folderID).Error; err != nil {
			return err
		}
		stamp := time.Now().UTC().Truncate(time.Microsecond)
		prefix := folder.Path + "%"
		// One timestamp records exactly which live rows this cascade removed.
		if err := tx.Exec(`UPDATE scenes SET deleted_at=? WHERE workspace_id=? AND deleted_at IS NULL AND pending_duplicate=FALSE
			AND folder_id IN (SELECT id FROM folders WHERE workspace_id=? AND path LIKE ?)`, stamp, workspaceID, workspaceID, prefix).Error; err != nil {
			return err
		}
		return tx.Exec(`UPDATE folders SET deleted_at=?,cascade_delete_version=1 WHERE workspace_id=? AND path LIKE ? AND deleted_at IS NULL`, stamp, workspaceID, prefix).Error
	})
}

func (r *FolderRepository) RestoreRecursive(ctx context.Context, workspaceID uuid.UUID, folderID uuid.UUID) error {
	return accessDB(ctx, r.db).Transaction(func(tx *gorm.DB) error {
		var row struct {
			Path                 string
			DeletedAt            *time.Time
			CascadeDeleteVersion int
		}
		if err := tx.Raw("SELECT path,deleted_at,cascade_delete_version FROM folders WHERE workspace_id=? AND id=?", workspaceID, folderID).Scan(&row).Error; err != nil {
			return fmt.Errorf("failed to find deleted folder: %w", err)
		}
		if row.Path == "" {
			return domain.ErrInaccessible
		}
		if row.DeletedAt == nil {
			return nil
		}
		prefix := row.Path + "%"
		if row.CascadeDeleteVersion == 1 {
			if err := tx.Exec("SELECT set_config('whiteboard.safe_folder_restore','1',true)").Error; err != nil {
				return err
			}
		}
		folderQuery := tx.Unscoped().Model(&domain.Folder{}).Where("workspace_id = ? AND path LIKE ?", workspaceID, prefix)
		if row.CascadeDeleteVersion == 1 {
			folderQuery = folderQuery.Where("deleted_at = ? AND cascade_delete_version=1", *row.DeletedAt)
		}
		if err := folderQuery.Update("deleted_at", nil).Error; err != nil {
			return fmt.Errorf("failed to restore folder tree: %w", err)
		}
		folderIDs := tx.Unscoped().Model(&domain.Folder{}).
			Select("id").
			Where("workspace_id = ? AND path LIKE ?", workspaceID, prefix)
		sceneQuery := tx.Unscoped().Model(&domain.Scene{}).Where("workspace_id = ? AND folder_id IN (?) AND pending_duplicate = FALSE", workspaceID, folderIDs)
		if row.CascadeDeleteVersion == 1 {
			sceneQuery = sceneQuery.Where("deleted_at = ?", *row.DeletedAt)
		}
		if err := sceneQuery.Update("deleted_at", nil).Error; err != nil {
			return fmt.Errorf("failed to restore folder scenes: %w", err)
		}
		return nil
	})
}

func (r *FolderRepository) UpdatePathRecursive(ctx context.Context, workspaceID uuid.UUID, oldPathPrefix, newPathPrefix string, depthDelta int) error {
	err := accessDB(ctx, r.db).Model(&domain.Folder{}).
		Where("workspace_id = ? AND path LIKE ?", workspaceID, oldPathPrefix+"%").
		Updates(map[string]interface{}{
			"path":  gorm.Expr("REPLACE(path, ?, ?)", oldPathPrefix, newPathPrefix),
			"depth": gorm.Expr("depth + ?", depthDelta),
		}).
		Error

	if err != nil {
		return fmt.Errorf("failed to update paths recursively: %w", err)
	}
	return nil
}
