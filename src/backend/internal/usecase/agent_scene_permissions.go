package usecase

import (
	"devtool/internal/domain"
	"github.com/google/uuid"
	"slices"
)

func (s *AgentService) scenePermissionAuthority(ctx domain.Context, p domain.Principal, ref domain.SceneRef) (domain.AgentKey, error) {
	if ref.WorkspaceID == uuid.Nil || ref.SceneID == uuid.Nil {
		return domain.AgentKey{}, domain.ErrAgentInput
	}
	key, err := s.key(ctx, p, ref.WorkspaceID, domain.ScopeScenePermissionsManage)
	if err != nil {
		return domain.AgentKey{}, err
	}
	if len(key.SceneIDs) > 0 && !slices.Contains(key.SceneIDs, ref.SceneID) {
		return domain.AgentKey{}, domain.ErrInaccessible
	}
	if err = s.access.RequireOwner(ctx, key.OwnerID, ref.WorkspaceID); err != nil {
		return domain.AgentKey{}, err
	}
	return key, nil
}

func (s *AgentService) listSceneOverrides(ctx domain.Context, p domain.Principal, ref domain.SceneRef, cursor string, limit int) (domain.SceneOverridePage, error) {
	key, err := s.scenePermissionAuthority(ctx, p, ref)
	if err != nil {
		return domain.SceneOverridePage{}, err
	}
	return s.access.ListOverrides(ctx, key.OwnerID, ref, cursor, limit)
}

func (s *AgentService) setSceneOverride(ctx domain.Context, p domain.Principal, ref domain.SceneRef, user uuid.UUID, role *domain.WorkspaceRole) (domain.AgentSceneOverrideResult, error) {
	if user == uuid.Nil || (role != nil && *role != domain.WorkspaceRoleEditor && *role != domain.WorkspaceRoleViewer) {
		return domain.AgentSceneOverrideResult{}, domain.ErrAgentInput
	}
	key, err := s.scenePermissionAuthority(ctx, p, ref)
	if err != nil {
		return domain.AgentSceneOverrideResult{}, err
	}
	if err = s.access.SetOverride(ctx, key.OwnerID, ref, user, role); err != nil {
		return domain.AgentSceneOverrideResult{}, err
	}
	return domain.AgentSceneOverrideResult{WorkspaceID: ref.WorkspaceID, SceneID: ref.SceneID, UserID: user, Role: role}, nil
}
