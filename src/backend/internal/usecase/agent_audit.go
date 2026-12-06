package usecase

import (
	"context"
	"devtool/internal/domain"
	"errors"
	"github.com/google/uuid"
	"slices"
	"time"
)

var agentAuditTools = []string{"list_workspace_activity", "list_scene_feature_activity", "request_image_upload", "finalize_image_upload", "rename_workspace", "update_workspace_policy", "list_scene_overrides", "set_scene_override", "list_invites", "create_email_invite", "revoke_invite", "set_member_role", "remove_member", "list_workspace_members", "list_share_links", "create_share_link", "revoke_share_link", "list_workspaces", "get_workspace", "get_workspace_policy", "list_collections", "get_collection", "create_collection", "update_collection", "delete_collection", "add_scene_to_collection", "remove_scene_from_collection", "reorder_collection_scenes", "duplicate_scene", "list_folders", "create_folder", "rename_folder", "move_folder", "set_folder_star", "list_trashed_folders", "trash_folder", "restore_folder", "list_scenes", "search_scenes", "search_scene_content", "list_trashed_scenes", "get_scene", "create_scene", "move_scene", "rename_scene", "set_scene_star", "trash_scene", "restore_scene", "list_scene_versions", "get_scene_version", "get_scene_version_asset", "diff_scene_version", "create_scene_version", "update_scene_version", "restore_scene_version", "list_comment_threads", "get_comment_thread", "create_comment_thread", "reply_comment_thread", "edit_comment_message", "delete_comment_message", "set_comment_thread_resolved", "generate_diagram", "add_elements", "patch_elements", "delete_elements", "create_chart", "create_table", "reorder_presentation", "set_canvas_settings", "reorder_elements", "move_element", "get_scene_activity", "list_diagram_types", "get_diagram_template", "validate_diagram", "compile_mermaid", "export_scene", "check_layout"}

func agentAuditOutcome(err error) (string, string) {
	var remote *domain.AgentCollabError
	switch {
	case err == nil:
		return "success", ""
	case errors.As(err, &remote):
		switch remote.Code {
		case "INVALID_INPUT", "INVALID_UPDATE", "PROJECTION_TOO_LARGE", "CONFLICT", "REQUEST_ID_REUSED", "GENERATED_CONTENT_MODIFIED":
			return "invalid", remote.Code
		case "FORBIDDEN", "UNAUTHENTICATED", "STALE_AUTHORITY", "FEATURE_DISABLED":
			return "denied", remote.Code
		case "SEARCH_OVERLOADED":
			return "failure", remote.Code
		default:
			return "failure", "OPERATION_UNAVAILABLE"
		}
	case errors.Is(err, domain.ErrAccessDenied), errors.Is(err, domain.ErrOwnerProtected):
		return "denied", "ACCESS_DENIED"
	case errors.Is(err, domain.ErrAgentCredential), errors.Is(err, domain.ErrInvalidSceneSession):
		return "denied", "UNAUTHENTICATED"
	case errors.Is(err, domain.ErrInaccessible):
		return "denied", "NOT_FOUND"
	case errors.Is(err, domain.ErrInvalidCapability), errors.Is(err, domain.ErrAgentInput), errors.Is(err, domain.ErrInvitationInput), errors.Is(err, domain.ErrInvalidShareInput):
		return "invalid", "INVALID_INPUT"
	case errors.Is(err, domain.ErrInvalidWorkspaceName), errors.Is(err, domain.ErrInvalidFeatureInput):
		return "invalid", "INVALID_INPUT"
	case errors.Is(err, domain.ErrInvalidCommentInput):
		return "invalid", "INVALID_INPUT"
	case errors.Is(err, domain.ErrRequestIDReused):
		return "invalid", "REQUEST_ID_REUSED"
	case errors.Is(err, domain.ErrAssetConflict):
		return "invalid", "ASSET_CONFLICT"
	case errors.Is(err, domain.ErrRevisionConflict):
		return "invalid", "REVISION_CONFLICT"
	case errors.Is(err, domain.ErrCollectionNameConflict):
		return "invalid", "COLLECTION_NAME_CONFLICT"
	case errors.Is(err, domain.ErrInvalidLibrary):
		return "invalid", "INVALID_LIBRARY"
	case errors.Is(err, domain.ErrLibraryNameConflict):
		return "invalid", "LIBRARY_NAME_CONFLICT"
	case errors.Is(err, domain.ErrCommentRateLimited):
		return "denied", "RATE_LIMITED"
	case errors.Is(err, domain.ErrFeatureDisabled):
		return "denied", "FEATURE_DISABLED"
	case errors.Is(err, domain.ErrAgentProjection):
		return "invalid", "PROJECTION_TOO_LARGE"
	case errors.Is(err, domain.ErrAgentDuplicateInProgress):
		return "denied", "DUPLICATE_IN_PROGRESS"
	case errors.Is(err, domain.ErrAgentDuplicateRepair):
		return "failure", "DUPLICATE_REPAIR_REQUIRED"
	case errors.Is(err, domain.ErrInvalidVersionInput):
		return "invalid", "INVALID_INPUT"
	default:
		return "failure", "OPERATION_UNAVAILABLE"
	}
}

