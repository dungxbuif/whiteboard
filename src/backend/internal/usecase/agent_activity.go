package usecase

import (
	"devtool/internal/domain"
	"github.com/google/uuid"
	"slices"
)

const maxAgentActivityCursorBytes = 512

func (s *AgentService) ListWorkspaceActivity(ctx domain.Context, p domain.Principal, workspaceID uuid.UUID, cursor string, limit int) (domain.ActivityPage, error) {
	return s.listFeatureActivity(ctx, p, domain.SceneRef{WorkspaceID: workspaceID}, nil, "list_workspace_activity", cursor, limit)
}

func (s *AgentService) ListSceneFeatureActivity(ctx domain.Context, p domain.Principal, ref domain.SceneRef, cursor string, limit int) (domain.ActivityPage, error) {
	return s.listFeatureActivity(ctx, p, ref, &ref.SceneID, "list_scene_feature_activity", cursor, limit)
}

func (s *AgentService) listFeatureActivity(ctx domain.Context, p domain.Principal, ref domain.SceneRef, sceneID *uuid.UUID, tool, cursor string, limit int) (domain.ActivityPage, error) {
	return auditedAgentResult(s, ctx, p, tool, ref, func(ctx domain.Context) (domain.ActivityPage, error) {
		empty := domain.ActivityPage{Items: []domain.ActivityItem{}}
		if ref.WorkspaceID == uuid.Nil || sceneID != nil && *sceneID == uuid.Nil || limit < 1 || limit > maxActivityPageSize || len(cursor) > maxAgentActivityCursorBytes {
			return empty, domain.ErrAgentInput
		}
		decoded, err := decodeActivityCursor(cursor)
		if err != nil {
			return empty, domain.ErrAgentInput
		}
		if s.activity == nil || s.activity.repo == nil {
			return empty, domain.ErrAccessDenied
		}
		key, err := s.key(ctx, p, ref.WorkspaceID, domain.ScopeActivityRead)
		if err != nil {
			return empty, err
		}
		if len(key.SceneIDs) > 0 && (sceneID == nil || !slices.Contains(key.SceneIDs, *sceneID)) {
			return empty, domain.ErrInaccessible
		}
		if err = s.access.RequireOwner(ctx, key.OwnerID, ref.WorkspaceID); err != nil {
			return empty, err
		}
		policyRepo, ok := s.repo.(domain.AgentWorkspacePolicyRepository)
		if !ok {
			return empty, domain.ErrAccessDenied
		}
		policy, err := policyRepo.WorkspacePolicy(ctx, ref.WorkspaceID)
		if err != nil {
			return empty, err
		}
		if !policy.ActivityEnabled {
			return empty, domain.ErrFeatureDisabled
		}
		if sceneID != nil {
			checker, ok := s.access.(domain.AgentScopeRepository)
			if !ok {
				return empty, domain.ErrAccessDenied
			}
			if err = checker.RequireAgentScope(ctx, p, ref, domain.ScopeActivityRead); err != nil {
				return empty, err
			}
		}
		return s.activity.listVisible(ctx, key.OwnerID, ref.WorkspaceID, sceneID, true, decoded, limit)
	})
}
