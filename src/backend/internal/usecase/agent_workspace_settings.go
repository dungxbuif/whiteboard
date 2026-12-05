package usecase

import (
	"devtool/internal/domain"

	"github.com/google/uuid"
)

func (s *AgentService) workspaceSettingsAuthority(ctx domain.Context, p domain.Principal, workspaceID uuid.UUID) (domain.AgentKey, error) {
	if workspaceID == uuid.Nil {
		return domain.AgentKey{}, domain.ErrAgentInput
	}
	key, err := s.key(ctx, p, workspaceID, domain.ScopeWorkspaceSettingsManage)
	if err != nil {
		return domain.AgentKey{}, err
	}
	if len(key.SceneIDs) != 0 {
		return domain.AgentKey{}, domain.ErrAccessDenied
	}
	if err := s.access.RequireOwner(ctx, key.OwnerID, workspaceID); err != nil {
		return domain.AgentKey{}, err
	}
	return key, nil
}

func (s *AgentService) renameWorkspace(ctx domain.Context, p domain.Principal, workspaceID uuid.UUID, name string) (domain.AgentWorkspace, error) {
	if s.workspace == nil {
		return domain.AgentWorkspace{}, domain.ErrAccessDenied
	}
	key, err := s.workspaceSettingsAuthority(ctx, p, workspaceID)
	if err != nil {
		return domain.AgentWorkspace{}, err
	}
	updated, err := s.workspace.UpdateName(ctx, key.OwnerID, workspaceID, name)
	if err != nil {
		return domain.AgentWorkspace{}, err
	}
	return domain.AgentWorkspace{ID: updated.ID, Name: updated.Name}, nil
}

func (s *AgentService) updateWorkspacePolicy(ctx domain.Context, p domain.Principal, workspaceID, requestID uuid.UUID, expectedRevision int64, patch domain.WorkspaceFeaturePolicyPatch) (domain.WorkspaceFeaturePolicy, error) {
	if s.features == nil {
		return domain.WorkspaceFeaturePolicy{}, domain.ErrAccessDenied
	}
	key, err := s.workspaceSettingsAuthority(ctx, p, workspaceID)
	if err != nil {
		return domain.WorkspaceFeaturePolicy{}, err
	}
	return s.features.updatePolicyForAgent(ctx, p, key.OwnerID, workspaceID, expectedRevision, requestID, patch)
}
