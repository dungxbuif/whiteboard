package postgres

import (
	"devtool/internal/domain"
	"encoding/json"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"slices"
	"strings"
	"time"
)

func (r *AgentRepository) FindFolderCreateReceipt(ctx domain.Context, workspaceID, keyID, requestID uuid.UUID) (domain.AgentFolderCreateReceipt, bool, error) {
	var row struct {
		PayloadHash string
		Response    json.RawMessage
	}
	q := r.dbFor(ctx).Raw("SELECT payload_hash,response FROM agent_folder_create_receipts WHERE workspace_id=? AND key_id=? AND request_id=?", workspaceID, keyID, requestID).Scan(&row)
	if q.Error != nil || q.RowsAffected == 0 {
		return domain.AgentFolderCreateReceipt{}, false, q.Error
	}
	receipt := domain.AgentFolderCreateReceipt{WorkspaceID: workspaceID, KeyID: keyID, RequestID: requestID, PayloadHash: row.PayloadHash}
	if err := json.Unmarshal(row.Response, &receipt.Response); err != nil {
		return domain.AgentFolderCreateReceipt{}, false, err
	}
	return receipt, true, nil
}
func (r *AgentRepository) SaveFolderCreateReceipt(ctx domain.Context, receipt domain.AgentFolderCreateReceipt) error {
	response, err := json.Marshal(receipt.Response)
	if err != nil {
		return err
	}
	return r.dbFor(ctx).Exec("INSERT INTO agent_folder_create_receipts(workspace_id,key_id,request_id,payload_hash,response) VALUES (?,?,?,?,?::jsonb)", receipt.WorkspaceID, receipt.KeyID, receipt.RequestID, receipt.PayloadHash, string(response)).Error
}
func (r *AgentRepository) TrashedFolders(ctx domain.Context, workspaceID, cursor uuid.UUID, limit int) ([]domain.AgentTrashedFolder, error) {
	rows := []domain.AgentTrashedFolder{}
	err := r.dbFor(ctx).Raw(`SELECT id,workspace_id,parent_id,name,deleted_at,(cascade_delete_version=1) AS restore_supported
		FROM folders WHERE workspace_id=? AND deleted_at IS NOT NULL AND id>? ORDER BY id LIMIT ?`, workspaceID, cursor, limit).Scan(&rows).Error
	return rows, err
}
func (r *AgentRepository) LifecycleFolder(ctx domain.Context, workspaceID, id uuid.UUID) (domain.AgentFolderLifecycle, error) {
	var row domain.AgentFolderLifecycle
	q := r.dbFor(ctx).Raw(`SELECT id,workspace_id,deleted_at,(cascade_delete_version=1) AS restore_supported
		FROM folders WHERE workspace_id=? AND id=?`, workspaceID, id).Scan(&row)
	if q.Error != nil {
		return domain.AgentFolderLifecycle{}, q.Error
	}
	if q.RowsAffected == 0 {
		return domain.AgentFolderLifecycle{}, domain.ErrInaccessible
	}
	return row, nil
}

type AgentRepository struct{ db *gorm.DB }

func (r *AgentRepository) WorkspaceMembers(ctx domain.Context, workspaceID, cursor uuid.UUID, limit int) ([]domain.WorkspaceMember, error) {
	rows := []domain.WorkspaceMember{}
	err := r.dbFor(ctx).Raw(`SELECT workspace_id,user_id,role,created_at FROM workspace_members
		WHERE workspace_id=? AND user_id>? ORDER BY user_id LIMIT ?`, workspaceID, cursor, limit).Scan(&rows).Error
	return rows, err
}
func (r *AgentRepository) PendingInvitations(ctx domain.Context, workspaceID, cursor uuid.UUID, limit int) ([]domain.Invitation, error) {
	rows := []domain.Invitation{}
	err := r.dbFor(ctx).Raw(`SELECT id,workspace_id,email,role,inviter_id,created_at,expires_at
		FROM workspace_invitations WHERE workspace_id=? AND id>? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>clock_timestamp()
		ORDER BY id LIMIT ?`, workspaceID, cursor, limit).Scan(&rows).Error
	return rows, err
}