// RunAuditedOperation is a trusted server-side boundary, not an audit ingestion
// API. The principal must come from credential verification. Metadata never
// authorizes the callback; it must perform its normal current scope checks.
// D3 can reuse this for its Go-side operations while retaining B2 receipts.
func (s *AgentService) RunAuditedOperation(ctx domain.Context, p domain.Principal, tool string, ref domain.SceneRef, operation func(domain.Context) (any, error)) (any, error) {
	return s.runAuditedOperation(ctx, p, tool, ref, operation, true)
}

// RunAuditedRemoteOperation records the actual remote result without holding a
// workspace lock across HTTP. Node's receipt remains the durable write authority.
func (s *AgentService) RunAuditedRemoteOperation(ctx domain.Context, p domain.Principal, tool string, ref domain.SceneRef, operation func(domain.Context) (any, error)) (any, error) {
	return s.runAuditedOperation(ctx, p, tool, ref, operation, false)
}
func (s *AgentService) runAuditedOperation(ctx domain.Context, p domain.Principal, tool string, ref domain.SceneRef, operation func(domain.Context) (any, error), atomic bool) (any, error) {
	started := time.Now()
	repo, ok := s.repo.(domain.AgentAuditRepository)
	if !ok {
		return nil, domain.ErrAgentAuditUnavailable
	}
	id, e := uuid.Parse(p.GrantID)
	if e != nil || p.Kind != domain.PrincipalAgent || p.UserID != nil || p.ID != "agent:"+id.String() {
		return nil, domain.ErrAgentCredential
	}
	if !slices.Contains(agentAuditTools, tool) && !slices.Contains([]string{"list_catalog_library_items", "install_catalog_library_item", "list_workspace_libraries", "insert_workspace_library_item"}, tool) {
		return nil, domain.ErrAgentInput
	}
	key, e := repo.FindAuditKey(ctx, id)
	if e != nil {
		return nil, e
	}
	correlation, ok := ctx.Value(domain.AgentAuditCorrelationKey{}).(uuid.UUID)
	if !ok || correlation == uuid.Nil {
		correlation = uuid.New()
	}
	event := domain.AgentOperationAudit{ID: uuid.New(), CorrelationID: correlation, KeyID: key.ID, PrincipalID: p.ID, WorkspaceID: key.WorkspaceID, Tool: tool, Scope: agentAuditScope(tool), Provenance: "go_operation"}
	if ref.WorkspaceID != uuid.Nil {
		event.RequestedWorkspaceID = &ref.WorkspaceID
	}
	if ref.SceneID != uuid.Nil {
		event.SceneID = &ref.SceneID
	}
	finish := func(err error) {
		event.Outcome, event.FailureClass = agentAuditOutcome(err)
		event.LatencyMs = min(time.Since(started).Milliseconds(), 86400000)
		event.CreatedAt = time.Now()
	}
	var result any
	execute := func(locked domain.Context) error {
		var err error
		result, err = operation(locked)
		if err != nil {
			return err
		}
		if created, ok := result.(domain.AgentScene); ok {
			event.SceneID = &created.ID
		}
		finish(nil)
		if err = repo.RecordOperation(locked, &event); err != nil {
			if !atomic {
				return domain.ErrAgentAuditCompletionUncertain
			}
			return domain.ErrAgentAuditUnavailable
		}
		return nil
	}
	if atomic {
		e = s.access.WithWorkspaceLock(ctx, key.WorkspaceID, uuid.Nil, execute)
	} else {
		e = execute(ctx)
	}
	if e == nil {
		return result, nil
	}
	// A failed workspace transaction must not erase the denial/failure event.
	// Detach cancellation only for this short, bounded metadata write.
	finish(e)
	auditCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
	defer cancel()
	if err := repo.RecordOperationFailure(auditCtx, &event); err != nil {
		if errors.Is(e, domain.ErrAgentAuditCompletionUncertain) {
			return nil, e
		}
		return nil, domain.ErrAgentAuditUnavailable
	}
	return nil, e
}

