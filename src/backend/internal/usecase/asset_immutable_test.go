package usecase

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"testing"
	"time"

	"devtool/internal/domain"
	"github.com/google/uuid"
)

type immutableObjectStore struct {
	mockS3Repo
	objects map[string][]byte
}

func (s *immutableObjectStore) ReadExportObject(_ domain.Context, _, key string, limit int64) ([]byte, error) {
	data, ok := s.objects[key]
	if !ok || int64(len(data)) > limit {
		return nil, domain.ErrInaccessible
	}
	return append([]byte(nil), data...), nil
}

func (s *immutableObjectStore) CopyObject(_ domain.Context, _, sourceKey, _, targetKey string) error {
	data, ok := s.objects[sourceKey]
	if !ok {
		return domain.ErrInaccessible
	}
	s.objects[targetKey] = append([]byte(nil), data...)
	return nil
}

func TestImmutableAssetUploadFinalization(t *testing.T) {
	ref := domain.SceneRef{WorkspaceID: uuid.New(), SceneID: uuid.New()}
	owner, other := domain.UserPrincipal(uuid.New()), domain.UserPrincipal(uuid.New())
	data := testPNG(t, 7, 11)
	digest := sha256.Sum256(data)
	hash := hex.EncodeToString(digest[:])
	request := domain.AssetUploadRequest{FileID: "image-1", MimeType: "image/png", ByteSize: int64(len(data)), SHA256: &hash}
	assets := &mockSceneAssetRepo{assets: map[uuid.UUID]*domain.SceneAsset{}}
	store := &immutableObjectStore{objects: map[string][]byte{}}
	service := NewAssetUsecase(&mockSceneRepo{scene: &domain.Scene{ID: ref.SceneID, WorkspaceID: ref.WorkspaceID}}, assets, store, "assets", time.Minute)
	grant, err := service.PresignPrincipalUpload(context.Background(), owner, ref, []domain.AssetUploadRequest{request}, time.Now().Add(time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	issued := grant[request.FileID]
	if issued.AttemptID == nil || issued.Ready || issued.StorageKey == assets.assets[issued.AssetID].StorageKey {
		t.Fatalf("upload grant must target a unique staging key: %+v", issued)
	}
	store.objects[issued.StorageKey] = append([]byte(nil), data...)
	finalize := domain.AssetFinalizeRequest{AssetID: issued.AssetID, AttemptID: *issued.AttemptID, FileID: request.FileID}
	if _, err := service.FinalizePrincipalUpload(context.Background(), other, ref, finalize); !errors.Is(err, domain.ErrInaccessible) {
		t.Fatalf("another principal finalized upload: %v", err)
	}
	result, err := service.FinalizePrincipalUpload(context.Background(), owner, ref, finalize)
	if err != nil || result.AssetID != issued.AssetID || result.SHA256 != hash {
		t.Fatalf("finalize=%+v err=%v", result, err)
	}
	finalKey := assets.assets[issued.AssetID].StorageKey
	if finalKey == issued.StorageKey || !bytes.Equal(store.objects[finalKey], data) {
		t.Fatal("final object did not retain verified bytes at a private key")
	}
	store.objects[issued.StorageKey] = []byte("late signed PUT to staging")
	if !bytes.Equal(store.objects[finalKey], data) {
		t.Fatal("late staging PUT changed final bytes")
	}
	repeat, err := service.FinalizePrincipalUpload(context.Background(), owner, ref, finalize)
	if err != nil || repeat != result {
		t.Fatalf("same attempt did not retain receipt: %+v %v", repeat, err)
	}
	again, err := service.PresignPrincipalUpload(context.Background(), owner, ref, []domain.AssetUploadRequest{request}, time.Now().Add(time.Minute))
	if err != nil || !again[request.FileID].Ready || again[request.FileID].UploadUrl != "" {
		t.Fatalf("ready asset minted another PUT: %+v %v", again, err)
	}
	bad := request
	badHash := hex.EncodeToString(sha256.New().Sum(nil))
	bad.SHA256 = &badHash
	if _, err := service.PresignPrincipalUpload(context.Background(), owner, ref, []domain.AssetUploadRequest{bad}, time.Now().Add(time.Minute)); !errors.Is(err, domain.ErrAssetConflict) {
		t.Fatalf("incompatible ready bytes reused: %v", err)
	}
}

func TestAgentImmutableAssetUploadFinalization(t *testing.T) {
	ref := domain.SceneRef{WorkspaceID: uuid.New(), SceneID: uuid.New()}
	id, otherID := uuid.NewString(), uuid.NewString()
	principal := domain.Principal{Kind: domain.PrincipalAgent, ID: "agent:" + id, GrantID: id}
	other := domain.Principal{Kind: domain.PrincipalAgent, ID: "agent:" + otherID, GrantID: otherID}
	data := testPNG(t, 7, 11)
	digest := sha256.Sum256(data)
	hash := hex.EncodeToString(digest[:])
	assets := &mockSceneAssetRepo{assets: map[uuid.UUID]*domain.SceneAsset{}}
	store := &immutableObjectStore{objects: map[string][]byte{}}
	service := NewAssetUsecase(&mockSceneRepo{scene: &domain.Scene{ID: ref.SceneID, WorkspaceID: ref.WorkspaceID}}, assets, store, "assets", time.Minute)
	grants, err := service.PresignPrincipalUpload(context.Background(), principal, ref, []domain.AssetUploadRequest{{FileID: "agent-image", MimeType: "image/png", ByteSize: int64(len(data)), SHA256: &hash}}, time.Now().Add(time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	grant := grants["agent-image"]
	row := assets.assets[grant.AssetID]
	if row.UploadedBy != nil || row.UploadedPrincipalID != principal.ID || row.UploadedPrincipalType != "agent" {
		t.Fatalf("wrong attribution %+v", row)
	}
	store.objects[grant.StorageKey] = data
	req := domain.AssetFinalizeRequest{FileID: "agent-image", AssetID: grant.AssetID, AttemptID: *grant.AttemptID}
	if _, err := service.FinalizePrincipalUpload(context.Background(), other, ref, req); !errors.Is(err, domain.ErrInaccessible) {
		t.Fatalf("other agent finalized: %v", err)
	}
	result, err := service.FinalizePrincipalUpload(context.Background(), principal, ref, req)
	if err != nil || result.SHA256 != hash {
		t.Fatalf("finalize %+v %v", result, err)
	}
	replay, err := service.FinalizePrincipalUpload(context.Background(), principal, ref, req)
	if err != nil || replay != result {
		t.Fatalf("replay %+v %v", replay, err)
	}
}