func NewAgentRepository(db *gorm.DB) *AgentRepository { return &AgentRepository{db} }
func (r *AgentRepository) dbFor(ctx domain.Context) *gorm.DB {
	return accessDB(ctx, r.db).Session(&gorm.Session{Logger: logger.Default.LogMode(logger.Silent)})
}
func (r *AgentRepository) Create(ctx domain.Context, k *domain.AgentKey) error {
	return r.dbFor(ctx).Create(k).Error
}
func (r *AgentRepository) active(ctx domain.Context) *gorm.DB {
	return r.dbFor(ctx).Model(&domain.AgentKey{}).Select("agent_keys.*").Joins("JOIN users u ON u.id=agent_keys.owner_id AND u.deleted_at IS NULL").Joins("JOIN workspaces w ON w.id=agent_keys.workspace_id AND w.deleted_at IS NULL").Joins("JOIN workspace_members m ON m.workspace_id=w.id AND m.user_id=u.id").Where("agent_keys.revoked_at IS NULL")
}
func (r *AgentRepository) FindHash(ctx domain.Context, h string) (domain.AgentKey, error) {
	var k domain.AgentKey
	e := r.active(ctx).Where("token_hash=?", h).First(&k).Error
	if e != nil {
		return k, domain.ErrAgentCredential
	}
	return k, nil
}
func (r *AgentRepository) FindActive(ctx domain.Context, id uuid.UUID) (domain.AgentKey, error) {
	var k domain.AgentKey
	e := r.active(ctx).Where("agent_keys.id=?", id).First(&k).Error
	if e != nil {
		return k, domain.ErrAgentCredential
	}
	return k, nil
}
func (r *AgentRepository) List(ctx domain.Context, w uuid.UUID) ([]domain.AgentKey, error) {
	out := []domain.AgentKey{}
	e := r.dbFor(ctx).Select("id,workspace_id,owner_id,scopes,scene_ids,created_at,revoked_at").Where("workspace_id=?", w).Order("created_at,id").Find(&out).Error
	return out, e
}
func (r *AgentRepository) Revoke(ctx domain.Context, w, id uuid.UUID) error {
	q := r.dbFor(ctx).Model(&domain.AgentKey{}).Where("workspace_id=? AND id=? AND revoked_at IS NULL", w, id).Update("revoked_at", time.Now())
	if q.Error != nil {
		return q.Error
	}
	if q.RowsAffected != 1 {
		return domain.ErrInaccessible
	}
	return nil
}
func (r *AgentRepository) Workspace(ctx domain.Context, w uuid.UUID) (domain.AgentWorkspace, error) {
	var x domain.AgentWorkspace
	e := r.dbFor(ctx).Model(&domain.Workspace{}).Select("id,name").Where("id=?", w).First(&x).Error
	return x, accessError(e)
}
func (r *AgentRepository) WorkspacePolicy(ctx domain.Context, w uuid.UUID) (domain.WorkspaceFeaturePolicy, error) {
	var policy domain.WorkspaceFeaturePolicy
	err := r.dbFor(ctx).First(&policy, "workspace_id=?", w).Error
	return policy, accessError(err)
}
func (r *AgentRepository) Folders(ctx domain.Context, w, c uuid.UUID, n int) ([]domain.AgentFolder, error) {
	out := []domain.AgentFolder{}
	q := r.dbFor(ctx).Model(&domain.Folder{}).Select("id,workspace_id,parent_id,name,is_starred").Where("workspace_id=?", w)
	if c != uuid.Nil {
		q = q.Where("id > ?", c)
	}
	e := q.Order("id").Limit(n).Find(&out).Error
	return out, e
}
func (r *AgentRepository) Folder(ctx domain.Context, w, id uuid.UUID) (domain.AgentFolder, error) {
	var out domain.AgentFolder
	e := r.dbFor(ctx).Model(&domain.Folder{}).Select("id,workspace_id,parent_id,name,is_starred,depth").Where("workspace_id=? AND id=?", w, id).First(&out).Error
	return out, accessError(e)
}
func (r *AgentRepository) Scenes(ctx domain.Context, k domain.AgentKey, c uuid.UUID, n int) ([]domain.AgentScene, error) {
	out := []domain.AgentScene{}
	q := r.dbFor(ctx).Model(&domain.Scene{}).Select("id,workspace_id,title,content_version").Where("workspace_id=?", k.WorkspaceID)
	if len(k.SceneIDs) > 0 {
		q = q.Where("id IN ?", k.SceneIDs)
	}
	if c != uuid.Nil {
		q = q.Where("id > ?", c)
	}
	e := q.Order("id").Limit(n).Find(&out).Error
	return out, e
}
func (r *AgentRepository) SearchScenes(ctx domain.Context, k domain.AgentKey, query string, c uuid.UUID, n int) ([]domain.AgentScene, error) {
	out := []domain.AgentScene{}
	pattern := "%" + strings.NewReplacer("\\", "\\\\", "%", "\\%", "_", "\\_").Replace(query) + "%"
	q := r.dbFor(ctx).Model(&domain.Scene{}).Select("id,workspace_id,title,content_version").Where("workspace_id=? AND pending_duplicate=FALSE AND title ILIKE ?", k.WorkspaceID, pattern)
	if len(k.SceneIDs) > 0 {
		q = q.Where("id IN ?", k.SceneIDs)
	}
	if c != uuid.Nil {
		q = q.Where("id > ?", c)
	}
	e := q.Order("id").Limit(n).Find(&out).Error
	return out, e
}
func (r *AgentRepository) TrashedScenes(ctx domain.Context, k domain.AgentKey, c uuid.UUID, n int) ([]domain.AgentTrashedScene, error) {
	out := []domain.AgentTrashedScene{}
	q := r.dbFor(ctx).Unscoped().Model(&domain.Scene{}).Select("id,workspace_id,title,content_version,deleted_at").Where("workspace_id=? AND deleted_at IS NOT NULL AND pending_duplicate=FALSE", k.WorkspaceID)
	if len(k.SceneIDs) > 0 {
		q = q.Where("id IN ?", k.SceneIDs)
	}
	if c != uuid.Nil {
		q = q.Where("id > ?", c)
	}
	e := q.Order("id").Limit(n).Find(&out).Error
	return out, e
}
func (r *AgentRepository) LifecycleScene(ctx domain.Context, ref domain.SceneRef) (domain.AgentTrashedScene, error) {
	var out domain.AgentTrashedScene
	e := r.dbFor(ctx).Unscoped().Model(&domain.Scene{}).Select("id,workspace_id,title,content_version,deleted_at").Where("workspace_id=? AND id=? AND pending_duplicate=FALSE", ref.WorkspaceID, ref.SceneID).First(&out).Error
	return out, accessError(e)
}
func (r *AgentRepository) Scene(ctx domain.Context, ref domain.SceneRef) (domain.AgentScene, error) {
	var x domain.AgentScene
	e := r.dbFor(ctx).Model(&domain.Scene{}).Select("id,workspace_id,title,content,content_version").Where("id=? AND workspace_id=?", ref.SceneID, ref.WorkspaceID).First(&x).Error
	return x, accessError(e)
}
func (r *AgentRepository) CreateScene(ctx domain.Context, s *domain.Scene) error {
	return r.dbFor(ctx).Omit("WriterMode", "PendingDuplicate", "DuplicateCleanupStarted").Create(s).Error
}
func (r *AccessRepository) AgentSceneState(ctx domain.Context, p domain.Principal, ref domain.SceneRef) (domain.AccessDecision, error) {
	if p.UserID != nil {
		return domain.AccessDecision{}, domain.ErrAccessDenied
	}
	id, e := uuid.Parse(p.GrantID)
	if e != nil || id == uuid.Nil || p.ID != "agent:"+id.String() {
		return domain.AccessDecision{}, domain.ErrAccessDenied
	}
	k, e := NewAgentRepository(r.db).FindActive(ctx, id)
	if e != nil {
		return domain.AccessDecision{}, e
	}
	if k.WorkspaceID != ref.WorkspaceID || (len(k.SceneIDs) > 0 && !slices.Contains(k.SceneIDs, ref.SceneID)) {
		return domain.AccessDecision{}, domain.ErrInaccessible
	}
	state, e := r.SceneState(ctx, k.OwnerID, ref)
	if e != nil {
		return domain.AccessDecision{}, e
	}
	role := state.Role
	if role != domain.WorkspaceRoleOwner && state.Override != "" {
		role = state.Override
	}
	edit := role == domain.WorkspaceRoleOwner || role == domain.WorkspaceRoleEditor
	if (slices.Contains(k.Scopes, domain.ScopeSceneWrite) || slices.Contains(k.Scopes, domain.ScopeLibraryInsert) || slices.Contains(k.Scopes, domain.ScopeVersionManage) && role == domain.WorkspaceRoleOwner || slices.Contains(k.Scopes, domain.ScopeVersionRestore) && state.Role == domain.WorkspaceRoleOwner) && edit {
		return domain.AccessDecision{Access: domain.AccessEdit, ACLVersion: state.ACLVersion}, nil
	}
	if slices.Contains(k.Scopes, domain.ScopeVersionRead) && (edit || role == domain.WorkspaceRoleViewer) {
		return domain.AccessDecision{Access: domain.AccessView, ACLVersion: state.ACLVersion}, nil
	}
	if (slices.Contains(k.Scopes, domain.ScopeSceneRead) || slices.Contains(k.Scopes, domain.ScopeSceneExport)) && (edit || role == domain.WorkspaceRoleViewer) {
		return domain.AccessDecision{Access: domain.AccessView, ACLVersion: state.ACLVersion}, nil
	}
	return domain.AccessDecision{}, domain.ErrAccessDenied
}

