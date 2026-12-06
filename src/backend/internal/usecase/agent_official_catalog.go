package usecase

import (
	"devtool/internal/domain"
	"unicode/utf8"

	"github.com/google/uuid"
)

func (s *AgentService) catalogAuthority(ctx domain.Context, p domain.Principal, workspaceID uuid.UUID, scope string) (domain.AgentKey, error) {
	if s.libraries == nil || workspaceID == uuid.Nil {
		return domain.AgentKey{}, domain.ErrAccessDenied
	}
	key, err := s.key(ctx, p, workspaceID, scope)
	if err != nil {
		return key, err
	}
	if len(key.SceneIDs) != 0 {
		return key, domain.ErrAccessDenied
	}
	if err = s.access.RequireOwner(ctx, key.OwnerID, workspaceID); err != nil {
		return key, err
	}
	policyRepo, ok := s.repo.(domain.AgentWorkspacePolicyRepository)
	if !ok {
		return key, domain.ErrAccessDenied
	}
	policy, err := policyRepo.WorkspacePolicy(ctx, workspaceID)
	if err != nil {
		return key, err
	}
	if !policy.LibrariesEnabled {
		return key, domain.ErrFeatureDisabled
	}
	return key, nil
}

func (s *AgentService) ListCatalogLibraryItems(ctx domain.Context, p domain.Principal, w uuid.UUID, offset, limit int) (domain.LibraryCatalog, error) {
	return auditedAgentResult(s, ctx, p, "list_catalog_library_items", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.LibraryCatalog, error) {
		if _, err := s.catalogAuthority(ctx, p, w, domain.ScopeLibraryRead); err != nil {
			return domain.LibraryCatalog{}, err
		}
		catalog, err := loadOfficialCatalog()
		if err != nil {
			return catalog, err
		}
		if offset < 0 || offset > 10000 || limit < 1 || limit > officialCatalogPageLimit {
			return domain.LibraryCatalog{}, domain.ErrAgentInput
		}
		total := len(catalog.Items)
		start := min(offset, total)
		end := min(start+limit, total)
		catalog.Items = append([]domain.CatalogItem{}, catalog.Items[start:end]...)
		if end < total {
			catalog.NextOffset = &end
		}
		return catalog, nil
	})
}

func (s *AgentService) ListWorkspaceLibraries(ctx domain.Context, p domain.Principal, w uuid.UUID, q string, limit int) (domain.LibraryPage, error) {
	return auditedAgentResult(s, ctx, p, "list_workspace_libraries", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.LibraryPage, error) {
		if _, err := s.catalogAuthority(ctx, p, w, domain.ScopeLibraryRead); err != nil {
			return domain.LibraryPage{}, err
		}
		if limit < 1 || limit > 50 || utf8.RuneCountInString(q) > 100 {
			return domain.LibraryPage{}, domain.ErrAgentInput
		}
		items, err := s.libraries.repo.List(ctx, w, q, limit)
		return domain.LibraryPage{Items: items}, err
	})
}

func (s *AgentService) InstallCatalogLibraryItem(ctx domain.Context, p domain.Principal, w uuid.UUID, in domain.CatalogInstallInput) (domain.CatalogInstallResult, error) {
	return auditedAgentResult(s, ctx, p, "install_catalog_library_item", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.CatalogInstallResult, error) {
		key, err := s.catalogAuthority(ctx, p, w, domain.ScopeLibraryManage)
		if err != nil {
			return domain.CatalogInstallResult{}, err
		}
		if catalogInputValidator.Struct(in) != nil || in.RequestID == uuid.Nil {
			return domain.CatalogInstallResult{}, domain.ErrAgentInput
		}
		content, err := officialCatalogContent(in.CatalogID, in.NativeItemID)
		if err != nil {
			return domain.CatalogInstallResult{}, err
		}
		catalog, err := loadOfficialCatalog()
		if err != nil {
			return domain.CatalogInstallResult{}, err
		}
		var selected domain.CatalogItem
		for _, candidate := range catalog.Items {
			if candidate.NativeItemID == in.NativeItemID {
				selected = candidate
				break
			}
		}
		repo, ok := s.libraries.repo.(domain.CatalogInstallRepository)
		if !ok {
			return domain.CatalogInstallResult{}, domain.ErrAccessDenied
		}
		item := domain.LibraryItem{ID: uuid.New(), WorkspaceID: w, OwnerID: key.OwnerID, Name: selected.Name, CurrentRevision: 1}
		revision := domain.LibraryRevision{LibraryItemID: item.ID, WorkspaceID: w, Revision: 1, Content: content, ContentHash: selected.OutputSha256, ByteSize: int64(len(content))}
		provenance := domain.CatalogProvenance{WorkspaceID: w, LibraryItemID: item.ID, Revision: 1, CatalogID: catalog.CatalogID, NativeItemID: selected.NativeItemID, SourcePath: catalog.SourcePath, SourceRevision: catalog.SourceRevision, SourceSha256: catalog.SourceSha256, OutputSha256: selected.OutputSha256, AdapterVersion: catalog.AdapterVersion, License: catalog.License, Author: catalog.Author, PrincipalKind: p.Kind, PrincipalID: p.ID}
		return repo.InstallCatalog(ctx, p, in.RequestID, item, revision, provenance)
	})
}
