package usecase

import (
	"crypto/sha256"
	"devtool/internal/domain"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

func (s *AgentService) folderWorkspaceAuthority(ctx domain.Context, p domain.Principal, w uuid.UUID) (domain.AgentKey, error) {
	if w == uuid.Nil || s.folders == nil {
		return domain.AgentKey{}, domain.ErrAgentInput
	}
	k, err := s.key(ctx, p, w, domain.ScopeFolderManage)
	if err != nil {
		return domain.AgentKey{}, err
	}
	if len(k.SceneIDs) > 0 {
		return domain.AgentKey{}, domain.ErrAccessDenied
	}
	if err := s.access.RequireOwner(ctx, k.OwnerID, w); err != nil {
		return domain.AgentKey{}, err
	}
	return k, nil
}

func (s *AgentService) createFolder(ctx domain.Context, p domain.Principal, w, requestID uuid.UUID, name string, parentID *uuid.UUID) (domain.AgentFolder, error) {
	name = strings.TrimSpace(name)
	if requestID == uuid.Nil || name == "" || utf8.RuneCountInString(name) > 100 || (parentID != nil && *parentID == uuid.Nil) {
		return domain.AgentFolder{}, domain.ErrAgentInput
	}
	k, err := s.folderWorkspaceAuthority(ctx, p, w)
	if err != nil {
		return domain.AgentFolder{}, err
	}
	receipts, ok := s.repo.(domain.AgentFolderCreateReceiptRepository)
	if !ok {
		return domain.AgentFolder{}, domain.ErrAgentAuditUnavailable
	}
	payload, err := json.Marshal(struct {
		Name     string     `json:"name"`
		ParentID *uuid.UUID `json:"parentId"`
	}{name, parentID})
	if err != nil {
		return domain.AgentFolder{}, err
	}
	sum := sha256.Sum256(payload)
	hash := hex.EncodeToString(sum[:])
	receipt, found, err := receipts.FindFolderCreateReceipt(ctx, w, k.ID, requestID)
	if err != nil {
		return domain.AgentFolder{}, err
	}
	if found {
		if receipt.PayloadHash != hash {
			return domain.AgentFolder{}, domain.ErrRequestIDReused
		}
		return receipt.Response, nil
	}
	if parentID != nil {
		parent, err := s.repo.Folder(ctx, w, *parentID)
		if err != nil {
			return domain.AgentFolder{}, err
		}
		if parent.Depth >= domain.MaxFolderDepth-1 {
			return domain.AgentFolder{}, domain.ErrAgentInput
		}
	}
	folder, err := s.folders.Create(ctx, w, k.OwnerID, name, parentID)
	if err != nil {
		return domain.AgentFolder{}, err
	}
	result := domain.AgentFolder{ID: folder.ID, WorkspaceID: w, ParentID: folder.ParentID, Name: folder.Name, IsStarred: folder.IsStarred}
	if err := receipts.SaveFolderCreateReceipt(ctx, domain.AgentFolderCreateReceipt{WorkspaceID: w, KeyID: k.ID, RequestID: requestID, PayloadHash: hash, Response: result}); err != nil {
		return domain.AgentFolder{}, err
	}
	return result, nil
}

func (s *AgentService) listTrashedFolders(ctx domain.Context, p domain.Principal, w uuid.UUID, cursor string, limit int) (domain.AgentPage[domain.AgentTrashedFolder], error) {
	out := domain.AgentPage[domain.AgentTrashedFolder]{Items: []domain.AgentTrashedFolder{}}
	c, err := agentCursor(cursor)
	if err != nil || limit < 1 || limit > 50 {
		return out, domain.ErrAgentInput
	}
	if _, err := s.folderWorkspaceAuthority(ctx, p, w); err != nil {
		return out, err
	}
	repo, ok := s.repo.(domain.AgentFolderLifecycleRepository)
	if !ok {
		return out, domain.ErrAgentAuditUnavailable
	}
	rows, err := repo.TrashedFolders(ctx, w, c, limit+1)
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

func (s *AgentService) setFolderTrashed(ctx domain.Context, p domain.Principal, w, id uuid.UUID, trashed bool) (domain.AgentFolderTrashStatus, error) {
	if id == uuid.Nil {
		return domain.AgentFolderTrashStatus{}, domain.ErrAgentInput
	}
	if _, err := s.folderWorkspaceAuthority(ctx, p, w); err != nil {
		return domain.AgentFolderTrashStatus{}, err
	}
	repo, ok := s.repo.(domain.AgentFolderLifecycleRepository)
	if !ok {
		return domain.AgentFolderTrashStatus{}, domain.ErrAgentAuditUnavailable
	}
	state, err := repo.LifecycleFolder(ctx, w, id)
	if err != nil {
		return domain.AgentFolderTrashStatus{}, err
	}
	if trashed != (state.DeletedAt != nil) {
		if trashed {
			err = s.folders.Delete(ctx, w, id)
		} else {
			if !state.RestoreSupported {
				return domain.AgentFolderTrashStatus{}, domain.ErrAgentInput
			}
			err = s.folders.Restore(ctx, w, id)
		}
		if err != nil {
			return domain.AgentFolderTrashStatus{}, err
		}
	}
	return domain.AgentFolderTrashStatus{ID: id, WorkspaceID: w, Trashed: trashed}, nil
}

// folderAuthority runs inside the audited workspace transaction. Folder-wide
// changes require a currently authorized owner and an unrestricted key.
func (s *AgentService) folderAuthority(ctx domain.Context, p domain.Principal, w, id uuid.UUID) (domain.AgentFolder, error) {
	if id == uuid.Nil {
		return domain.AgentFolder{}, domain.ErrAgentInput
	}
	if _, err := s.folderWorkspaceAuthority(ctx, p, w); err != nil {
		return domain.AgentFolder{}, err
	}
	return s.repo.Folder(ctx, w, id)
}

func (s *AgentService) renameFolder(ctx domain.Context, p domain.Principal, w, id uuid.UUID, name string) (domain.AgentFolder, error) {
	name = strings.TrimSpace(name)
	if name == "" || utf8.RuneCountInString(name) > 100 {
		return domain.AgentFolder{}, domain.ErrAgentInput
	}
	current, err := s.folderAuthority(ctx, p, w, id)
	if err != nil || current.Name == name {
		return current, err
	}
	if err = s.folders.Update(ctx, w, id, &name, nil); err != nil {
		return domain.AgentFolder{}, err
	}
	return s.repo.Folder(ctx, w, id)
}

func (s *AgentService) moveFolder(ctx domain.Context, p domain.Principal, w, id uuid.UUID, parent *uuid.UUID) (domain.AgentFolder, error) {
	if parent != nil && *parent == uuid.Nil {
		return domain.AgentFolder{}, domain.ErrAgentInput
	}
	current, err := s.folderAuthority(ctx, p, w, id)
	if err != nil {
		return current, err
	}
	if parent != nil {
		if _, err = s.repo.Folder(ctx, w, *parent); err != nil {
			return domain.AgentFolder{}, err
		}
	}
	if (current.ParentID == nil && parent == nil) || (current.ParentID != nil && parent != nil && *current.ParentID == *parent) {
		return current, nil
	}
	if err = s.folders.Move(ctx, w, id, parent); err != nil {
		if errors.Is(err, domain.ErrInvalidFolderUpdate) {
			return domain.AgentFolder{}, domain.ErrAgentInput
		}
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return domain.AgentFolder{}, domain.ErrInaccessible
		}
		return domain.AgentFolder{}, err
	}
	return s.repo.Folder(ctx, w, id)
}

func (s *AgentService) setFolderStar(ctx domain.Context, p domain.Principal, w, id uuid.UUID, star bool) (domain.AgentFolder, error) {
	current, err := s.folderAuthority(ctx, p, w, id)
	if err != nil || current.IsStarred == star {
		return current, err
	}
	if err = s.folders.ToggleStar(ctx, w, id); err != nil {
		return domain.AgentFolder{}, err
	}
	return s.repo.Folder(ctx, w, id)
}