func auditedAgentResult[T any](s *AgentService, ctx domain.Context, p domain.Principal, tool string, ref domain.SceneRef, operation func(domain.Context) (T, error)) (T, error) {
	var zero T
	result, e := s.RunAuditedOperation(ctx, p, tool, ref, func(ctx domain.Context) (any, error) { return operation(ctx) })
	if e != nil {
		return zero, e
	}
	return result.(T), nil
}
func (s *AgentService) ListShareLinks(ctx domain.Context, p domain.Principal, ref domain.SceneRef, cursor string, limit int) (domain.AgentPage[domain.ShareLink], error) {
	return auditedAgentResult(s, ctx, p, "list_share_links", ref, func(ctx domain.Context) (domain.AgentPage[domain.ShareLink], error) {
		return s.listShareLinks(ctx, p, ref, cursor, limit)
	})
}
func (s *AgentService) CreateShareLink(ctx domain.Context, p domain.Principal, bearer string, ref domain.SceneRef, requestID uuid.UUID, in domain.CreateShareLink) (domain.CreatedShareLink, error) {
	passwordHash, preparedErr := s.prepareSharePassword(ctx, p, bearer, ref, requestID, in)
	return auditedAgentResult(s, ctx, p, "create_share_link", ref, func(ctx domain.Context) (domain.CreatedShareLink, error) {
		if preparedErr != nil {
			return domain.CreatedShareLink{}, preparedErr
		}
		return s.createShareLink(ctx, p, bearer, ref, requestID, in, passwordHash)
	})
}
func (s *AgentService) RevokeShareLink(ctx domain.Context, p domain.Principal, ref domain.SceneRef, id uuid.UUID) (domain.ShareLink, error) {
	return auditedAgentResult(s, ctx, p, "revoke_share_link", ref, func(ctx domain.Context) (domain.ShareLink, error) {
		return s.revokeShareLink(ctx, p, ref, id)
	})
}
func (s *AgentService) ListWorkspaceMembers(ctx domain.Context, p domain.Principal, w uuid.UUID, cursor string, limit int) (domain.AgentPage[domain.WorkspaceMember], error) {
	return auditedAgentResult(s, ctx, p, "list_workspace_members", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentPage[domain.WorkspaceMember], error) {
		return s.listWorkspaceMembers(ctx, p, w, cursor, limit)
	})
}
func (s *AgentService) SetWorkspaceMemberRole(ctx domain.Context, p domain.Principal, w, user uuid.UUID, role domain.WorkspaceRole) (domain.AgentMemberRoleResult, error) {
	return auditedAgentResult(s, ctx, p, "set_member_role", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentMemberRoleResult, error) {
		return s.setWorkspaceMemberRole(ctx, p, w, user, role)
	})
}
func (s *AgentService) RemoveWorkspaceMember(ctx domain.Context, p domain.Principal, w, user uuid.UUID) (domain.AgentMemberRemovalResult, error) {
	return auditedAgentResult(s, ctx, p, "remove_member", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentMemberRemovalResult, error) {
		return s.removeWorkspaceMember(ctx, p, w, user)
	})
}
func (s *AgentService) ListInvites(ctx domain.Context, p domain.Principal, w uuid.UUID, cursor string, limit int) (domain.AgentPage[domain.Invitation], error) {
	return auditedAgentResult(s, ctx, p, "list_invites", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentPage[domain.Invitation], error) {
		return s.listInvites(ctx, p, w, cursor, limit)
	})
}
func (s *AgentService) CreateEmailInvite(ctx domain.Context, p domain.Principal, w uuid.UUID, email string, role domain.WorkspaceRole) (domain.InviteResult, error) {
	return auditedAgentResult(s, ctx, p, "create_email_invite", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.InviteResult, error) {
		return s.createEmailInvite(ctx, p, w, email, role)
	})
}
func (s *AgentService) RevokeInvite(ctx domain.Context, p domain.Principal, w, id uuid.UUID) (domain.AgentInvitationRevocation, error) {
	return auditedAgentResult(s, ctx, p, "revoke_invite", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentInvitationRevocation, error) {
		return s.revokeInvite(ctx, p, w, id)
	})
}
func (s *AgentService) ListSceneOverrides(ctx domain.Context, p domain.Principal, ref domain.SceneRef, cursor string, limit int) (domain.SceneOverridePage, error) {
	return auditedAgentResult(s, ctx, p, "list_scene_overrides", ref, func(ctx domain.Context) (domain.SceneOverridePage, error) {
		return s.listSceneOverrides(ctx, p, ref, cursor, limit)
	})
}
func (s *AgentService) SetSceneOverride(ctx domain.Context, p domain.Principal, ref domain.SceneRef, user uuid.UUID, role *domain.WorkspaceRole) (domain.AgentSceneOverrideResult, error) {
	return auditedAgentResult(s, ctx, p, "set_scene_override", ref, func(ctx domain.Context) (domain.AgentSceneOverrideResult, error) {
		return s.setSceneOverride(ctx, p, ref, user, role)
	})
}
func (s *AgentService) ListWorkspaces(ctx domain.Context, p domain.Principal, cursor string, limit int) (domain.AgentPage[domain.AgentWorkspace], error) {
	return auditedAgentResult(s, ctx, p, "list_workspaces", domain.SceneRef{}, func(ctx domain.Context) (domain.AgentPage[domain.AgentWorkspace], error) {
		return s.listWorkspaces(ctx, p, cursor, limit)
	})
}
func (s *AgentService) GetWorkspace(ctx domain.Context, p domain.Principal, w uuid.UUID) (domain.AgentWorkspace, error) {
	return auditedAgentResult(s, ctx, p, "get_workspace", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentWorkspace, error) { return s.getWorkspace(ctx, p, w) })
}
func (s *AgentService) GetWorkspacePolicy(ctx domain.Context, p domain.Principal, w uuid.UUID) (domain.WorkspaceFeaturePolicy, error) {
	return auditedAgentResult(s, ctx, p, "get_workspace_policy", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.WorkspaceFeaturePolicy, error) {
		return s.getWorkspacePolicy(ctx, p, w)
	})
}
func (s *AgentService) RenameWorkspace(ctx domain.Context, p domain.Principal, w uuid.UUID, name string) (domain.AgentWorkspace, error) {
	return auditedAgentResult(s, ctx, p, "rename_workspace", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentWorkspace, error) {
		return s.renameWorkspace(ctx, p, w, name)
	})
}
func (s *AgentService) UpdateWorkspacePolicy(ctx domain.Context, p domain.Principal, w, requestID uuid.UUID, expectedRevision int64, patch domain.WorkspaceFeaturePolicyPatch) (domain.WorkspaceFeaturePolicy, error) {
	return auditedAgentResult(s, ctx, p, "update_workspace_policy", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.WorkspaceFeaturePolicy, error) {
		return s.updateWorkspacePolicy(ctx, p, w, requestID, expectedRevision, patch)
	})
}
func (s *AgentService) ListCollections(ctx domain.Context, p domain.Principal, w uuid.UUID, cursor string, limit int) (domain.AgentPage[domain.AgentCollection], error) {
	return auditedAgentResult(s, ctx, p, "list_collections", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentPage[domain.AgentCollection], error) {
		return s.listCollections(ctx, p, w, cursor, limit)
	})
}
func (s *AgentService) GetCollection(ctx domain.Context, p domain.Principal, w, id uuid.UUID) (domain.AgentCollectionDetail, error) {
	return auditedAgentResult(s, ctx, p, "get_collection", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentCollectionDetail, error) {
		return s.getCollection(ctx, p, w, id)
	})
}
func (s *AgentService) DuplicateScene(ctx domain.Context, p domain.Principal, ref domain.SceneRef, requestID uuid.UUID, title string, folderID *uuid.UUID) (domain.AgentDuplicateResult, error) {
	var zero domain.AgentDuplicateResult
	result, err := s.RunAuditedRemoteOperation(ctx, p, "duplicate_scene", ref, func(ctx domain.Context) (any, error) {
		return s.duplicateScene(ctx, p, ref, requestID, title, folderID)
	})
	if err != nil {
		return zero, err
	}
	return result.(domain.AgentDuplicateResult), nil
}
func (s *AgentService) ListScenes(ctx domain.Context, p domain.Principal, w uuid.UUID, cursor string, limit int) (domain.AgentPage[domain.AgentScene], error) {
	return auditedAgentResult(s, ctx, p, "list_scenes", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentPage[domain.AgentScene], error) {
		return s.listScenes(ctx, p, w, cursor, limit)
	})
}
func (s *AgentService) ListSceneVersions(ctx domain.Context, p domain.Principal, ref domain.SceneRef, cursor string, limit int) (domain.VersionPage, error) {
	return auditedAgentResult(s, ctx, p, "list_scene_versions", ref, func(ctx domain.Context) (domain.VersionPage, error) {
		if s.duplicate == nil {
			return domain.VersionPage{}, &domain.AgentCollabError{Status: 503, Code: "UNAVAILABLE"}
		}
		page, err := s.duplicate.List(ctx, p, ref, cursor, limit)
		if err != nil {
			return domain.VersionPage{}, err
		}
		for i := range page.Items {
			page.Items[i].Content = nil
			page.Items[i].Assets = nil
		}
		return page, nil
	})
}
func (s *AgentService) GetSceneVersion(ctx domain.Context, p domain.Principal, ref domain.SceneRef, versionID uuid.UUID) (domain.SceneVersion, error) {
	return auditedAgentResult(s, ctx, p, "get_scene_version", ref, func(ctx domain.Context) (domain.SceneVersion, error) {
		if s.duplicate == nil {
			return domain.SceneVersion{}, &domain.AgentCollabError{Status: 503, Code: "UNAVAILABLE"}
		}
		return s.duplicate.GetRaw(ctx, p, ref, versionID)
	})
}
func (s *AgentService) DiffSceneVersion(ctx domain.Context, p domain.Principal, ref domain.SceneRef, versionID uuid.UUID, againstSequence, cursor string, limit int) (domain.SceneDiffPage, error) {
	var empty domain.SceneDiffPage
	result, err := s.RunAuditedRemoteOperation(ctx, p, "diff_scene_version", ref, func(ctx domain.Context) (any, error) {
		if s.duplicate == nil {
			return empty, &domain.AgentCollabError{Status: 503, Code: "UNAVAILABLE"}
		}
		return s.duplicate.DiffPage(ctx, p, ref, versionID, againstSequence, cursor, limit)
	})
	if err != nil {
		return empty, err
	}
	return result.(domain.SceneDiffPage), nil
}
func (s *AgentService) CheckSceneVersion(ctx domain.Context, p domain.Principal, ref domain.SceneRef, versionID uuid.UUID) (string, error) {
	return auditedAgentResult(s, ctx, p, "get_scene_version", ref, func(ctx domain.Context) (string, error) {
		if s.duplicate == nil {
			return "", &domain.AgentCollabError{Status: 503, Code: "UNAVAILABLE"}
		}
		return s.duplicate.CheckRaw(ctx, p, ref, versionID)
	})
}
func (s *AgentService) GetSceneVersionAsset(ctx domain.Context, p domain.Principal, ref domain.SceneRef, versionID uuid.UUID, fileID string) (domain.VersionAssetBytes, error) {
	var empty domain.VersionAssetBytes
	result, err := s.RunAuditedRemoteOperation(ctx, p, "get_scene_version_asset", ref, func(ctx domain.Context) (any, error) {
		if s.duplicate == nil {
			return empty, &domain.AgentCollabError{Status: 503, Code: "UNAVAILABLE"}
		}
		return s.duplicate.GetAssetRaw(ctx, p, ref, versionID, fileID)
	})
	if err != nil {
		return empty, err
	}
	return result.(domain.VersionAssetBytes), nil
}
func (s *AgentService) SearchScenes(ctx domain.Context, p domain.Principal, w uuid.UUID, query, cursor string, limit int) (domain.AgentPage[domain.AgentScene], error) {
	return auditedAgentResult(s, ctx, p, "search_scenes", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentPage[domain.AgentScene], error) {
		return s.searchScenes(ctx, p, w, query, cursor, limit)
	})
}
func (s *AgentService) ListFolders(ctx domain.Context, p domain.Principal, w uuid.UUID, cursor string, limit int) (domain.AgentPage[domain.AgentFolder], error) {
	return auditedAgentResult(s, ctx, p, "list_folders", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentPage[domain.AgentFolder], error) {
		return s.listFolders(ctx, p, w, cursor, limit)
	})
}
func (s *AgentService) CreateFolder(ctx domain.Context, p domain.Principal, w, requestID uuid.UUID, name string, parentID *uuid.UUID) (domain.AgentFolder, error) {
	return auditedAgentResult(s, ctx, p, "create_folder", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentFolder, error) {
		return s.createFolder(ctx, p, w, requestID, name, parentID)
	})
}
func (s *AgentService) ListTrashedFolders(ctx domain.Context, p domain.Principal, w uuid.UUID, cursor string, limit int) (domain.AgentPage[domain.AgentTrashedFolder], error) {
	return auditedAgentResult(s, ctx, p, "list_trashed_folders", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentPage[domain.AgentTrashedFolder], error) {
		return s.listTrashedFolders(ctx, p, w, cursor, limit)
	})
}
func (s *AgentService) TrashFolder(ctx domain.Context, p domain.Principal, w, id uuid.UUID) (domain.AgentFolderTrashStatus, error) {
	return auditedAgentResult(s, ctx, p, "trash_folder", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentFolderTrashStatus, error) {
		return s.setFolderTrashed(ctx, p, w, id, true)
	})
}
func (s *AgentService) RestoreFolder(ctx domain.Context, p domain.Principal, w, id uuid.UUID) (domain.AgentFolderTrashStatus, error) {
	return auditedAgentResult(s, ctx, p, "restore_folder", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentFolderTrashStatus, error) {
		return s.setFolderTrashed(ctx, p, w, id, false)
	})
}
func (s *AgentService) RenameFolder(ctx domain.Context, p domain.Principal, w, id uuid.UUID, name string) (domain.AgentFolder, error) {
	return auditedAgentResult(s, ctx, p, "rename_folder", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentFolder, error) { return s.renameFolder(ctx, p, w, id, name) })
}
func (s *AgentService) MoveFolder(ctx domain.Context, p domain.Principal, w, id uuid.UUID, parent *uuid.UUID) (domain.AgentFolder, error) {
	return auditedAgentResult(s, ctx, p, "move_folder", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentFolder, error) { return s.moveFolder(ctx, p, w, id, parent) })
}
func (s *AgentService) SetFolderStar(ctx domain.Context, p domain.Principal, w, id uuid.UUID, star bool) (domain.AgentFolder, error) {
	return auditedAgentResult(s, ctx, p, "set_folder_star", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentFolder, error) { return s.setFolderStar(ctx, p, w, id, star) })
}
func (s *AgentService) GetScene(ctx domain.Context, p domain.Principal, ref domain.SceneRef) (domain.AgentScene, error) {
	return auditedAgentResult(s, ctx, p, "get_scene", ref, func(ctx domain.Context) (domain.AgentScene, error) { return s.getScene(ctx, p, ref) })
}
func (s *AgentService) MoveScene(ctx domain.Context, p domain.Principal, ref domain.SceneRef, folderID *uuid.UUID) (domain.AgentSceneLocation, error) {
	return auditedAgentResult(s, ctx, p, "move_scene", ref, func(ctx domain.Context) (domain.AgentSceneLocation, error) {
		return s.moveScene(ctx, p, ref, folderID)
	})
}
func (s *AgentService) RenameScene(ctx domain.Context, p domain.Principal, ref domain.SceneRef, title string) (domain.AgentSceneMetadata, error) {
	return auditedAgentResult(s, ctx, p, "rename_scene", ref, func(ctx domain.Context) (domain.AgentSceneMetadata, error) { return s.renameScene(ctx, p, ref, title) })
}
func (s *AgentService) SetSceneStar(ctx domain.Context, p domain.Principal, ref domain.SceneRef, isStarred bool) (domain.AgentSceneMetadata, error) {
	return auditedAgentResult(s, ctx, p, "set_scene_star", ref, func(ctx domain.Context) (domain.AgentSceneMetadata, error) {
		return s.setSceneStar(ctx, p, ref, isStarred)
	})
}
func (s *AgentService) ListTrashedScenes(ctx domain.Context, p domain.Principal, w uuid.UUID, cursor string, limit int) (domain.AgentPage[domain.AgentTrashedScene], error) {
	return auditedAgentResult(s, ctx, p, "list_trashed_scenes", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentPage[domain.AgentTrashedScene], error) {
		return s.listTrashedScenes(ctx, p, w, cursor, limit)
	})
}
func (s *AgentService) TrashScene(ctx domain.Context, p domain.Principal, ref domain.SceneRef) (domain.AgentSceneTrashStatus, error) {
	return auditedAgentResult(s, ctx, p, "trash_scene", ref, func(ctx domain.Context) (domain.AgentSceneTrashStatus, error) {
		return s.setSceneTrashed(ctx, p, ref, true)
	})
}
func (s *AgentService) RestoreScene(ctx domain.Context, p domain.Principal, ref domain.SceneRef) (domain.AgentSceneTrashStatus, error) {
	return auditedAgentResult(s, ctx, p, "restore_scene", ref, func(ctx domain.Context) (domain.AgentSceneTrashStatus, error) {
		return s.setSceneTrashed(ctx, p, ref, false)
	})
}
func (s *AgentService) CreateScene(ctx domain.Context, p domain.Principal, w uuid.UUID, title string) (domain.AgentScene, error) {
	return auditedAgentResult(s, ctx, p, "create_scene", domain.SceneRef{WorkspaceID: w}, func(ctx domain.Context) (domain.AgentScene, error) { return s.createScene(ctx, p, w, title) })
}

