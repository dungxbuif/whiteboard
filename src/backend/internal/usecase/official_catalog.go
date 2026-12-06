package usecase

import (
	"crypto/sha256"
	"devtool/internal/domain"
	"embed"
	"encoding/hex"
	"encoding/json"
	"github.com/go-playground/validator/v10"
	"github.com/google/uuid"
)

//go:embed catalogdata/*
var officialCatalogFiles embed.FS

const officialCatalogRevision = "297a349eaff859e678f78d4dbc8e68df5fce42e5"
const officialCatalogSourceHash = "281841505e2701957644385e04b481668b2c82a87e882dfb6645ce359a09d22f"
const officialCatalogID = "excalidraw-network-elements"
const officialCatalogAuthor = "samu_x86"
const officialCatalogSourcePath = "libraries/samu_x86/network-elements.excalidrawlib"
const officialCatalogLicense = "MIT"
const officialCatalogPageLimit = 50

var catalogInputValidator = validator.New()

func libraryDigest(content []byte) string {
	hash := sha256.Sum256(content)
	return hex.EncodeToString(hash[:])
}
func loadOfficialCatalog() (domain.LibraryCatalog, error) {
	var catalog domain.LibraryCatalog
	raw, err := officialCatalogFiles.ReadFile("catalogdata/manifest.json")
	if err != nil {
		return catalog, err
	}
	if json.Unmarshal(raw, &catalog) != nil || catalog.CatalogID != officialCatalogID || catalog.SourceRevision != officialCatalogRevision || catalog.SourceSha256 != officialCatalogSourceHash || catalog.SourcePath != officialCatalogSourcePath || catalog.AdapterVersion != 1 || catalog.License != officialCatalogLicense || len(catalog.Items) != 5 {
		return domain.LibraryCatalog{}, domain.ErrInvalidLibrary
	}
	catalog.Author = officialCatalogAuthor
	catalog.NoticeURL = "https://github.com/excalidraw/excalidraw-libraries/blob/" + officialCatalogRevision + "/LICENSE"
	return catalog, nil
}
func validateOfficialCatalogContent(catalog domain.LibraryCatalog, item domain.CatalogItem, content []byte) error {
	if !item.Compatible || catalog.SourceRevision != officialCatalogRevision || catalog.SourceSha256 != officialCatalogSourceHash || libraryDigest(content) != item.OutputSha256 || validateLibraryContent(content) != nil {
		return domain.ErrInvalidLibrary
	}
	var library libraryEnvelopeJSON
	if json.Unmarshal(content, &library) != nil || len(library.LibraryItems) != 1 {
		return domain.ErrInvalidLibrary
	}
	native := library.LibraryItems[0]
	if native.ID != item.NativeItemID || len(native.Elements) == 0 || len(native.Files) != 0 {
		return domain.ErrInvalidLibrary
	}
	for _, raw := range native.Elements {
		var element struct {
			Type string `json:"type"`
		}
		if json.Unmarshal(raw, &element) != nil || element.Type == "image" {
			return domain.ErrInvalidLibrary
		}
	}
	return nil
}
func officialCatalogContent(catalogID, nativeItemID string) ([]byte, error) {
	catalog, err := loadOfficialCatalog()
	if err != nil {
		return nil, err
	}
	if catalogID != catalog.CatalogID {
		return nil, domain.ErrInvalidLibrary
	}
	for _, item := range catalog.Items {
		if item.NativeItemID != nativeItemID {
			continue
		}
		if !item.Compatible || item.Artifact != item.NativeItemID+".json" {
			return nil, domain.ErrInvalidLibrary
		}
		content, err := officialCatalogFiles.ReadFile("catalogdata/" + item.Artifact)
		if err != nil {
			return nil, err
		}
		if err = validateOfficialCatalogContent(catalog, item, content); err != nil {
			return nil, err
		}
		return content, nil
	}
	return nil, domain.ErrInvalidLibrary
}
func (s *LibraryService) CatalogItems(ctx domain.Context, p domain.Principal, w uuid.UUID, offset, limit int) (domain.LibraryCatalog, error) {
	if _, _, err := s.authorize(ctx, p, w, false); err != nil {
		return domain.LibraryCatalog{}, err
	}
	catalog, err := loadOfficialCatalog()
	if err != nil {
		return catalog, err
	}
	if offset < 0 || offset > len(catalog.Items) || limit < 1 || limit > officialCatalogPageLimit {
		return domain.LibraryCatalog{}, domain.ErrInvalidLibrary
	}
	end := min(offset+limit, len(catalog.Items))
	catalog.Items = append([]domain.CatalogItem{}, catalog.Items[offset:end]...)
	if end < 5 {
		catalog.NextOffset = &end
	}
	return catalog, nil
}
func (s *LibraryService) InstallCatalog(ctx domain.Context, p domain.Principal, w uuid.UUID, in domain.CatalogInstallInput) (domain.CatalogInstallResult, error) {
	var out domain.CatalogInstallResult
	if catalogInputValidator.Struct(in) != nil || in.RequestID == uuid.Nil {
		return out, domain.ErrInvalidLibrary
	}
	user, _, err := s.authorize(ctx, p, w, true)
	if err != nil {
		return out, err
	}
	content, err := officialCatalogContent(in.CatalogID, in.NativeItemID)
	if err != nil {
		return out, err
	}
	catalog, err := loadOfficialCatalog()
	if err != nil {
		return out, err
	}
	var selected domain.CatalogItem
	for _, item := range catalog.Items {
		if item.NativeItemID == in.NativeItemID {
			selected = item
		}
	}
	repo, ok := s.repo.(domain.CatalogInstallRepository)
	if !ok {
		return out, domain.ErrAccessDenied
	}
	err = s.access.WithWorkspaceLock(ctx, w, user, func(tx domain.Context) error {
		if _, _, err := s.authorize(tx, p, w, true); err != nil {
			return err
		}
		item := domain.LibraryItem{ID: uuid.New(), WorkspaceID: w, OwnerID: user, Name: selected.Name, CurrentRevision: 1}
		revision := domain.LibraryRevision{LibraryItemID: item.ID, WorkspaceID: w, Revision: 1, Content: content, ContentHash: selected.OutputSha256, ByteSize: int64(len(content))}
		provenance := domain.CatalogProvenance{WorkspaceID: w, LibraryItemID: item.ID, Revision: 1, CatalogID: catalog.CatalogID, NativeItemID: selected.NativeItemID, SourcePath: catalog.SourcePath, SourceRevision: catalog.SourceRevision, SourceSha256: catalog.SourceSha256, OutputSha256: selected.OutputSha256, AdapterVersion: catalog.AdapterVersion, License: catalog.License, Author: catalog.Author, PrincipalKind: p.Kind, PrincipalID: p.ID}
		var err error
		out, err = repo.InstallCatalog(tx, p, in.RequestID, item, revision, provenance)
		return err
	})
	if err != nil {
		return domain.CatalogInstallResult{}, err
	}
	return out, nil
}
