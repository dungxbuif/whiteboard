package usecase

import (
	"context"
	"crypto/sha256"
	"devtool/internal/domain"
	"encoding/hex"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
)

func (s *AgentService) duplicateAuthority(ctx domain.Context, principal domain.Principal, ref domain.SceneRef, folderID *uuid.UUID) (domain.AgentKey, string, error) {
	if s.duplicate == nil || s.duplicate.scenes == nil || s.duplicate.folders == nil || s.duplicate.stager == nil || s.duplicate.caps == nil || s.duplicate.access == nil {
		return domain.AgentKey{}, "", domain.ErrAccessDenied
	}
	key, err := s.key(ctx, principal, ref.WorkspaceID, domain.ScopeSceneDuplicate)
	if err != nil {
		return key, "", err
	}
	if !slices.Contains(key.Scopes, domain.ScopeSceneExport) {
		return key, "", domain.ErrAccessDenied
	}
	if len(key.SceneIDs) > 0 && !slices.Contains(key.SceneIDs, ref.SceneID) {
		return key, "", domain.ErrInaccessible
	}
	if err = s.access.RequireOwner(ctx, key.OwnerID, ref.WorkspaceID); err != nil {
		return key, "", err
	}
	owner := domain.UserPrincipal(key.OwnerID)
	sceneAccess, err := s.access.Resolve(ctx, owner, ref)
	if err != nil {
		return key, "", err
	}
	if sceneAccess.Access != domain.AccessEdit && sceneAccess.Access != domain.AccessManage {
		return key, "", domain.ErrAccessDenied
	}
	workspaceAccess, err := s.access.ResolveWorkspace(ctx, owner, ref.WorkspaceID)
	if err != nil {
		return key, "", err
	}
	if workspaceAccess.Access != domain.AccessEdit && workspaceAccess.Access != domain.AccessManage {
		return key, "", domain.ErrAccessDenied
	}
	if folderID == nil {
		return key, "", nil
	}
	folder, err := s.duplicate.folders.FindByID(ctx, ref.WorkspaceID, *folderID)
	if err != nil || folder == nil || folder.DeletedAt.Valid {
		return key, "", domain.ErrInaccessible
	}
	return key, folder.Path, nil
}

func duplicateInputHash(ref domain.SceneRef, title string, folderID *uuid.UUID) (string, error) {
	encoded, err := json.Marshal(struct {
		SourceSceneID uuid.UUID  `json:"sourceSceneId"`
		Title         string     `json:"title"`
		FolderID      *uuid.UUID `json:"folderId"`
	}{ref.SceneID, title, folderID})
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(encoded)
	return hex.EncodeToString(sum[:]), nil
}