func agentAuditScope(tool string) string {
	switch tool {
	case "list_workspace_activity", "list_scene_feature_activity":
		return domain.ScopeActivityRead
	case "rename_workspace", "update_workspace_policy":
		return domain.ScopeWorkspaceSettingsManage
	case "list_scene_overrides", "set_scene_override":
		return domain.ScopeScenePermissionsManage
	case "list_invites", "create_email_invite", "revoke_invite":
		return domain.ScopeWorkspaceInvitesManage
	case "set_member_role", "remove_member":
		return domain.ScopeWorkspaceMembersManage
	case "list_share_links", "create_share_link", "revoke_share_link":
		return domain.ScopeSceneShare
	case "list_workspaces", "get_workspace", "get_workspace_policy", "list_workspace_members", "list_folders":
		return domain.ScopeWorkspaceRead
	case "list_collections", "get_collection":
		return domain.ScopeCollectionRead
	case "list_catalog_library_items", "list_workspace_libraries":
		return domain.ScopeLibraryRead
	case "install_catalog_library_item":
		return domain.ScopeLibraryManage
	case "insert_workspace_library_item":
		return domain.ScopeLibraryInsert
	case "create_collection", "update_collection", "delete_collection", "add_scene_to_collection", "remove_scene_from_collection", "reorder_collection_scenes":
		return domain.ScopeCollectionManage
	case "create_folder", "rename_folder", "move_folder", "set_folder_star", "list_trashed_folders", "trash_folder", "restore_folder":
		return domain.ScopeFolderManage
	case "list_comment_threads", "get_comment_thread":
		return domain.ScopeCommentRead
	case "create_comment_thread", "reply_comment_thread", "edit_comment_message", "delete_comment_message", "set_comment_thread_resolved":
		return domain.ScopeCommentWrite
	case "list_scenes", "search_scenes", "search_scene_content", "get_scene", "get_scene_activity":
		return domain.ScopeSceneRead
	case "list_scene_versions", "get_scene_version", "get_scene_version_asset", "diff_scene_version":
		return domain.ScopeVersionRead
	case "restore_scene_version":
		return domain.ScopeVersionRestore
	case "create_scene_version", "update_scene_version":
		return domain.ScopeVersionManage
	case "create_scene":
		return domain.ScopeSceneCreate
	case "duplicate_scene":
		return domain.ScopeSceneDuplicate
	case "move_scene":
		return domain.ScopeSceneMove
	case "rename_scene", "set_scene_star":
		return domain.ScopeSceneManage
	case "list_trashed_scenes", "trash_scene", "restore_scene":
		return domain.ScopeSceneTrash
	case "request_image_upload", "finalize_image_upload", "generate_diagram", "add_elements", "patch_elements", "delete_elements", "create_chart", "create_table", "reorder_presentation", "set_canvas_settings", "reorder_elements", "move_element":
		return domain.ScopeSceneWrite
	case "export_scene", "check_layout":
		return domain.ScopeSceneExport
	default:
		return ""
	}
}

