package postgres

import (
	"devtool/internal/domain"
	"github.com/google/uuid"
	"time"
)

type agentCollectionRow struct {
	ID          uuid.UUID
	WorkspaceID uuid.UUID
	Name        string
	Revision    int64
	SceneCount  int
	CreatedAt   time.Time
	UpdatedAt   time.Time
}

func collectionProjection(row agentCollectionRow) domain.AgentCollection {
	return domain.AgentCollection{ID: row.ID, WorkspaceID: row.WorkspaceID, Name: row.Name,
		Revision: row.Revision, SceneCount: row.SceneCount, CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt}
}

func (r *AgentRepository) WorkspaceCollections(ctx domain.Context, workspaceID, cursor uuid.UUID, limit int) ([]domain.AgentCollection, error) {
	if limit < 1 || limit > 51 {
		return nil, domain.ErrAgentInput
	}
	var rows []agentCollectionRow
	err := r.dbFor(ctx).Raw(`SELECT c.id,c.workspace_id,c.name,c.revision,c.created_at,c.updated_at,
		(SELECT count(*) FROM collection_scenes cs JOIN scenes s ON s.workspace_id=cs.workspace_id AND s.id=cs.scene_id
		 WHERE cs.workspace_id=c.workspace_id AND cs.collection_id=c.id AND s.deleted_at IS NULL AND s.pending_duplicate=false) AS scene_count
		FROM collections c WHERE c.workspace_id=? AND c.visibility='workspace' AND c.id>? ORDER BY c.id LIMIT ?`, workspaceID, cursor, limit).Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	out := make([]domain.AgentCollection, len(rows))
	for i, row := range rows {
		out[i] = collectionProjection(row)
	}
	return out, nil
}

func (r *AgentRepository) WorkspaceCollection(ctx domain.Context, workspaceID, id uuid.UUID) (domain.AgentCollectionDetail, error) {
	var row agentCollectionRow
	q := r.dbFor(ctx).Raw(`SELECT c.id,c.workspace_id,c.name,c.revision,c.created_at,c.updated_at,
		(SELECT count(*) FROM collection_scenes cs JOIN scenes s ON s.workspace_id=cs.workspace_id AND s.id=cs.scene_id
		 WHERE cs.workspace_id=c.workspace_id AND cs.collection_id=c.id AND s.deleted_at IS NULL AND s.pending_duplicate=false) AS scene_count
		FROM collections c WHERE c.workspace_id=? AND c.id=? AND c.visibility='workspace'`, workspaceID, id).Scan(&row)
	if q.Error != nil {
		return domain.AgentCollectionDetail{}, q.Error
	}
	if q.RowsAffected == 0 {
		return domain.AgentCollectionDetail{}, domain.ErrInaccessible
	}
	if row.SceneCount > 100 {
		return domain.AgentCollectionDetail{}, domain.ErrAgentProjection
	}
	var scenes []struct {
		ID        uuid.UUID
		PublicID  *string
		Title     string
		Position  int
		UpdatedAt time.Time
	}
	err := r.dbFor(ctx).Raw(`SELECT s.id,s.public_id,s.title,cs.position,s.updated_at
		FROM collection_scenes cs JOIN scenes s ON s.workspace_id=cs.workspace_id AND s.id=cs.scene_id
		WHERE cs.workspace_id=? AND cs.collection_id=? AND s.deleted_at IS NULL AND s.pending_duplicate=false
		ORDER BY cs.position,s.id LIMIT 101`, workspaceID, id).Scan(&scenes).Error
	if err != nil {
		return domain.AgentCollectionDetail{}, err
	}
	if len(scenes) > 100 {
		return domain.AgentCollectionDetail{}, domain.ErrAgentProjection
	}
	out := domain.AgentCollectionDetail{AgentCollection: collectionProjection(row), Scenes: make([]domain.CollectionScene, len(scenes))}
	for i, scene := range scenes {
		out.Scenes[i] = domain.CollectionScene{ID: scene.ID, Title: scene.Title, Position: scene.Position, UpdatedAt: scene.UpdatedAt}
		if scene.PublicID != nil {
			out.Scenes[i].PublicID = *scene.PublicID
		}
	}
	return out, nil
}

func (r *AgentRepository) AvailableCollectionScene(ctx domain.Context, ref domain.SceneRef) error {
	var count int64
	err := r.dbFor(ctx).Raw(`SELECT count(*) FROM scenes WHERE workspace_id=? AND id=? AND deleted_at IS NULL AND pending_duplicate=false`, ref.WorkspaceID, ref.SceneID).Scan(&count).Error
	if err != nil {
		return err
	}
	if count != 1 {
		return domain.ErrInaccessible
	}
	return nil
}
