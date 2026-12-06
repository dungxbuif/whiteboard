package domain

import (
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"time"
)

var ErrAgentCredential = errors.New("invalid agent credential")
var ErrAgentInput = errors.New("invalid agent input")
var ErrAgentProjection = errors.New("scene projection exceeds limit")
var ErrAgentDuplicateInProgress = errors.New("agent scene duplicate in progress")
var ErrAgentDuplicateRepair = errors.New("agent scene duplicate needs repair")

const (
	ScopeActivityRead            = "activity:read"
	ScopeWorkspaceRead           = "workspace:read"
	ScopeWorkspaceSettingsManage = "workspace:settings:manage"
	ScopeWorkspaceMembersManage  = "workspace:members:manage"
	ScopeWorkspaceInvitesManage  = "workspace:invites:manage"
	ScopeCollectionRead          = "collection:read"
	ScopeCollectionManage        = "collection:manage"
	ScopeLibraryRead             = "library:read"
	ScopeLibraryManage           = "library:manage"
	ScopeLibraryInsert           = "library:insert"
	ScopeFolderManage            = "folder:manage"
	ScopeCommentRead             = "comment:read"
	ScopeCommentWrite            = "comment:write"
	ScopeSceneRead               = "scene:read"
	ScopeSceneCreate             = "scene:create"
	ScopeSceneWrite              = "scene:write"
	ScopeSceneMove               = "scene:move"
	ScopeSceneManage             = "scene:manage"
	ScopeSceneTrash              = "scene:trash"
	ScopeSceneExport             = "scene:export"
	ScopeSceneDuplicate          = "scene:duplicate"
	ScopeSceneShare              = "scene:share"
	ScopeScenePermissionsManage  = "scene:permissions:manage"
	ScopeVersionRead             = "version:read"
	ScopeVersionManage           = "version:manage"
	ScopeVersionRestore          = "version:restore"
)

