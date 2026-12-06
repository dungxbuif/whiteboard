package usecase

import (
	"bytes"
	"context"
	"fmt"
	"github.com/go-playground/validator/v10"
	"strings"
	"time"

	"github.com/google/uuid"

	"devtool/internal/domain"
)

type assetUsecase struct {
	sceneRepo domain.SceneRepository
	assetRepo domain.SceneAssetRepository
	s3Repo    domain.S3Repository
	bucket    string
	urlExpiry time.Duration
}

func NewAssetUsecase(
	sceneRepo domain.SceneRepository,
	assetRepo domain.SceneAssetRepository,
	s3Repo domain.S3Repository,
	bucket string,
	urlExpiry time.Duration,
) *assetUsecase {
	if urlExpiry <= 0 || urlExpiry > domain.AssetCapabilityLifetime {
		urlExpiry = domain.AssetCapabilityLifetime
	}
	return &assetUsecase{
		sceneRepo: sceneRepo,
		assetRepo: assetRepo,
		s3Repo:    s3Repo,
		bucket:    bucket,
		urlExpiry: urlExpiry,
	}
}

func (u *assetUsecase) PresignUpload(ctx domain.Context, workspaceID, userID, sceneID uuid.UUID, requests []domain.AssetUploadRequest) (map[string]domain.AssetUploadResponse, error) {
	return u.PresignPrincipalUpload(ctx, domain.UserPrincipal(userID), domain.SceneRef{WorkspaceID: workspaceID, SceneID: sceneID}, requests, time.Now().Add(u.urlExpiry))
}
func (u *assetUsecase) deadline(parent time.Time) (time.Time, error) {
	now := time.Now()
	deadline := now.Add(u.urlExpiry)
	if parent.Before(deadline) {
		deadline = parent
	}
	deadline = deadline.Truncate(time.Second)
	if deadline.Sub(now) < time.Second {
		return time.Time{}, domain.ErrInvalidSceneSession
	}
	return deadline, nil
}
func assetDeadlineValid(deadline time.Time) error {
	if time.Until(deadline) < time.Second {
		return domain.ErrInvalidSceneSession
	}
	return nil
}
func assertedAssetValueMatches[T comparable](stored, asserted *T) bool {
	return asserted == nil || stored == nil || *stored == *asserted
}
func equalAssetValue[T comparable](stored, asserted *T) bool {
	return stored == nil && asserted == nil || stored != nil && asserted != nil && *stored == *asserted
}
func assetIntentMatches(asset domain.SceneAsset, request domain.AssetUploadRequest) bool {
	if asset.AssetKind != domain.SceneAssetKindExcalidrawFile || asset.MimeType != request.MimeType || asset.ByteSize != request.ByteSize {
		return false
	}
	if asset.ObjectState == domain.SceneAssetStaging {
		return equalAssetValue(asset.SHA256, request.SHA256) && equalAssetValue(asset.Width, request.Width) && equalAssetValue(asset.Height, request.Height)
	}
	return assertedAssetValueMatches(asset.SHA256, request.SHA256) && assertedAssetValueMatches(asset.Width, request.Width) && assertedAssetValueMatches(asset.Height, request.Height)
}
func (u *assetUsecase) PresignPrincipalUpload(ctx domain.Context, p domain.Principal, ref domain.SceneRef, requests []domain.AssetUploadRequest, parent time.Time) (map[string]domain.AssetUploadResponse, error) {
	if e := validateAssets(requests); e != nil {
		return nil, e
	}
	deadline, e := u.deadline(parent)
	if e != nil {
		return nil, e
	}
	constrained, ok := u.s3Repo.(domain.ScopedUploadRepository)
	if !ok {
		return nil, fmt.Errorf("object storage cannot enforce upload constraints")
	}
	attempts, ok := u.assetRepo.(domain.SceneAssetUploadRepository)
	if !ok {
		return nil, fmt.Errorf("asset repository cannot persist immutable upload attempts")
	}
	var user *uuid.UUID
	switch p.Kind {
	case domain.PrincipalUser:
		id, e := normalizedUser(p)
		if e != nil {
			return nil, e
		}
		user = &id
	case domain.PrincipalAgent:
		id, err := uuid.Parse(p.GrantID)
		if err != nil || id == uuid.Nil || p.ID != "agent:"+id.String() || p.UserID != nil {
			return nil, domain.ErrAccessDenied
		}
	case domain.PrincipalPublic:
		if p.UserID != nil || !strings.HasPrefix(p.ID, "guest:") {
			return nil, domain.ErrAccessDenied
		}
	default:
		return nil, domain.ErrAccessDenied
	}
	if _, e = u.sceneRepo.FindByID(ctx, ref.WorkspaceID, ref.SceneID); e != nil {
		return nil, e
	}
	fileIDs := make([]string, len(requests))
	for i, r := range requests {
		fileIDs[i] = r.FileID
	}
	rows, e := u.assetRepo.GetByFileIDs(ctx, ref.WorkspaceID, ref.SceneID, fileIDs)
	if e != nil {
		return nil, e
	}
	existing := make(map[string]domain.SceneAsset, len(rows))
	for _, row := range rows {
		if row.FileID != nil && row.SceneID != nil && *row.SceneID == ref.SceneID && row.WorkspaceID == ref.WorkspaceID && row.DeletedAt == nil {
			existing[*row.FileID] = row
		}
	}
	// Validate the complete batch before signing any refresh or inserting metadata.
	for _, r := range requests {
		if row, found := existing[r.FileID]; found && !assetIntentMatches(row, r) {
			return nil, domain.ErrAssetConflict
		}
	}
	result := make(map[string]domain.AssetUploadResponse, len(requests))
	for _, r := range requests {
		if e = assetDeadlineValid(deadline); e != nil {
			return nil, e
		}
		row, found := existing[r.FileID]
		if found && row.ObjectState == domain.SceneAssetReady {
			if r.SHA256 == nil || row.ObjectSHA256 == nil || *r.SHA256 != *row.ObjectSHA256 {
				return nil, domain.ErrAssetConflict
			}
			result[r.FileID] = domain.AssetUploadResponse{AssetID: row.ID, Ready: true, ExpiresAt: deadline}
			continue
		}
		if found && row.ObjectState != domain.SceneAssetLegacy && row.ObjectState != domain.SceneAssetStaging {
			return nil, domain.ErrAssetConflict
		}
		if !found {
			id := uuid.New()
			file := r.FileID
			row = domain.SceneAsset{ID: id, WorkspaceID: ref.WorkspaceID, SceneID: &ref.SceneID, UploadedBy: user, UploadedPrincipalID: p.ID, UploadedPrincipalType: string(p.Kind), AssetKind: domain.SceneAssetKindExcalidrawFile, FileID: &file, StorageBucket: u.bucket, StorageKey: fmt.Sprintf("workspaces/%s/scenes/%s/assets/reserved/%s", ref.WorkspaceID, ref.SceneID, id), MimeType: r.MimeType, ByteSize: r.ByteSize, SHA256: r.SHA256, Width: r.Width, Height: r.Height, ObjectState: domain.SceneAssetStaging}
		}
		attemptID := uuid.New()
		stagingKey := fmt.Sprintf("workspaces/%s/scenes/%s/assets/staging/%s", ref.WorkspaceID, ref.SceneID, attemptID)
		upload, headers, e := constrained.PresignUploadConstrained(ctx, row.StorageBucket, stagingKey, r.MimeType, r.ByteSize, deadline)
		if e != nil {
			return nil, e
		}
		if e = assetDeadlineValid(deadline); e != nil {
			return nil, e
		}
		attempt := domain.SceneAssetUploadAttempt{ID: attemptID, WorkspaceID: ref.WorkspaceID, SceneID: ref.SceneID, AssetID: row.ID, FileID: r.FileID, PrincipalType: string(p.Kind), PrincipalID: p.ID, StagingBucket: row.StorageBucket, StagingKey: stagingKey, ExpectedMimeType: r.MimeType, ExpectedByteSize: r.ByteSize, ExpectedSHA256: r.SHA256, GrantExpiresAt: deadline, Status: domain.SceneAssetStaging}
		if e = attempts.CreateUploadAttempt(ctx, row, attempt); e != nil {
			return nil, e
		}
		result[r.FileID] = domain.AssetUploadResponse{AssetID: row.ID, AttemptID: &attemptID, StorageKey: stagingKey, UploadUrl: upload, Headers: headers, ExpiresAt: deadline}
	}
	if e = assetDeadlineValid(deadline); e != nil {
		return nil, e
	}
	return result, nil
}

