package usecase

import (
	"devtool/internal/domain"
	"time"

	"github.com/google/uuid"
)

// InsertWorkspaceLibraryItem keeps the agent key and the signed collaboration
// grant as separate checks around the existing insertion writer.
func (s *AgentService) InsertWorkspaceLibraryItem(ctx domain.Context, p domain.Principal, ref domain.SceneRef, in domain.LibraryInsertInput) (domain.LibraryInsertResult, error) {
	var empty domain.LibraryInsertResult
	result, err := s.RunAuditedRemoteOperation(ctx, p, "insert_workspace_library_item", ref, func(ctx domain.Context) (any, error) {
		if s.libraries == nil || ref.WorkspaceID == uuid.Nil || ref.SceneID == uuid.Nil {
			return empty, domain.ErrAgentInput
		}
		key, err := s.key(ctx, p, ref.WorkspaceID, domain.ScopeLibraryInsert)
		if err != nil {
			return empty, err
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
		if !policy.LibrariesEnabled {
			return empty, domain.ErrFeatureDisabled
		}
		grantPrincipal := p
		grantPrincipal.CredentialExpiresAt = time.Now().Add(time.Minute)
		return s.libraries.Insert(ctx, grantPrincipal, ref, in)
	})
	if err != nil {
		return empty, err
	}
	out, ok := result.(domain.LibraryInsertResult)
	if !ok {
		return empty, domain.ErrInvalidLibrary
	}
	return out, nil
}
