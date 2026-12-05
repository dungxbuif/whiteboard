package usecase

import (
	"devtool/internal/domain"
	"github.com/google/uuid"
)

func (s *AgentService) memberManageAuthority(ctx domain.Context, p domain.Principal, workspaceID uuid.UUID) (domain.AgentKey, error) {
	if workspaceID == uuid.Nil {
		return domain.AgentKey{}, domain.ErrAgentInput
	}
	key, err := s.key(ctx, p, workspaceID, domain.ScopeWorkspaceMembersManage)
	if err != nil {
		return domain.AgentKey{}, err
	}
	if len(key.SceneIDs) != 0 {
		return domain.AgentKey{}, domain.ErrAccessDenied
	}
	if err = s.access.RequireOwner(ctx, key.OwnerID, workspaceID); err != nil {
		return domain.AgentKey{}, err
	}
	return key, nil
}

func (s *AgentService) setWorkspaceMemberRole(ctx domain.Context, p domain.Principal, workspaceID, userID uuid.UUID, role domain.WorkspaceRole) (domain.AgentMemberRoleResult, error) {
	out := domain.AgentMemberRoleResult{}
	if userID == uuid.Nil || (role != domain.WorkspaceRoleEditor && role != domain.WorkspaceRoleViewer) {
		return out, domain.ErrAgentInput
	}
	key, err := s.memberManageAuthority(ctx, p, workspaceID)
	if err != nil {
		return out, err
	}
	if err = s.access.SetMember(ctx, key.OwnerID, workspaceID, userID, &role); err != nil {
		return out, err
	}
	return domain.AgentMemberRoleResult{WorkspaceID: workspaceID, UserID: userID, Role: role}, nil
}

func (s *AgentService) removeWorkspaceMember(ctx domain.Context, p domain.Principal, workspaceID, userID uuid.UUID) (domain.AgentMemberRemovalResult, error) {
	out := domain.AgentMemberRemovalResult{}
	if userID == uuid.Nil {
		return out, domain.ErrAgentInput
	}
	key, err := s.memberManageAuthority(ctx, p, workspaceID)
	if err != nil {
		return out, err
	}
	if err = s.access.SetMember(ctx, key.OwnerID, workspaceID, userID, nil); err != nil {
		return out, err
	}
	return domain.AgentMemberRemovalResult{WorkspaceID: workspaceID, UserID: userID, Removed: true}, nil
}