type preparedAssetUpload struct {
	Attempt   domain.SceneAssetUploadAttempt
	Asset     domain.SceneAsset
	Candidate domain.SceneAssetCopyCandidate
	Verified  verifiedRaster
	Ready     bool
}

type principalAssetPromoter interface {
	PreparePrincipalUpload(domain.Context, domain.Principal, domain.SceneRef, domain.AssetFinalizeRequest) (preparedAssetUpload, error)
	PublishPreparedUpload(domain.Context, preparedAssetUpload) (domain.AssetFinalizeResponse, error)
	MarkPreparedUploadRepair(domain.Context, preparedAssetUpload)
}

func (u *assetUsecase) FinalizePrincipalUpload(ctx domain.Context, principal domain.Principal, ref domain.SceneRef, request domain.AssetFinalizeRequest) (domain.AssetFinalizeResponse, error) {
	prepared, err := u.PreparePrincipalUpload(ctx, principal, ref, request)
	if err != nil {
		return domain.AssetFinalizeResponse{}, err
	}
	result, err := u.PublishPreparedUpload(ctx, prepared)
	if err != nil {
		u.MarkPreparedUploadRepair(ctx, prepared)
	}
	return result, err
}

func (u *assetUsecase) PreparePrincipalUpload(ctx domain.Context, principal domain.Principal, ref domain.SceneRef, request domain.AssetFinalizeRequest) (preparedAssetUpload, error) {
	var empty preparedAssetUpload
	if request.AssetID == uuid.Nil || request.AttemptID == uuid.Nil || request.FileID == "" || len(request.FileID) > 128 {
		return empty, domain.ErrInvalidCapability
	}
	if principal.Kind != domain.PrincipalUser && principal.Kind != domain.PrincipalPublic && principal.Kind != domain.PrincipalAgent {
		return empty, domain.ErrAccessDenied
	}
	attempts, ok := u.assetRepo.(domain.SceneAssetUploadRepository)
	if !ok {
		return empty, fmt.Errorf("asset repository cannot finalize immutable upload")
	}
	objects, ok := u.s3Repo.(domain.ImmutableAssetObjectRepository)
	if !ok {
		return empty, fmt.Errorf("object storage cannot verify immutable upload")
	}
	if _, err := u.sceneRepo.FindByID(ctx, ref.WorkspaceID, ref.SceneID); err != nil {
		return empty, err
	}
	attempt, asset, err := attempts.FindUploadAttempt(ctx, ref, principal, request.AttemptID)
	if err != nil {
		return empty, err
	}
	if attempt.AssetID != request.AssetID || attempt.FileID != request.FileID || asset.ID != request.AssetID || asset.AssetKind != domain.SceneAssetKindExcalidrawFile {
		return empty, domain.ErrInaccessible
	}
	prepared := preparedAssetUpload{Attempt: attempt, Asset: asset}
	if attempt.Status == domain.SceneAssetReady {
		if asset.ObjectState != domain.SceneAssetReady || asset.ObjectSHA256 == nil || attempt.ObjectSHA256 == nil || *asset.ObjectSHA256 != *attempt.ObjectSHA256 {
			return empty, domain.ErrAssetConflict
		}
		prepared.Ready = true
		return prepared, nil
	}
	if attempt.Status != domain.SceneAssetStaging && attempt.Status != domain.SceneAssetRepair {
		return empty, domain.ErrAssetConflict
	}
	candidate := domain.SceneAssetCopyCandidate{ID: uuid.New(), AttemptID: attempt.ID, StorageBucket: asset.StorageBucket,
		StorageKey: fmt.Sprintf("workspaces/%s/scenes/%s/assets/final/%s", ref.WorkspaceID, ref.SceneID, uuid.New())}
	if err := attempts.BeginCopyCandidate(ctx, attempt, candidate); err != nil {
		return empty, err
	}
	prepared.Candidate = candidate
	garbage := func(err error) (preparedAssetUpload, error) {
		_ = attempts.MarkCopyCandidateGarbage(ctx, candidate.ID)
		_ = attempts.MarkUploadAttemptRepair(ctx, attempt.ID)
		return empty, err
	}
	bounded, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	staged, err := objects.ReadExportObject(bounded, attempt.StagingBucket, attempt.StagingKey, domain.MaxAssetBytes)
	if err != nil {
		return garbage(err)
	}
	verified, err := verifyRasterUpload(staged, domain.AssetUploadRequest{FileID: attempt.FileID, MimeType: attempt.ExpectedMimeType, ByteSize: attempt.ExpectedByteSize, SHA256: attempt.ExpectedSHA256, Width: asset.Width, Height: asset.Height})
	if err != nil {
		return garbage(err)
	}
	if err = objects.CopyObject(bounded, attempt.StagingBucket, attempt.StagingKey, candidate.StorageBucket, candidate.StorageKey); err != nil {
		return garbage(err)
	}
	finalBytes, err := objects.ReadExportObject(bounded, candidate.StorageBucket, candidate.StorageKey, domain.MaxAssetBytes)
	if err != nil {
		return garbage(err)
	}
	if !bytes.Equal(staged, finalBytes) {
		return garbage(domain.ErrAssetConflict)
	}
	prepared.Verified = verified
	return prepared, nil
}