func (s *AgentService) duplicateScene(ctx domain.Context, principal domain.Principal, ref domain.SceneRef, requestID uuid.UUID, title string, folderID *uuid.UUID) (domain.AgentDuplicateResult, error) {
	var empty domain.AgentDuplicateResult
	title = strings.TrimSpace(title)
	if ref.WorkspaceID == uuid.Nil || ref.SceneID == uuid.Nil || requestID == uuid.Nil || title == "" || !utf8.ValidString(title) || utf8.RuneCountInString(title) > 200 || (folderID != nil && *folderID == uuid.Nil) {
		return empty, domain.ErrAgentInput
	}
	repo, ok := s.repo.(domain.AgentDuplicateReceiptRepository)
	if !ok {
		return empty, domain.ErrInaccessible
	}
	key, _, err := s.duplicateAuthority(ctx, principal, ref, folderID)
	if err != nil {
		return empty, err
	}
	hash, err := duplicateInputHash(ref, title, folderID)
	if err != nil {
		return empty, err
	}
	receipt, found, err := repo.FindDuplicateReceipt(ctx, ref.WorkspaceID, key.ID, requestID)
	if err != nil {
		return empty, err
	}
	owned := false
	leaseToken := uuid.New()
	if !found {
		source, err := s.duplicate.scenes.FindByID(ctx, ref.WorkspaceID, ref.SceneID)
		if err != nil {
			return empty, err
		}
		content, err := s.duplicate.duplicateSourceContent(ctx, principal, ref, source)
		if err != nil {
			return empty, err
		}
		if len(content) > 26<<20 {
			return empty, domain.ErrAgentProjection
		}
		mode := "v1"
		if source.WriterMode == "v2" {
			mode = "v2"
		}
		receipt = domain.AgentDuplicateReceipt{WorkspaceID: ref.WorkspaceID, KeyID: key.ID, RequestID: requestID, SourceSceneID: ref.SceneID, TargetSceneID: uuid.New(), FolderID: folderID, Title: title, PayloadHash: hash, SourceWriterMode: mode, SourceContent: content, State: "pending", LeaseToken: &leaseToken}
		err = s.access.WithWorkspaceLock(ctx, ref.WorkspaceID, uuid.Nil, func(locked domain.Context) error {
			if _, _, err := s.duplicateAuthority(locked, principal, ref, folderID); err != nil {
				return err
			}
			created, err := repo.ReserveDuplicateReceipt(locked, receipt)
			if err != nil {
				return err
			}
			if !created {
				return nil
			}
			copy := &domain.Scene{ID: receipt.TargetSceneID, WorkspaceID: ref.WorkspaceID, FolderID: folderID, Title: title, Content: json.RawMessage(`{"elements":[],"appState":{},"files":{}}`), ContentVersion: 1, WriterMode: "v1", PendingDuplicate: true}
			copy.DeletedAt.Time, copy.DeletedAt.Valid = time.Now(), true
			if err := s.duplicate.scenes.Create(locked, copy); err != nil {
				return err
			}
			owned = true
			return nil
		})
		if err != nil {
			return empty, err
		}
		if !owned {
			receipt, found, err = repo.FindDuplicateReceipt(ctx, ref.WorkspaceID, key.ID, requestID)
			if err != nil {
				return empty, err
			}
			if !found {
				return empty, domain.ErrAgentDuplicateInProgress
			}
		}
	}
	if receipt.PayloadHash != hash || receipt.SourceSceneID != ref.SceneID {
		return empty, domain.ErrRequestIDReused
	}
	if receipt.State == "published" && receipt.Response != nil {
		return *receipt.Response, nil
	}
	if receipt.State == "repair" {
		return empty, domain.ErrAgentDuplicateRepair
	}
	if !owned {
		err = s.access.WithWorkspaceLock(ctx, ref.WorkspaceID, uuid.Nil, func(locked domain.Context) error {
			if _, _, err := s.duplicateAuthority(locked, principal, ref, folderID); err != nil {
				return err
			}
			claimed, err := repo.ClaimDuplicateReceipt(locked, ref.WorkspaceID, key.ID, requestID, leaseToken)
			if err != nil {
				return err
			}
			if !claimed {
				return domain.ErrAgentDuplicateInProgress
			}
			state, err := s.duplicate.scenes.FindDuplicateState(locked, ref.WorkspaceID, receipt.TargetSceneID)
			if err != nil {
				return err
			}
			if state != nil && !state.PendingDuplicate {
				return domain.ErrAgentDuplicateRepair
			}
			if state != nil && state.DuplicateCleanupStarted {
				return domain.ErrAgentDuplicateRepair
			}
			if state == nil {
				copy := &domain.Scene{ID: receipt.TargetSceneID, WorkspaceID: ref.WorkspaceID, FolderID: folderID, Title: title, Content: json.RawMessage(`{"elements":[],"appState":{},"files":{}}`), ContentVersion: 1, WriterMode: "v1", PendingDuplicate: true}
				copy.DeletedAt.Time, copy.DeletedAt.Valid = time.Now(), true
				if err := s.duplicate.scenes.Create(locked, copy); err != nil {
					return err
				}
			}
			return nil
		})
		if err != nil {
			return empty, err
		}
	}
	_, destinationPath, err := s.duplicateAuthority(ctx, principal, ref, folderID)
	if err != nil {
		return s.duplicateFailure(repo, key, receipt, leaseToken, err)
	}
	target := domain.SceneRef{WorkspaceID: ref.WorkspaceID, SceneID: receipt.TargetSceneID}
	staged, err := s.duplicate.stager.StageSceneCopy(ctx, principal, ref, target, requestID, receipt.SourceContent)
	if err == nil {
		err = ctx.Err()
	}
	if err == nil && receipt.SourceWriterMode != "v2" {
		err = validateLegacyDuplicateContent(staged, true)
	}
	if err != nil {
		return s.duplicateFailure(repo, key, receipt, leaseToken, err)
	}
	response := domain.AgentDuplicateResult{ID: receipt.TargetSceneID, WorkspaceID: ref.WorkspaceID, FolderID: folderID, Title: title, ContentVersion: 2}
	err = s.access.WithWorkspaceLock(ctx, ref.WorkspaceID, uuid.Nil, func(locked domain.Context) error {
		_, currentPath, err := s.duplicateAuthority(locked, principal, ref, folderID)
		if err != nil {
			return err
		}
		if currentPath != destinationPath {
			return domain.ErrInaccessible
		}
		copy := &domain.Scene{ID: receipt.TargetSceneID, WorkspaceID: ref.WorkspaceID, Content: staged}
		if err := s.duplicate.scenes.PublishDuplicate(locked, copy); err != nil {
			return err
		}
		return repo.MarkDuplicatePublished(locked, ref.WorkspaceID, key.ID, requestID, leaseToken, response)
	})
	if err != nil {
		return s.duplicateFailure(repo, key, receipt, leaseToken, err)
	}
	return response, nil
}

