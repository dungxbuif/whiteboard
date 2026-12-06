package domain

import (
	"errors"
	"github.com/golang-jwt/jwt/v5"
	"time"
)

const (
	MutationAudience              = "whiteboard-mutation"
	MutationPurpose               = "mutation-decision"
	MutationLifetime              = 15 * time.Second
	AssetCapabilityLifetime       = time.Minute
	MaxAssetBytes           int64 = 10 * 1024 * 1024
	MaxAssetBatch                 = 100
	ActionSceneUpdate             = "scene:update"
	ActionSceneCommand            = "scene:command"
	ActionSceneRead               = "scene:read"
	ActionSceneExport             = "scene:export"
	ActionVersionCreate           = "version:create"
	ActionVersionRestore          = "version:restore"
	ActionLibraryInsert           = "library:insert"
)

var ErrInvalidCapability = errors.New("invalid capability request")
var ErrAssetConflict = errors.New("file ID already has incompatible asset metadata")

type SceneMutation struct {
	WorkspaceID      string `json:"workspaceId" validate:"required,uuid"`
	SceneID          string `json:"sceneId" validate:"required,uuid"`
	Action           string `json:"action" validate:"required,oneof=scene:update scene:command scene:read scene:export version:create version:restore library:insert"`
	RequestID        string `json:"requestId" validate:"required,min=1,max=128,ascii"`
	PayloadHash      string `json:"payloadHash" validate:"required,len=64,hexadecimal,lowercase"`
	ExpectedSequence string `json:"expectedSequence,omitempty"`
}
type MutationClaims struct {
	jwt.RegisteredClaims
	Purpose string `json:"purpose"`
	SceneMutation
	PrincipalType PrincipalKind `json:"principalType"`
	PrincipalID   string        `json:"principalId"`
	GrantID       string        `json:"grantId"`
	GrantVersion  string        `json:"grantVersion,omitempty"`
	Access        string        `json:"access"`
	ACLVersion    string        `json:"aclVersion"`
	SessionID     string        `json:"sid,omitempty"`
	AuthMethod    string        `json:"authMethod,omitempty"`
}
type SignedGrant struct {
	Token     string    `json:"token"`
	ExpiresAt time.Time `json:"expiresAt"`
}
type AssetGrant struct {
	URLs      map[string]AssetUploadResponse `json:"urls"`
	ExpiresAt time.Time                      `json:"expiresAt"`
}
type CapabilityService interface {
	AuthorizeScene(Context, Principal, SceneRef, time.Duration) (time.Time, error)
	AuthorizeCommand(Context, Principal, SceneMutation) (SignedGrant, error)
	CreateAssetCapability(Context, Principal, SceneRef, []AssetUploadRequest) (AssetGrant, error)
}

type AssetCapabilityFinalizer interface {
	FinalizeAssetCapability(Context, Principal, SceneRef, AssetFinalizeRequest) (AssetFinalizeResponse, error)
}
type ScopedUploadRepository interface {
	PresignUploadConstrained(Context, string, string, string, int64, time.Time) (string, map[string]string, error)
}
type PrincipalAssetUploader interface {
	PresignPrincipalUpload(Context, Principal, SceneRef, []AssetUploadRequest, time.Time) (map[string]AssetUploadResponse, error)
}

type ScopedAssetViewer interface {
	PresignScopedView(Context, SceneRef, []string, time.Time) (map[string]AssetViewResponse, error)
}

const ContextKeyCredentialExpiry = "credential_expiry"

type ScopedDownloadRepository interface {
	PresignDownloadUntil(Context, string, string, time.Time) (string, error)
}