func (r *AccessRepository) RequireAgentScope(ctx domain.Context, p domain.Principal, ref domain.SceneRef, scope string) error {
	if p.Kind != domain.PrincipalAgent || p.UserID != nil {
		return domain.ErrAccessDenied
	}
	id, e := uuid.Parse(p.GrantID)
	if e != nil || p.ID != "agent:"+id.String() {
		return domain.ErrAccessDenied
	}
	k, e := NewAgentRepository(r.db).FindActive(ctx, id)
	if e != nil {
		return e
	}
	if k.WorkspaceID != ref.WorkspaceID || (len(k.SceneIDs) > 0 && !slices.Contains(k.SceneIDs, ref.SceneID)) {
		return domain.ErrInaccessible
	}
	if !slices.Contains(k.Scopes, scope) {
		return domain.ErrAccessDenied
	}
	state, e := r.SceneState(ctx, k.OwnerID, ref)
	if e != nil {
		return e
	}
	role := state.Role
	if role != domain.WorkspaceRoleOwner && state.Override != "" {
		role = state.Override
	}
	if (scope == domain.ScopeVersionRead || scope == domain.ScopeVersionManage) && role != domain.WorkspaceRoleOwner {
		return domain.ErrAccessDenied
	}
	if scope == domain.ScopeVersionRestore {
		if state.Role != domain.WorkspaceRoleOwner {
			return domain.ErrAccessDenied
		}
		var policy struct{ VersionsEnabled bool }
		q := accessDB(ctx, r.db).Raw("SELECT versions_enabled FROM workspace_feature_policies WHERE workspace_id=?", ref.WorkspaceID).Scan(&policy)
		if q.Error != nil {
			return q.Error
		}
		if q.RowsAffected != 1 || !policy.VersionsEnabled {
			return domain.ErrFeatureDisabled
		}
	}
	if scope == domain.ScopeLibraryInsert {
		if role != domain.WorkspaceRoleOwner {
			return domain.ErrAccessDenied
		}
		var policy struct{ LibrariesEnabled bool }
		q := accessDB(ctx, r.db).Raw("SELECT libraries_enabled FROM workspace_feature_policies WHERE workspace_id=?", ref.WorkspaceID).Scan(&policy)
		if q.Error != nil {
			return q.Error
		}
		if q.RowsAffected != 1 || !policy.LibrariesEnabled {
			return domain.ErrFeatureDisabled
		}
	}
	if scope == domain.ScopeSceneWrite || scope == domain.ScopeLibraryInsert || scope == domain.ScopeSceneMove || scope == domain.ScopeSceneManage || scope == domain.ScopeSceneTrash || scope == domain.ScopeSceneDuplicate || scope == domain.ScopeCommentWrite {
		if role != domain.WorkspaceRoleOwner && role != domain.WorkspaceRoleEditor {
			return domain.ErrAccessDenied
		}
	}
	return nil
}

// Audit identity survives revocation so a previously authenticated request can
// record its denial without turning that historical identity into authority.
func (r *AgentRepository) FindAuditKey(ctx domain.Context, id uuid.UUID) (domain.AgentKey, error) {
	var k domain.AgentKey
	e := r.dbFor(ctx).Select("id,workspace_id").Where("id=?", id).First(&k).Error
	return k, accessError(e)
}
func (r *AgentRepository) RecordOperation(ctx domain.Context, event *domain.AgentOperationAudit) error {
	return r.dbFor(ctx).Create(event).Error
}

func (r *AgentRepository) RecordOperationFailure(ctx domain.Context, event *domain.AgentOperationAudit) error {
	// Bypass any inherited access transaction: its eventual rollback must not
	// discard a failure record. Audit metadata has no FK lock dependencies.
	return r.db.WithContext(ctx).Session(&gorm.Session{Logger: logger.Default.LogMode(logger.Silent)}).Create(event).Error
}