func (s *AgentService) CreateSceneVersion(ctx domain.Context, p domain.Principal, ref domain.SceneRef, input domain.CreateVersionInput) (domain.SceneVersion, error) {
	var empty domain.SceneVersion
	result, err := s.RunAuditedRemoteOperation(ctx, p, "create_scene_version", ref, func(ctx domain.Context) (any, error) {
		if s.duplicate == nil {
			return empty, &domain.AgentCollabError{Status: 503, Code: "UNAVAILABLE"}
		}
		version, err := s.duplicate.Create(ctx, p, ref, input)
		if err != nil {
			return empty, err
		}
		version.Content, version.Assets = nil, nil
		return version, nil
	})
	if err != nil {
		return empty, err
	}
	return result.(domain.SceneVersion), nil
}

func (s *AgentService) UpdateSceneVersion(ctx domain.Context, p domain.Principal, ref domain.SceneRef, id uuid.UUID, input domain.VersionMetadataInput) (domain.SceneVersion, error) {
	return auditedAgentResult(s, ctx, p, "update_scene_version", ref, func(ctx domain.Context) (domain.SceneVersion, error) {
		if s.duplicate == nil {
			return domain.SceneVersion{}, &domain.AgentCollabError{Status: 503, Code: "UNAVAILABLE"}
		}
		version, err := s.duplicate.SetMetadata(ctx, p, ref, id, input)
		if err != nil {
			return domain.SceneVersion{}, err
		}
		version.Content, version.Assets = nil, nil
		return version, nil
	})
}

func (s *AgentService) RestoreSceneVersion(ctx domain.Context, p domain.Principal, ref domain.SceneRef, input domain.RestoreVersionInput) (domain.RestoreVersionResult, error) {
	var empty domain.RestoreVersionResult
	result, err := s.RunAuditedRemoteOperation(ctx, p, "restore_scene_version", ref, func(ctx domain.Context) (any, error) {
		if s.duplicate == nil {
			return empty, &domain.AgentCollabError{Status: 503, Code: "UNAVAILABLE"}
		}
		return s.duplicate.Restore(ctx, p, ref, input)
	})
	if err != nil {
		return empty, err
	}
	return result.(domain.RestoreVersionResult), nil
}
