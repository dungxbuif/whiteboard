package usecase

import (
	"errors"

	"devtool/internal/domain"

	"github.com/google/uuid"
)

func (s *AgentService) inviteAuthority(ctx domain.Context, p domain.Principal, w uuid.UUID) (domain.AgentKey, error) {
	if w == uuid.Nil || s.invitations == nil {
		return domain.AgentKey{}, domain.ErrAgentInput
	}
	key, err := s.key(ctx, p, w, domain.ScopeWorkspaceInvitesManage)
	if err != nil {
		return domain.AgentKey{}, err
	}
	if len(key.SceneIDs) != 0 {
		return domain.AgentKey{}, domain.ErrAccessDenied
	}
	if err = s.access.RequireOwner(ctx, key.OwnerID, w); err != nil {
		return domain.AgentKey{}, err
	}
	return key, nil
}

func (s *AgentService) listInvites(ctx domain.Context, p domain.Principal, w uuid.UUID, cursor string, limit int) (domain.AgentPage[domain.Invitation], error) {
	out := domain.AgentPage[domain.Invitation]{Items: []domain.Invitation{}}
	c, err := agentCursor(cursor)
	if err != nil || limit < 1 || limit > 50 {
		return out, domain.ErrAgentInput
	}
	if _, err = s.inviteAuthority(ctx, p, w); err != nil {
		return out, err
	}
	repo, ok := s.repo.(domain.AgentInvitationRepository)
	if !ok {
		return out, domain.ErrInaccessible
	}
	rows, err := repo.PendingInvitations(ctx, w, c, limit+1)
	if err != nil {
		return out, err
	}
	if len(rows) > limit {
		out.NextCursor = rows[limit-1].ID.String()
		rows = rows[:limit]
	}
	out.Items = rows
	return out, nil
}

func (s *AgentService) createEmailInvite(ctx domain.Context, p domain.Principal, w uuid.UUID, email string, role domain.WorkspaceRole) (domain.InviteResult, error) {
	key, err := s.inviteAuthority(ctx, p, w)
	if err != nil {
		return domain.InviteResult{}, err
	}
	result, err := s.invitations.CreateInvitation(ctx, key.OwnerID, w, email, role)
	if errors.Is(err, domain.ErrInvitationInput) {
		return domain.InviteResult{}, domain.ErrAgentInput
	}
	return result, err
}

func (s *AgentService) revokeInvite(ctx domain.Context, p domain.Principal, w, id uuid.UUID) (domain.AgentInvitationRevocation, error) {
	if id == uuid.Nil {
		return domain.AgentInvitationRevocation{}, domain.ErrAgentInput
	}
	key, err := s.inviteAuthority(ctx, p, w)
	if err != nil {
		return domain.AgentInvitationRevocation{}, err
	}
	if err = s.invitations.RevokeInvitation(ctx, key.OwnerID, w, id); err != nil {
		if errors.Is(err, domain.ErrInvitationInvalid) {
			return domain.AgentInvitationRevocation{}, domain.ErrInaccessible
		}
		return domain.AgentInvitationRevocation{}, err
	}
	return domain.AgentInvitationRevocation{WorkspaceID: w, InviteID: id, Revoked: true}, nil
}
