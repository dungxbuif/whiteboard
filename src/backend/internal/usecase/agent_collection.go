package usecase

import (
	"devtool/internal/domain"
	"github.com/google/uuid"
)

func (s *AgentService) collectionRead(ctx domain.Context, p domain.Principal, workspaceID uuid.UUID, fn func(domain.Context, domain.AgentCollectionRepository) error) error {
	repo, ok := s.repo.(domain.AgentCollectionRepository)
	policyRepo, policyOK := s.repo.(domain.AgentWorkspacePolicyRepository)
	if !ok || !policyOK || workspaceID == uuid.Nil {
		return domain.ErrInaccessible
	}
	return s.access.WithWorkspaceLock(ctx, workspaceID, uuid.Nil, func(locked domain.Context) error {
		key, err := s.key(locked, p, workspaceID, domain.ScopeCollectionRead)
		if err != nil {
			return err
		}
		if len(key.SceneIDs) != 0 {
			return domain.ErrAccessDenied
		}
		if err := s.access.RequireOwner(locked, key.OwnerID, workspaceID); err != nil {
			return err
		}
		policy, err := policyRepo.WorkspacePolicy(locked, workspaceID)
		if err != nil {
			return err
		}
		if !policy.CollectionsEnabled {
			return domain.ErrFeatureDisabled
		}
		return fn(locked, repo)
	})
}

func (s *AgentService) listCollections(ctx domain.Context, p domain.Principal, workspaceID uuid.UUID, cursor string, limit int) (domain.AgentPage[domain.AgentCollection], error) {
	page := domain.AgentPage[domain.AgentCollection]{Items: []domain.AgentCollection{}}
	id, err := agentCursor(cursor)
	if err != nil || limit < 1 || limit > 50 {
		return page, domain.ErrAgentInput
	}
	err = s.collectionRead(ctx, p, workspaceID, func(locked domain.Context, repo domain.AgentCollectionRepository) error {
		rows, err := repo.WorkspaceCollections(locked, workspaceID, id, limit+1)
		if err != nil {
			return err
		}
		if len(rows) > limit {
			page.NextCursor = rows[limit-1].ID.String()
			rows = rows[:limit]
		}
		page.Items = rows
		return nil
	})
	return page, err
}

func (s *AgentService) getCollection(ctx domain.Context, p domain.Principal, workspaceID, id uuid.UUID) (domain.AgentCollectionDetail, error) {
	var out domain.AgentCollectionDetail
	if id == uuid.Nil {
		return out, domain.ErrAgentInput
	}
	err := s.collectionRead(ctx, p, workspaceID, func(locked domain.Context, repo domain.AgentCollectionRepository) error {
		var err error
		out, err = repo.WorkspaceCollection(locked, workspaceID, id)
		return err
	})
	return out, err
}