func (s *AgentService) duplicateFailure(repo domain.AgentDuplicateReceiptRepository, key domain.AgentKey, receipt domain.AgentDuplicateReceipt, leaseToken uuid.UUID, cause error) (domain.AgentDuplicateResult, error) {
	var empty domain.AgentDuplicateResult
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	current, found, err := repo.FindDuplicateReceipt(ctx, receipt.WorkspaceID, key.ID, receipt.RequestID)
	if err != nil {
		return empty, &domain.DuplicateStateError{SceneID: receipt.TargetSceneID, Cause: cause, Verification: err}
	}
	if found && current.State == "published" && current.Response != nil {
		return *current.Response, nil
	}
	claimed, err := repo.BeginDuplicateCleanup(ctx, receipt.WorkspaceID, key.ID, receipt.RequestID, leaseToken)
	if err != nil {
		return empty, &domain.DuplicateStateError{SceneID: receipt.TargetSceneID, Cause: cause, Verification: err}
	}
	if !claimed {
		return empty, domain.ErrAgentDuplicateInProgress
	}
	scene, reconcileErr := s.duplicate.reconcileDuplicateFailure(domain.SceneRef{WorkspaceID: receipt.WorkspaceID, SceneID: receipt.TargetSceneID}, receipt.RequestID, cause)
	var cleanup *domain.DuplicateCleanupError
	var uncertain *domain.DuplicateStateError
	if errors.As(reconcileErr, &cleanup) || errors.As(reconcileErr, &uncertain) {
		return empty, reconcileErr
	}
	if scene != nil || reconcileErr == nil {
		return empty, &domain.DuplicateStateError{SceneID: receipt.TargetSceneID, Cause: cause, Verification: domain.ErrInaccessible}
	}
	if !errors.Is(reconcileErr, cause) {
		return empty, reconcileErr
	}
	if err = repo.MarkDuplicateRetryable(ctx, receipt.WorkspaceID, key.ID, receipt.RequestID); err != nil {
		return empty, &domain.DuplicateStateError{SceneID: receipt.TargetSceneID, Cause: cause, Verification: err}
	}
	return empty, cause
}
