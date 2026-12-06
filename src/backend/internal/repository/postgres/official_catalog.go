package postgres

import (
	"crypto/sha256"
	"devtool/internal/domain"
	"encoding/hex"
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
)

type catalogReceiptRow struct {
	WorkspaceID   uuid.UUID
	RequestID     uuid.UUID
	PrincipalKind domain.PrincipalKind
	PrincipalID   string
	PayloadHash   string
	ResponseBody  []byte
}

func (catalogReceiptRow) TableName() string { return "library_catalog_receipts" }

type catalogAuditRow struct {
	WorkspaceID   uuid.UUID
	RequestID     uuid.UUID
	LibraryItemID uuid.UUID
	Revision      int64
	PrincipalKind domain.PrincipalKind
	PrincipalID   string
}

func (catalogAuditRow) TableName() string { return "library_catalog_audit" }

func (r *LibraryRepository) InstallCatalog(ctx domain.Context, p domain.Principal, requestID uuid.UUID, item domain.LibraryItem, revision domain.LibraryRevision, provenance domain.CatalogProvenance) (domain.CatalogInstallResult, error) {
	var out domain.CatalogInstallResult
	db, err := requireCollectionTransaction(ctx, item.WorkspaceID)
	if err != nil {
		return out, err
	}
	if requestID == uuid.Nil || p.ID == "" || p.Kind != domain.PrincipalUser && p.Kind != domain.PrincipalAgent || provenance.PrincipalID != p.ID || provenance.PrincipalKind != p.Kind || provenance.WorkspaceID != item.WorkspaceID || provenance.LibraryItemID != item.ID || provenance.Revision != revision.Revision || provenance.OutputSha256 != revision.ContentHash {
		return out, domain.ErrAccessDenied
	}
	// Bind semantic input, including source and adapter identity, never random output IDs.
	payload, err := json.Marshal([]any{provenance.CatalogID, provenance.NativeItemID, provenance.SourcePath, provenance.SourceRevision, provenance.SourceSha256, provenance.OutputSha256, provenance.AdapterVersion, item.Name})
	if err != nil {
		return out, err
	}
	digest := sha256.Sum256(payload)
	hash := hex.EncodeToString(digest[:])
	var receipt catalogReceiptRow
	err = db.Where("workspace_id=? AND request_id=?", item.WorkspaceID, requestID).First(&receipt).Error
	if err == nil {
		if receipt.PrincipalKind != p.Kind || receipt.PrincipalID != p.ID || receipt.PayloadHash != hash {
			return out, domain.ErrRequestIDReused
		}
		if json.Unmarshal(receipt.ResponseBody, &out) != nil {
			return domain.CatalogInstallResult{}, domain.ErrInvalidLibrary
		}
		return out, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return out, err
	}
	stored, _, err := r.CreateRevision(ctx, item, revision, nil)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == postgresUniqueViolation && pgErr.ConstraintName == "library_items_workspace_name" {
			return out, domain.ErrLibraryNameConflict
		}
		return out, err
	}
	if err = db.Create(&provenance).Error; err != nil {
		return out, err
	}
	out = domain.CatalogInstallResult{Item: stored, Provenance: provenance, RequestID: requestID}
	body, err := json.Marshal(out)
	if err != nil {
		return domain.CatalogInstallResult{}, err
	}
	receipt = catalogReceiptRow{WorkspaceID: item.WorkspaceID, RequestID: requestID, PrincipalKind: p.Kind, PrincipalID: p.ID, PayloadHash: hash, ResponseBody: body}
	if err = db.Create(&receipt).Error; err != nil {
		return domain.CatalogInstallResult{}, err
	}
	audit := catalogAuditRow{WorkspaceID: item.WorkspaceID, RequestID: requestID, LibraryItemID: item.ID, Revision: revision.Revision, PrincipalKind: p.Kind, PrincipalID: p.ID}
	if err = db.Create(&audit).Error; err != nil {
		return domain.CatalogInstallResult{}, err
	}
	return out, nil
}
