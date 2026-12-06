package usecase

import (
	"devtool/internal/domain"
	"encoding/json"
	"github.com/google/uuid"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

type AgentService struct {
	activity         *ActivityService
	assets           domain.CapabilityService
	repo             domain.AgentRepository
	access           domain.AccessService
	workspace        domain.WorkspaceUsecase
	features         *FeatureService
	scenes           domain.SceneUsecase
	folders          domain.FolderUsecase
	comments         domain.CommentUsecase
	duplicate        *VersionService
	collections      domain.CollectionRepository
	libraries        *LibraryService
	shareLinks       domain.AgentShareLinkRepository
	invitations      domain.InvitationUsecase
	collectionEvents interface {
		AppendEvent(domain.Context, domain.EventInput) (domain.WorkspaceEvent, error)
	}
}

func NewAgentService(repo domain.AgentRepository, access domain.AccessService) *AgentService {
	return &AgentService{repo: repo, access: access}
}
func (s *AgentService) SetActivityService(activity *ActivityService) { s.activity = activity }
func (s *AgentService) SetSceneUsecase(scenes domain.SceneUsecase)   { s.scenes = scenes }
func (s *AgentService) SetWorkspaceSettings(workspace domain.WorkspaceUsecase, features *FeatureService) {
	s.workspace, s.features = workspace, features
}
func (s *AgentService) SetFolderUsecase(folders domain.FolderUsecase)       { s.folders = folders }
func (s *AgentService) SetCommentUsecase(comments domain.CommentUsecase)    { s.comments = comments }
func (s *AgentService) SetDuplicateService(duplicate *VersionService)       { s.duplicate = duplicate }
func (s *AgentService) SetShareLinks(links domain.AgentShareLinkRepository) { s.shareLinks = links }
func (s *AgentService) SetLibraryService(libraries *LibraryService)         { s.libraries = libraries }
func (s *AgentService) SetInvitations(invites domain.InvitationUsecase)     { s.invitations = invites }
func (s *AgentService) SetCollectionDependencies(collections domain.CollectionRepository, events interface {
	AppendEvent(domain.Context, domain.EventInput) (domain.WorkspaceEvent, error)
}) {
	s.collections, s.collectionEvents = collections, events
}
func (s *AgentService) CreateAgentKey(ctx domain.Context, owner uuid.UUID, scopes []string, targets domain.AgentTargets) (domain.KeyOnce, error) {
	var out domain.KeyOnce
	valid := []string{domain.ScopeActivityRead, domain.ScopeWorkspaceRead, domain.ScopeWorkspaceSettingsManage, domain.ScopeWorkspaceMembersManage, domain.ScopeWorkspaceInvitesManage, domain.ScopeCollectionRead, domain.ScopeCollectionManage, domain.ScopeLibraryRead, domain.ScopeLibraryManage, domain.ScopeLibraryInsert, domain.ScopeFolderManage, domain.ScopeCommentRead, domain.ScopeCommentWrite, domain.ScopeSceneRead, domain.ScopeSceneCreate, domain.ScopeSceneWrite, domain.ScopeSceneMove, domain.ScopeSceneManage, domain.ScopeSceneTrash, domain.ScopeSceneExport, domain.ScopeSceneDuplicate, domain.ScopeSceneShare, domain.ScopeScenePermissionsManage, domain.ScopeVersionRead, domain.ScopeVersionManage, domain.ScopeVersionRestore}
	if len(scopes) == 0 || len(scopes) > len(valid) || len(targets.SceneIDs) > 500 || targets.WorkspaceID == uuid.Nil {
		return out, domain.ErrAgentInput
	}
	seen := map[string]bool{}
	for _, v := range scopes {
		if !slices.Contains(valid, v) || seen[v] {
			return out, domain.ErrAgentInput
		}
		seen[v] = true
	}
	if len(targets.SceneIDs) > 0 && (slices.Contains(scopes, domain.ScopeSceneCreate) || slices.Contains(scopes, domain.ScopeWorkspaceSettingsManage) || slices.Contains(scopes, domain.ScopeWorkspaceMembersManage) || slices.Contains(scopes, domain.ScopeWorkspaceInvitesManage) || slices.Contains(scopes, domain.ScopeFolderManage) || slices.Contains(scopes, domain.ScopeCollectionRead) || slices.Contains(scopes, domain.ScopeCollectionManage) || slices.Contains(scopes, domain.ScopeLibraryRead) || slices.Contains(scopes, domain.ScopeLibraryManage)) {
		return out, domain.ErrAgentInput
	}
	e := s.access.WithWorkspaceLock(ctx, targets.WorkspaceID, owner, func(ctx domain.Context) error {
		if e := s.access.RequireOwner(ctx, owner, targets.WorkspaceID); e != nil {
			return e
		}
		ids := map[uuid.UUID]bool{}
		for _, id := range targets.SceneIDs {
			if id == uuid.Nil || ids[id] {
				return domain.ErrAgentInput
			}
			ids[id] = true
			if _, e := s.access.Resolve(ctx, domain.UserPrincipal(owner), domain.SceneRef{WorkspaceID: targets.WorkspaceID, SceneID: id}); e != nil {
				return e
			}
		}
		raw, e := randomShareSecret()
		if e != nil {
			return e
		}
		if targets.SceneIDs == nil {
			targets.SceneIDs = []uuid.UUID{}
		}
		out = domain.KeyOnce{AgentKey: domain.AgentKey{ID: uuid.New(), WorkspaceID: targets.WorkspaceID, OwnerID: owner, Scopes: scopes, SceneIDs: targets.SceneIDs, TokenHash: shareTokenHash("wb_agent_" + raw), CreatedAt: time.Now()}, Key: "wb_agent_" + raw}
		return s.repo.Create(ctx, &out.AgentKey)
	})
	if e != nil {
		return domain.KeyOnce{}, e
	}
	return out, nil
}
func (s *AgentService) AuthenticateAgent(ctx domain.Context, bearer string) (domain.Principal, error) {
	if !strings.HasPrefix(bearer, "wb_agent_") || len(bearer) != 52 {
		return domain.Principal{}, domain.ErrAgentCredential
	}
	k, e := s.repo.FindHash(ctx, shareTokenHash(bearer))
	if e != nil {
		return domain.Principal{}, e
	}
	return domain.Principal{Kind: domain.PrincipalAgent, ID: "agent:" + k.ID.String(), GrantID: k.ID.String(), DisplayName: "Agent"}, nil
}
func (s *AgentService) key(ctx domain.Context, p domain.Principal, w uuid.UUID, scope string) (domain.AgentKey, error) {
	if p.Kind != domain.PrincipalAgent || p.UserID != nil || (!p.CredentialExpiresAt.IsZero() && !time.Now().Before(p.CredentialExpiresAt)) {
		return domain.AgentKey{}, domain.ErrAgentCredential
	}
	id, e := uuid.Parse(p.GrantID)
	if e != nil || p.ID != "agent:"+id.String() {
		return domain.AgentKey{}, domain.ErrAgentCredential
	}
	k, e := s.repo.FindActive(ctx, id)
	if e != nil {
		return k, e
	}
	if w != uuid.Nil && k.WorkspaceID != w {
		return k, domain.ErrInaccessible
	}
	if !slices.Contains(k.Scopes, scope) {
		return k, domain.ErrAccessDenied
	}
	return k, nil
}
func (s *AgentService) ListKeys(ctx domain.Context, owner, w uuid.UUID) ([]domain.AgentKey, error) {
	var out []domain.AgentKey
	err := s.access.WithWorkspaceLock(ctx, w, owner, func(ctx domain.Context) error {
		if e := s.access.RequireOwner(ctx, owner, w); e != nil {
			return e
		}
		var e error
		out, e = s.repo.List(ctx, w)
		return e
	})
	return out, err
}
func (s *AgentService) RevokeKey(ctx domain.Context, owner, w, id uuid.UUID) error {
	return s.access.WithWorkspaceLock(ctx, w, owner, func(ctx domain.Context) error {
		if e := s.access.RequireOwner(ctx, owner, w); e != nil {
			return e
		}
		return s.repo.Revoke(ctx, w, id)
	})
}
func agentCursor(raw string) (uuid.UUID, error) {
	if raw == "" {
		return uuid.Nil, nil
	}
	id, e := uuid.Parse(raw)
	if e != nil || id == uuid.Nil {
		return uuid.Nil, domain.ErrAgentInput
	}
	return id, nil
}
func (s *AgentService) listWorkspaces(ctx domain.Context, p domain.Principal, cursor string, limit int) (domain.AgentPage[domain.AgentWorkspace], error) {
	out := domain.AgentPage[domain.AgentWorkspace]{Items: []domain.AgentWorkspace{}}
	c, e := agentCursor(cursor)
	if e != nil || limit < 1 || limit > 50 {
		return out, domain.ErrAgentInput
	}
	k, e := s.key(ctx, p, uuid.Nil, domain.ScopeWorkspaceRead)
	if e != nil {
		return out, e
	}
	e = s.access.WithWorkspaceLock(ctx, k.WorkspaceID, uuid.Nil, func(ctx domain.Context) error {
		k, e = s.key(ctx, p, k.WorkspaceID, domain.ScopeWorkspaceRead)
		if e != nil {
			return e
		}
		if c != uuid.Nil && strings.Compare(k.WorkspaceID.String(), c.String()) <= 0 {
			return nil
		}
		w, e := s.repo.Workspace(ctx, k.WorkspaceID)
		if e == nil {
			out.Items = append(out.Items, w)
		}
		return e
	})
	return out, e
}
func (s *AgentService) getWorkspace(ctx domain.Context, p domain.Principal, w uuid.UUID) (domain.AgentWorkspace, error) {
	var out domain.AgentWorkspace
	err := s.access.WithWorkspaceLock(ctx, w, uuid.Nil, func(ctx domain.Context) error {
		key, err := s.key(ctx, p, w, domain.ScopeWorkspaceRead)
		if err != nil {
			return err
		}
		if len(key.SceneIDs) != 0 {
			return domain.ErrAccessDenied
		}
		if err = s.access.RequireOwner(ctx, key.OwnerID, w); err != nil {
			return err
		}
		out, err = s.repo.Workspace(ctx, w)
		return err
	})
	return out, err
}
func (s *AgentService) getWorkspacePolicy(ctx domain.Context, p domain.Principal, w uuid.UUID) (domain.WorkspaceFeaturePolicy, error) {
	var out domain.WorkspaceFeaturePolicy
	err := s.access.WithWorkspaceLock(ctx, w, uuid.Nil, func(ctx domain.Context) error {
		key, err := s.key(ctx, p, w, domain.ScopeWorkspaceRead)
		if err != nil {
			return err
		}
		if len(key.SceneIDs) != 0 {
			return domain.ErrAccessDenied
		}
		if err = s.access.RequireOwner(ctx, key.OwnerID, w); err != nil {
			return err
		}
		repo, ok := s.repo.(domain.AgentWorkspacePolicyRepository)
		if !ok {
			return domain.ErrInaccessible
		}
		out, err = repo.WorkspacePolicy(ctx, w)
		return err
	})
	return out, err
}
func (s *AgentService) listWorkspaceMembers(ctx domain.Context, p domain.Principal, w uuid.UUID, cursor string, limit int) (domain.AgentPage[domain.WorkspaceMember], error) {
	out := domain.AgentPage[domain.WorkspaceMember]{Items: []domain.WorkspaceMember{}}
	c, err := agentCursor(cursor)
	if err != nil || limit < 1 || limit > 50 || w == uuid.Nil {
		return out, domain.ErrAgentInput
	}
	key, err := s.key(ctx, p, w, domain.ScopeWorkspaceRead)
	if err != nil {
		return out, err
	}
	if len(key.SceneIDs) != 0 {
		return out, domain.ErrAccessDenied
	}
	if err = s.access.RequireOwner(ctx, key.OwnerID, w); err != nil {
		return out, err
	}
	repo, ok := s.repo.(domain.AgentWorkspaceMemberRepository)
	if !ok {
		return out, domain.ErrInaccessible
	}
	rows, err := repo.WorkspaceMembers(ctx, w, c, limit+1)
	if err != nil {
		return out, err
	}
	if len(rows) > limit {
		out.NextCursor = rows[limit-1].UserID.String()
		rows = rows[:limit]
	}
	out.Items = rows
	return out, nil
}
func (s *AgentService) listScenes(ctx domain.Context, p domain.Principal, w uuid.UUID, cursor string, limit int) (domain.AgentPage[domain.AgentScene], error) {
	out := domain.AgentPage[domain.AgentScene]{Items: []domain.AgentScene{}}
	c, e := agentCursor(cursor)
	if e != nil || limit < 1 || limit > 50 {
		return out, domain.ErrAgentInput
	}
	e = s.access.WithWorkspaceLock(ctx, w, uuid.Nil, func(ctx domain.Context) error {
		k, e := s.key(ctx, p, w, domain.ScopeSceneRead)
		if e != nil {
			return e
		}
		rows, e := s.repo.Scenes(ctx, k, c, limit+1)
		if e != nil {
			return e
		}
		if len(rows) > limit {
			out.NextCursor = rows[limit-1].ID.String()
			rows = rows[:limit]
		}
		out.Items = rows
		return nil
	})
	return out, e
}
func (s *AgentService) searchScenes(ctx domain.Context, p domain.Principal, w uuid.UUID, query, cursor string, limit int) (domain.AgentPage[domain.AgentScene], error) {
	out := domain.AgentPage[domain.AgentScene]{Items: []domain.AgentScene{}}
	query = strings.TrimSpace(query)
	c, e := agentCursor(cursor)
	if e != nil || w == uuid.Nil || query == "" || utf8.RuneCountInString(query) > 100 || limit < 1 || limit > 50 {
		return out, domain.ErrAgentInput
	}
	e = s.access.WithWorkspaceLock(ctx, w, uuid.Nil, func(ctx domain.Context) error {
		k, e := s.key(ctx, p, w, domain.ScopeSceneRead)
		if e != nil {
			return e
		}
		rows, e := s.repo.SearchScenes(ctx, k, query, c, limit+1)
		if e != nil {
			return e
		}
		if len(rows) > limit {
			out.NextCursor = rows[limit-1].ID.String()
			rows = rows[:limit]
		}
		out.Items = rows
		return nil
	})
	return out, e
}
func (s *AgentService) listFolders(ctx domain.Context, p domain.Principal, w uuid.UUID, cursor string, limit int) (domain.AgentPage[domain.AgentFolder], error) {
	out := domain.AgentPage[domain.AgentFolder]{Items: []domain.AgentFolder{}}
	c, e := agentCursor(cursor)
	if e != nil || limit < 1 || limit > 50 {
		return out, domain.ErrAgentInput
	}
	e = s.access.WithWorkspaceLock(ctx, w, uuid.Nil, func(ctx domain.Context) error {
		k, e := s.key(ctx, p, w, domain.ScopeWorkspaceRead)
		if e != nil {
			return e
		}
		if len(k.SceneIDs) > 0 {
			return domain.ErrAccessDenied
		}
		rows, e := s.repo.Folders(ctx, w, c, limit+1)
		if e != nil {
			return e
		}
		if len(rows) > limit {
			out.NextCursor = rows[limit-1].ID.String()
			rows = rows[:limit]
		}
		out.Items = rows
		return nil
	})
	return out, e
}
func (s *AgentService) RequireScope(ctx domain.Context, p domain.Principal, ref domain.SceneRef, scope string) error {
	k, e := s.key(ctx, p, ref.WorkspaceID, scope)
	if e != nil {
		return e
	}
	if len(k.SceneIDs) > 0 && !slices.Contains(k.SceneIDs, ref.SceneID) {
		return domain.ErrInaccessible
	}
	_, e = s.access.Resolve(ctx, domain.UserPrincipal(k.OwnerID), ref)
	return e
}
func (s *AgentService) moveScene(ctx domain.Context, p domain.Principal, ref domain.SceneRef, folderID *uuid.UUID) (domain.AgentSceneLocation, error) {
	out := domain.AgentSceneLocation{}
	if ref.WorkspaceID == uuid.Nil || ref.SceneID == uuid.Nil || (folderID != nil && *folderID == uuid.Nil) || s.scenes == nil {
		return out, domain.ErrAgentInput
	}
	k, e := s.key(ctx, p, ref.WorkspaceID, domain.ScopeSceneMove)
	if e != nil {
		return out, e
	}
	if len(k.SceneIDs) > 0 && !slices.Contains(k.SceneIDs, ref.SceneID) {
		return out, domain.ErrInaccessible
	}
	decision, e := s.access.Resolve(ctx, domain.UserPrincipal(k.OwnerID), ref)
	if e != nil {
		return out, e
	}
	if decision.Access != domain.AccessEdit {
		return out, domain.ErrAccessDenied
	}
	if folderID != nil {
		if _, e := s.repo.Folder(ctx, ref.WorkspaceID, *folderID); e != nil {
			return out, e
		}
	}
	updated, e := s.scenes.Update(ctx, ref.WorkspaceID, k.OwnerID, ref.SceneID, nil, &folderID, nil)
	if e != nil {
		return out, e
	}
	return domain.AgentSceneLocation{SceneID: updated.ID, WorkspaceID: updated.WorkspaceID, FolderID: updated.FolderID}, nil
}
func (s *AgentService) sceneManager(ctx domain.Context, p domain.Principal, ref domain.SceneRef) (domain.AgentKey, error) {
	if ref.WorkspaceID == uuid.Nil || ref.SceneID == uuid.Nil || s.scenes == nil {
		return domain.AgentKey{}, domain.ErrAgentInput
	}
	k, e := s.key(ctx, p, ref.WorkspaceID, domain.ScopeSceneManage)
	if e != nil {
		return k, e
	}
	if len(k.SceneIDs) > 0 && !slices.Contains(k.SceneIDs, ref.SceneID) {
		return k, domain.ErrInaccessible
	}
	decision, e := s.access.Resolve(ctx, domain.UserPrincipal(k.OwnerID), ref)
	if e != nil {
		return k, e
	}
	if decision.Access != domain.AccessEdit {
		return k, domain.ErrAccessDenied
	}
	return k, nil
}
func agentSceneMetadata(scene *domain.Scene) domain.AgentSceneMetadata {
	return domain.AgentSceneMetadata{ID: scene.ID, WorkspaceID: scene.WorkspaceID, Title: scene.Title, IsStarred: scene.IsStarred, ContentVersion: scene.ContentVersion}
}
func (s *AgentService) renameScene(ctx domain.Context, p domain.Principal, ref domain.SceneRef, title string) (domain.AgentSceneMetadata, error) {
	title = strings.TrimSpace(title)
	if title == "" || utf8.RuneCountInString(title) > 200 {
		return domain.AgentSceneMetadata{}, domain.ErrAgentInput
	}
	k, e := s.sceneManager(ctx, p, ref)
	if e != nil {
		return domain.AgentSceneMetadata{}, e
	}
	scene, e := s.scenes.Update(ctx, ref.WorkspaceID, k.OwnerID, ref.SceneID, &title, nil, nil)
	if e != nil {
		return domain.AgentSceneMetadata{}, e
	}
	return agentSceneMetadata(scene), nil
}
func (s *AgentService) setSceneStar(ctx domain.Context, p domain.Principal, ref domain.SceneRef, isStarred bool) (domain.AgentSceneMetadata, error) {
	if _, e := s.sceneManager(ctx, p, ref); e != nil {
		return domain.AgentSceneMetadata{}, e
	}
	if e := s.scenes.SetStar(ctx, ref.WorkspaceID, ref.SceneID, isStarred); e != nil {
		return domain.AgentSceneMetadata{}, e
	}
	scene, e := s.scenes.Get(ctx, ref.WorkspaceID, ref.SceneID)
	if e != nil {
		return domain.AgentSceneMetadata{}, e
	}
	return agentSceneMetadata(scene), nil
}
func (s *AgentService) trashAuthority(ctx domain.Context, p domain.Principal, ref domain.SceneRef) (domain.AgentKey, error) {
	if ref.WorkspaceID == uuid.Nil {
		return domain.AgentKey{}, domain.ErrAgentInput
	}
	k, e := s.key(ctx, p, ref.WorkspaceID, domain.ScopeSceneTrash)
	if e != nil {
		return k, e
	}
	if len(k.SceneIDs) > 0 && ref.SceneID != uuid.Nil && !slices.Contains(k.SceneIDs, ref.SceneID) {
		return k, domain.ErrInaccessible
	}
	if e = s.access.RequireOwner(ctx, k.OwnerID, ref.WorkspaceID); e != nil {
		return k, e
	}
	return k, nil
}
func (s *AgentService) listTrashedScenes(ctx domain.Context, p domain.Principal, w uuid.UUID, cursor string, limit int) (domain.AgentPage[domain.AgentTrashedScene], error) {
	out := domain.AgentPage[domain.AgentTrashedScene]{Items: []domain.AgentTrashedScene{}}
	c, e := agentCursor(cursor)
	if e != nil || limit < 1 || limit > 50 {
		return out, domain.ErrAgentInput
	}
	k, e := s.trashAuthority(ctx, p, domain.SceneRef{WorkspaceID: w})
	if e != nil {
		return out, e
	}
	rows, e := s.repo.TrashedScenes(ctx, k, c, limit+1)
	if e != nil {
		return out, e
	}
	if len(rows) > limit {
		out.NextCursor = rows[limit-1].ID.String()
		rows = rows[:limit]
	}
	out.Items = rows
	return out, nil
}
func (s *AgentService) setSceneTrashed(ctx domain.Context, p domain.Principal, ref domain.SceneRef, trashed bool) (domain.AgentSceneTrashStatus, error) {
	if ref.SceneID == uuid.Nil || s.scenes == nil {
		return domain.AgentSceneTrashStatus{}, domain.ErrAgentInput
	}
	if _, e := s.trashAuthority(ctx, p, ref); e != nil {
		return domain.AgentSceneTrashStatus{}, e
	}
	state, e := s.repo.LifecycleScene(ctx, ref)
	if e != nil {
		return domain.AgentSceneTrashStatus{}, e
	}
	if (state.DeletedAt != nil) != trashed {
		if trashed {
			e = s.scenes.Delete(ctx, ref.WorkspaceID, ref.SceneID)
		} else {
			e = s.scenes.Restore(ctx, ref.WorkspaceID, ref.SceneID)
		}
		if e != nil {
			return domain.AgentSceneTrashStatus{}, e
		}
	}
	return domain.AgentSceneTrashStatus{ID: state.ID, WorkspaceID: state.WorkspaceID, Trashed: trashed}, nil
}
func (s *AgentService) getScene(ctx domain.Context, p domain.Principal, ref domain.SceneRef) (domain.AgentScene, error) {
	var out domain.AgentScene
	e := s.access.WithWorkspaceLock(ctx, ref.WorkspaceID, uuid.Nil, func(ctx domain.Context) error {
		if e := s.RequireScope(ctx, p, ref, domain.ScopeSceneRead); e != nil {
			return e
		}
		var e error
		out, e = s.repo.Scene(ctx, ref)
		if e != nil {
			return e
		}
		var projection struct {
			Elements []json.RawMessage `json:"elements"`
		}
		if len(out.Content) > 256*1024 || json.Unmarshal(out.Content, &projection) != nil || len(projection.Elements) > 500 {
			return domain.ErrAgentProjection
		}
		return nil
	})
	return out, e
}
func (s *AgentService) createScene(ctx domain.Context, p domain.Principal, w uuid.UUID, title string) (domain.AgentScene, error) {
	var out domain.AgentScene
	title = strings.TrimSpace(title)
	if title == "" || utf8.RuneCountInString(title) > 255 {
		return out, domain.ErrAgentInput
	}
	e := s.access.WithWorkspaceLock(ctx, w, uuid.Nil, func(ctx domain.Context) error {
		k, e := s.key(ctx, p, w, domain.ScopeSceneCreate)
		if e != nil {
			return e
		}
		if len(k.SceneIDs) > 0 {
			return domain.ErrAccessDenied
		}
		d, e := s.access.ResolveWorkspace(ctx, domain.UserPrincipal(k.OwnerID), w)
		if e != nil {
			return e
		}
		if d.Access != domain.AccessEdit {
			return domain.ErrAccessDenied
		}
		alias, e := domain.NewPublicID()
		if e != nil {
			return e
		}
		scene := domain.Scene{WriterMode: "legacy", ID: uuid.New(), PublicID: &alias, WorkspaceID: w, Title: title, Content: json.RawMessage(`{"elements":[],"appState":{},"files":{}}`), ContentVersion: 1}
		if e = s.repo.CreateScene(ctx, &scene); e != nil {
			return e
		}
		out = domain.AgentScene{ID: scene.ID, WorkspaceID: w, Title: title, Content: scene.Content, ContentVersion: 1}
		return nil
	})
	return out, e
}

func (s *AgentService) SetAssetCapabilities(assets domain.CapabilityService) { s.assets = assets }

func (s *AgentService) RequestImageUpload(ctx domain.Context, p domain.Principal, ref domain.SceneRef, request domain.AssetUploadRequest) (domain.AssetUploadResponse, error) {
	return auditedAgentResult(s, ctx, p, "request_image_upload", ref, func(ctx domain.Context) (domain.AssetUploadResponse, error) {
		if p.Kind != domain.PrincipalAgent || s.assets == nil {
			return domain.AssetUploadResponse{}, domain.ErrAccessDenied
		}
		if request.SHA256 == nil {
			return domain.AssetUploadResponse{}, domain.ErrInvalidCapability
		}
		grant, err := s.assets.CreateAssetCapability(ctx, p, ref, []domain.AssetUploadRequest{request})
		if err != nil {
			return domain.AssetUploadResponse{}, err
		}
		result, ok := grant.URLs[request.FileID]
		if !ok {
			return domain.AssetUploadResponse{}, domain.ErrInvalidCapability
		}
		result.StorageKey = ""
		return result, nil
	})
}

func (s *AgentService) FinalizeImageUpload(ctx domain.Context, p domain.Principal, ref domain.SceneRef, request domain.AssetFinalizeRequest) (domain.AssetFinalizeResponse, error) {
	result, err := s.RunAuditedRemoteOperation(ctx, p, "finalize_image_upload", ref, func(ctx domain.Context) (any, error) {
		finalizer, ok := s.assets.(domain.AssetCapabilityFinalizer)
		if p.Kind != domain.PrincipalAgent || !ok {
			return nil, domain.ErrAccessDenied
		}
		return finalizer.FinalizeAssetCapability(ctx, p, ref, request)
	})
	if err != nil {
		return domain.AssetFinalizeResponse{}, err
	}
	return result.(domain.AssetFinalizeResponse), nil
}