func (u *assetUsecase) PublishPreparedUpload(ctx domain.Context, prepared preparedAssetUpload) (domain.AssetFinalizeResponse, error) {
	var empty domain.AssetFinalizeResponse
	if prepared.Ready {
		if prepared.Asset.ObjectSHA256 == nil {
			return empty, domain.ErrAssetConflict
		}
		return domain.AssetFinalizeResponse{AssetID: prepared.Asset.ID, SHA256: *prepared.Asset.ObjectSHA256}, nil
	}
	attempts, ok := u.assetRepo.(domain.SceneAssetUploadRepository)
	if !ok {
		return empty, fmt.Errorf("asset repository cannot publish immutable upload")
	}
	published, err := attempts.PublishUploadAttempt(ctx, prepared.Attempt, prepared.Candidate, prepared.Verified.SHA256, prepared.Verified.Width, prepared.Verified.Height, time.Now().UTC())
	if err != nil {
		return empty, err
	}
	if published.ObjectSHA256 == nil || published.ObjectState != domain.SceneAssetReady {
		return empty, domain.ErrAssetConflict
	}
	return domain.AssetFinalizeResponse{AssetID: published.ID, SHA256: *published.ObjectSHA256}, nil
}

func (u *assetUsecase) MarkPreparedUploadRepair(ctx domain.Context, prepared preparedAssetUpload) {
	if prepared.Ready || prepared.Attempt.ID == uuid.Nil {
		return
	}
	if attempts, ok := u.assetRepo.(domain.SceneAssetUploadRepository); ok {
		if prepared.Candidate.ID != uuid.Nil {
			_ = attempts.MarkCopyCandidateGarbage(ctx, prepared.Candidate.ID)
		}
		_ = attempts.MarkUploadAttemptRepair(ctx, prepared.Attempt.ID)
	}
}
func (u *assetUsecase) PresignView(ctx domain.Context, w, scene uuid.UUID, files []string) (map[string]domain.AssetViewResponse, error) {
	return u.PresignScopedView(ctx, domain.SceneRef{WorkspaceID: w, SceneID: scene}, files, time.Now().Add(u.urlExpiry))
}
func (u *assetUsecase) PresignScopedView(ctx domain.Context, ref domain.SceneRef, files []string, parent time.Time) (map[string]domain.AssetViewResponse, error) {
	deadline, e := u.deadline(parent)
	if e != nil {
		return nil, e
	}
	signer, ok := u.s3Repo.(domain.ScopedDownloadRepository)
	if !ok {
		return nil, fmt.Errorf("object storage cannot enforce download deadline")
	}
	if _, e = u.sceneRepo.FindByID(ctx, ref.WorkspaceID, ref.SceneID); e != nil {
		return nil, e
	}
	rows, e := u.assetRepo.GetByFileIDs(ctx, ref.WorkspaceID, ref.SceneID, files)
	if e != nil {
		return nil, e
	}
	result := make(map[string]domain.AssetViewResponse, len(rows))
	for _, row := range rows {
		if e = assetDeadlineValid(deadline); e != nil {
			return nil, e
		}
		if row.FileID == nil || row.SceneID == nil || *row.SceneID != ref.SceneID || row.WorkspaceID != ref.WorkspaceID || row.DeletedAt != nil || row.ObjectState != domain.SceneAssetReady && row.ObjectState != domain.SceneAssetLegacy && row.ObjectState != "" {
			continue
		}
		// Never cache a URL by asset ID: promotion can replace a legacy key
		// between the row read and this signature. A cached old URL would then
		// outlive the immutable ready identity.
		signed, err := signer.PresignDownloadUntil(ctx, row.StorageBucket, row.StorageKey, deadline)
		if err != nil {
			return nil, err
		}
		if err = assetDeadlineValid(deadline); err != nil {
			return nil, err
		}
		result[*row.FileID] = domain.AssetViewResponse{AssetID: row.ID, ViewUrl: signed, MimeType: row.MimeType, ExpiresAt: deadline}
	}
	if e = assetDeadlineValid(deadline); e != nil {
		return nil, e
	}
	return result, nil
}

func validateAssets(requests []domain.AssetUploadRequest) error {
	if len(requests) == 0 || len(requests) > domain.MaxAssetBatch {
		return domain.ErrInvalidCapability
	}
	seen := map[string]bool{}
	v := validator.New()
	for _, r := range requests {
		if v.Struct(r) != nil || seen[r.FileID] {
			return domain.ErrInvalidCapability
		}
		seen[r.FileID] = true
		switch r.MimeType {
		case "image/png", "image/jpeg", "image/gif", "image/webp":
		default:
			return domain.ErrInvalidCapability
		}
		if r.SHA256 != nil && v.Var(*r.SHA256, "len=64,hexadecimal,lowercase") != nil {
			return domain.ErrInvalidCapability
		}
		if r.Width != nil && (*r.Width < 1 || *r.Width > 32768) || r.Height != nil && (*r.Height < 1 || *r.Height > 32768) {
			return domain.ErrInvalidCapability
		}
	}
	return nil
}