type AgentTargets struct {
	WorkspaceID uuid.UUID   `json:"workspaceId"`
	SceneIDs    []uuid.UUID `json:"sceneIds"`
}
type AgentKey struct {
	ID          uuid.UUID   `json:"id"`
	WorkspaceID uuid.UUID   `json:"workspaceId"`
	OwnerID     uuid.UUID   `json:"ownerId"`
	Scopes      []string    `json:"scopes" gorm:"serializer:json"`
	SceneIDs    []uuid.UUID `json:"sceneIds" gorm:"serializer:json"`
	TokenHash   string      `json:"-"`
	CreatedAt   time.Time   `json:"createdAt"`
	RevokedAt   *time.Time  `json:"revokedAt"`
}
type KeyOnce struct {
	AgentKey
	Key string `json:"key"`
}
type AgentPage[T any] struct {
	Items      []T    `json:"items"`
	NextCursor string `json:"nextCursor,omitempty"`
}
type AgentMemberRoleResult struct {
	WorkspaceID uuid.UUID     `json:"workspaceId"`
	UserID      uuid.UUID     `json:"userId"`
	Role        WorkspaceRole `json:"role"`
}
type AgentMemberRemovalResult struct {
	WorkspaceID uuid.UUID `json:"workspaceId"`
	UserID      uuid.UUID `json:"userId"`
	Removed     bool      `json:"removed"`
}
type AgentWorkspace struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
}
type AgentCollection struct {
	ID          uuid.UUID `json:"id"`
	WorkspaceID uuid.UUID `json:"workspaceId"`
	Name        string    `json:"name"`
	Revision    int64     `json:"revision,string"`
	SceneCount  int       `json:"sceneCount"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}
type AgentCollectionDetail struct {
	AgentCollection
	Scenes []CollectionScene `json:"scenes"`
}
type AgentCollectionRepository interface {
	WorkspaceCollections(Context, uuid.UUID, uuid.UUID, int) ([]AgentCollection, error)
	WorkspaceCollection(Context, uuid.UUID, uuid.UUID) (AgentCollectionDetail, error)
}
type AgentCollectionSceneRepository interface {
	AvailableCollectionScene(Context, SceneRef) error
}
type AgentFolder struct {
	ID          uuid.UUID  `json:"id"`
	WorkspaceID uuid.UUID  `json:"workspaceId"`
	ParentID    *uuid.UUID `json:"parentId"`
	Name        string     `json:"name"`
	IsStarred   bool       `json:"isStarred"`
	Depth       int        `json:"-"`
}
type AgentFolderCreateReceipt struct {
	WorkspaceID uuid.UUID
	KeyID       uuid.UUID
	RequestID   uuid.UUID
	PayloadHash string
	Response    AgentFolder
}
type AgentFolderCreateReceiptRepository interface {
	FindFolderCreateReceipt(Context, uuid.UUID, uuid.UUID, uuid.UUID) (AgentFolderCreateReceipt, bool, error)
	SaveFolderCreateReceipt(Context, AgentFolderCreateReceipt) error
}
type AgentTrashedFolder struct {
	ID               uuid.UUID  `json:"id"`
	WorkspaceID      uuid.UUID  `json:"workspaceId"`
	ParentID         *uuid.UUID `json:"parentId"`
	Name             string     `json:"name"`
	DeletedAt        *time.Time `json:"deletedAt"`
	RestoreSupported bool       `json:"restoreSupported"`
}
type AgentFolderLifecycle struct {
	ID               uuid.UUID
	WorkspaceID      uuid.UUID
	DeletedAt        *time.Time
	RestoreSupported bool
}
type AgentFolderTrashStatus struct {
	ID          uuid.UUID `json:"id"`
	WorkspaceID uuid.UUID `json:"workspaceId"`
	Trashed     bool      `json:"trashed"`
}
type AgentFolderLifecycleRepository interface {
	TrashedFolders(Context, uuid.UUID, uuid.UUID, int) ([]AgentTrashedFolder, error)
	LifecycleFolder(Context, uuid.UUID, uuid.UUID) (AgentFolderLifecycle, error)
}
type AgentSceneLocation struct {
	SceneID     uuid.UUID  `json:"sceneId"`
	WorkspaceID uuid.UUID  `json:"workspaceId"`
	FolderID    *uuid.UUID `json:"folderId"`
}
type AgentSceneMetadata struct {
	ID             uuid.UUID `json:"id"`
	WorkspaceID    uuid.UUID `json:"workspaceId"`
	Title          string    `json:"title"`
	IsStarred      bool      `json:"isStarred"`
	ContentVersion int64     `json:"contentVersion"`
}
type AgentTrashedScene struct {
	ID             uuid.UUID  `json:"id"`
	WorkspaceID    uuid.UUID  `json:"workspaceId"`
	Title          string     `json:"title"`
	ContentVersion int64      `json:"contentVersion"`
	DeletedAt      *time.Time `json:"deletedAt,omitempty"`
}
type AgentSceneTrashStatus struct {
	ID          uuid.UUID `json:"id"`
	WorkspaceID uuid.UUID `json:"workspaceId"`
	Trashed     bool      `json:"trashed"`
}
type AgentScene struct {
	ID             uuid.UUID       `json:"id"`
	WorkspaceID    uuid.UUID       `json:"workspaceId"`
	Title          string          `json:"title"`
	Content        json.RawMessage `json:"content,omitempty"`
	ContentVersion int64           `json:"contentVersion"`
}
type AgentAccessRepository interface {
	AgentSceneState(Context, Principal, SceneRef) (AccessDecision, error)
}
type AgentRepository interface {
	Create(Context, *AgentKey) error
	FindHash(Context, string) (AgentKey, error)
	FindActive(Context, uuid.UUID) (AgentKey, error)
	List(Context, uuid.UUID) ([]AgentKey, error)
	Revoke(Context, uuid.UUID, uuid.UUID) error
	Workspace(Context, uuid.UUID) (AgentWorkspace, error)
	Folders(Context, uuid.UUID, uuid.UUID, int) ([]AgentFolder, error)
	Folder(Context, uuid.UUID, uuid.UUID) (AgentFolder, error)
	Scenes(Context, AgentKey, uuid.UUID, int) ([]AgentScene, error)
	SearchScenes(Context, AgentKey, string, uuid.UUID, int) ([]AgentScene, error)
	TrashedScenes(Context, AgentKey, uuid.UUID, int) ([]AgentTrashedScene, error)
	LifecycleScene(Context, SceneRef) (AgentTrashedScene, error)
	Scene(Context, SceneRef) (AgentScene, error)
	CreateScene(Context, *Scene) error
}

type AgentWorkspacePolicyRepository interface {
	WorkspacePolicy(Context, uuid.UUID) (WorkspaceFeaturePolicy, error)
}
type AgentWorkspaceMemberRepository interface {
	WorkspaceMembers(Context, uuid.UUID, uuid.UUID, int) ([]WorkspaceMember, error)
}
type AgentInvitationRepository interface {
	PendingInvitations(Context, uuid.UUID, uuid.UUID, int) ([]Invitation, error)
}
type AgentInvitationRevocation struct {
	WorkspaceID uuid.UUID `json:"workspaceId"`
	InviteID    uuid.UUID `json:"inviteId"`
	Revoked     bool      `json:"revoked"`
}
type AgentSceneOverrideResult struct {
	WorkspaceID uuid.UUID      `json:"workspaceId"`
	SceneID     uuid.UUID      `json:"sceneId"`
	UserID      uuid.UUID      `json:"userId"`
	Role        *WorkspaceRole `json:"role"`
}

type AgentDuplicateResult struct {
	ID             uuid.UUID  `json:"id"`
	WorkspaceID    uuid.UUID  `json:"workspaceId"`
	FolderID       *uuid.UUID `json:"folderId"`
	Title          string     `json:"title"`
	ContentVersion int64      `json:"contentVersion"`
}

type AgentDuplicateReceipt struct {
	WorkspaceID      uuid.UUID
	KeyID            uuid.UUID
	RequestID        uuid.UUID
	SourceSceneID    uuid.UUID
	TargetSceneID    uuid.UUID
	FolderID         *uuid.UUID
	Title            string
	PayloadHash      string
	SourceWriterMode string
	SourceContent    json.RawMessage
	State            string
	LeaseUntil       *time.Time
	LeaseToken       *uuid.UUID
	UpdatedAt        time.Time
	Response         *AgentDuplicateResult
}

type AgentDuplicateReceiptRepository interface {
	FindDuplicateReceipt(Context, uuid.UUID, uuid.UUID, uuid.UUID) (AgentDuplicateReceipt, bool, error)
	ReserveDuplicateReceipt(Context, AgentDuplicateReceipt) (bool, error)
	ClaimDuplicateReceipt(Context, uuid.UUID, uuid.UUID, uuid.UUID, uuid.UUID) (bool, error)
	MarkDuplicateRetryable(Context, uuid.UUID, uuid.UUID, uuid.UUID) error
	BeginDuplicateCleanup(Context, uuid.UUID, uuid.UUID, uuid.UUID, uuid.UUID) (bool, error)
	BeginExpiredDuplicateCleanup(Context, uuid.UUID, uuid.UUID, uuid.UUID, uuid.UUID) (bool, error)
	ClaimStaleDuplicateRepair(Context, uuid.UUID, uuid.UUID, uuid.UUID) (bool, error)
	MarkDuplicatePublished(Context, uuid.UUID, uuid.UUID, uuid.UUID, uuid.UUID, AgentDuplicateResult) error
}

type AgentDuplicateMaintenanceRepository interface {
	ListStaleDuplicateReceipts(Context, int) ([]AgentDuplicateReceipt, error)
}

type AgentScopeRepository interface {
	RequireAgentScope(Context, Principal, SceneRef, string) error
}

// AgentAuditCorrelationKey carries only a validated transport correlation UUID.
// It is diagnostic metadata and is never an authorization input.
type AgentAuditCorrelationKey struct{}
type AgentOperationAudit struct {
	ID                   uuid.UUID
	CorrelationID        uuid.UUID
	KeyID                uuid.UUID
	PrincipalID          string
	WorkspaceID          uuid.UUID
	RequestedWorkspaceID *uuid.UUID
	SceneID              *uuid.UUID
	Tool                 string
	Scope                string
	Outcome              string
	FailureClass         string
	LatencyMs            int64
	Provenance           string
	CreatedAt            time.Time
}

func (AgentOperationAudit) TableName() string { return "agent_operation_audit" }

type AgentAuditRepository interface {
	FindAuditKey(Context, uuid.UUID) (AgentKey, error)
	RecordOperation(Context, *AgentOperationAudit) error
	RecordOperationFailure(Context, *AgentOperationAudit) error
}

var ErrAgentAuditUnavailable = errors.New("agent audit unavailable")

var ErrAgentAuditCompletionUncertain = errors.New("agent operation audit completion uncertain")

// AgentCollabRepository talks only to the configured private runtime ingress.
type AgentCollabRepository interface {
	Call(Context, string, SceneRef, map[string]any, int64) (json.RawMessage, error)
}
type AgentCollabError struct {
	Status int
	Code   string
}

func (e *AgentCollabError) Error() string { return e.Code }
