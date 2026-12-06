package usecase

import (
	"context"
	"crypto/sha256"
	"devtool/internal/domain"
	"encoding/hex"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
)

type versionPinStub struct {
	versionRepoStub
	asset domain.SceneAsset
	hash  string
}

func (s *versionPinStub) PinnedAsset(_ domain.Context, _ domain.SceneRef, _ uuid.UUID, _ string) (domain.SceneAsset, string, error) {
	return s.asset, s.hash, nil
}

type versionObjectStub struct {
	bytes []byte
	after func()
}

func (s *versionObjectStub) ReadExportObject(_ domain.Context, _, _ string, _ int64) ([]byte, error) {
	if s.after != nil {
		s.after()
	}
	return s.bytes, nil
}

func TestVersionAssetRequiresReadyVerifiedPinAndCurrentAuthority(t *testing.T) {
	bytes := testPNG(t, 2, 2)
	digest := sha256.Sum256(bytes)
	sha := hex.EncodeToString(digest[:])
	ref := domain.SceneRef{WorkspaceID: uuid.New(), SceneID: uuid.New()}
	versionID := uuid.New()
	fileID := "file-1"
	now := time.Now()
	repo := &versionPinStub{versionRepoStub: versionRepoStub{version: domain.SceneVersion{ID: versionID, Hash: sha}}, hash: sha, asset: domain.SceneAsset{ID: uuid.New(), ObjectState: domain.SceneAssetReady, ObjectSHA256: &sha, VerifiedAt: &now, StorageBucket: "bucket", StorageKey: "final", MimeType: "image/png", ByteSize: int64(len(bytes))}}
	features := &versionFeatureStub{}
	objects := &versionObjectStub{bytes: bytes}
	service := NewVersionService(repo, features, nil, nil)
	service.SetVersionAssetReader(objects)
	principal := domain.UserPrincipal(uuid.New())
	got, err := service.GetAssetRaw(context.Background(), principal, ref, versionID, fileID)
	if err != nil || string(got.Bytes) != string(bytes) || got.SHA256 != sha || got.VersionHash != sha || got.MimeType != "image/png" {
		t.Fatalf("verified asset=%+v err=%v", got, err)
	}
	repo.asset.ObjectState = domain.SceneAssetLegacy
	if _, err := service.GetAssetRaw(context.Background(), principal, ref, versionID, fileID); !errors.Is(err, domain.ErrInaccessible) {
		t.Fatalf("legacy pin err=%v", err)
	}
	repo.asset.ObjectState = domain.SceneAssetReady
	objects.bytes = append([]byte{}, bytes...)
	objects.bytes[len(objects.bytes)-1] ^= 1
	if _, err := service.GetAssetRaw(context.Background(), principal, ref, versionID, fileID); !errors.Is(err, domain.ErrInaccessible) {
		t.Fatalf("corrupt bytes err=%v", err)
	}
	objects.bytes = bytes
	objects.after = func() { features.err = domain.ErrAccessDenied }
	if _, err := service.GetAssetRaw(context.Background(), principal, ref, versionID, fileID); !errors.Is(err, domain.ErrAccessDenied) {
		t.Fatalf("revoked after read err=%v", err)
	}
}
