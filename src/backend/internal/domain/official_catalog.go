package domain

import (
	"errors"
	"github.com/google/uuid"
	"time"
)

var ErrLibraryNameConflict = errors.New("library name already exists")

type CatalogItem struct {
	Name         string  `json:"name"`
	NativeItemID string  `json:"nativeItemId"`
	Compatible   bool    `json:"compatible"`
	Reason       *string `json:"reason"`
	Artifact     string  `json:"artifact,omitempty"`
	OutputSha256 string  `json:"outputSha256,omitempty"`
}
type LibraryCatalog struct {
	CatalogID      string        `json:"catalogId"`
	SourcePath     string        `json:"sourcePath"`
	SourceRevision string        `json:"sourceRevision"`
	SourceSha256   string        `json:"sourceSha256"`
	AdapterVersion int           `json:"adapterVersion"`
	License        string        `json:"license"`
	Author         string        `json:"author"`
	NoticeURL      string        `json:"noticeUrl"`
	Items          []CatalogItem `json:"items"`
	NextOffset     *int          `json:"nextOffset,omitempty"`
}
type CatalogInstallInput struct {
	CatalogID    string    `json:"catalogId" validate:"required,max=100"`
	NativeItemID string    `json:"nativeItemId" validate:"required,max=100"`
	RequestID    uuid.UUID `json:"requestId" validate:"required"`
}
type CatalogProvenance struct {
	WorkspaceID    uuid.UUID     `json:"workspaceId"`
	LibraryItemID  uuid.UUID     `json:"libraryItemId"`
	Revision       int64         `json:"revision,string"`
	CatalogID      string        `json:"catalogId"`
	NativeItemID   string        `json:"nativeItemId"`
	SourcePath     string        `json:"sourcePath"`
	SourceRevision string        `json:"sourceRevision"`
	SourceSha256   string        `json:"sourceSha256"`
	OutputSha256   string        `json:"outputSha256"`
	AdapterVersion int           `json:"adapterVersion"`
	License        string        `json:"license"`
	Author         string        `json:"author"`
	PrincipalKind  PrincipalKind `json:"principalKind"`
	PrincipalID    string        `json:"principalId"`
	CreatedAt      time.Time     `json:"createdAt"`
}

func (CatalogProvenance) TableName() string { return "library_catalog_provenance" }

type CatalogInstallResult struct {
	Item       LibraryItem       `json:"item"`
	Provenance CatalogProvenance `json:"provenance"`
	RequestID  uuid.UUID         `json:"requestId"`
}

// CatalogInstallRepository runs only inside an authorized workspace transaction.
// It retains the real principal; OwnerID on LibraryItem remains a user ID.
type CatalogInstallRepository interface {
	InstallCatalog(Context, Principal, uuid.UUID, LibraryItem, LibraryRevision, CatalogProvenance) (CatalogInstallResult, error)
}
type CatalogUsecase interface {
	CatalogItems(Context, Principal, uuid.UUID, int, int) (LibraryCatalog, error)
	InstallCatalog(Context, Principal, uuid.UUID, CatalogInstallInput) (CatalogInstallResult, error)
}
