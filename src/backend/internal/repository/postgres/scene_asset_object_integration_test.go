package postgres

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"image"
	"image/color"
	"image/png"
	"io"
	"net/http"
	"net/url"
	"os"
	"testing"
	"time"

	"devtool/internal/domain"
	objects "devtool/internal/repository/s3"
	"devtool/internal/usecase"
	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	sdk "github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/google/uuid"
)

func TestImmutableUploadAgainstDisposableS3(t *testing.T) {
	endpoint := os.Getenv("ASSET_S3_TEST_ENDPOINT")
	if endpoint == "" {
		t.Skip("ASSET_S3_TEST_ENDPOINT required for disposable object-store integration")
	}
	parsed, err := url.Parse(endpoint)
	if err != nil || parsed.Scheme != "http" || parsed.Hostname() != "127.0.0.1" && parsed.Hostname() != "localhost" {
		t.Fatal("refusing non-local object store")
	}
	db := accessTestDB(t, 58)
	owner, _, workspace := accessFixture(t, db)
	scene := uuid.New()
	mustExec(t, db, "INSERT INTO scenes(id,workspace_id,title,content) VALUES (?,?,'S3 integration','{}')", scene, workspace)
	client := sdk.New(sdk.Options{Region: "us-east-1", Credentials: credentials.NewStaticCredentialsProvider(os.Getenv("ASSET_S3_TEST_ACCESS"), os.Getenv("ASSET_S3_TEST_SECRET"), ""), BaseEndpoint: aws.String(endpoint), UsePathStyle: true})
	bucket := "wbassettest" + uuid.NewString()[:12]
	ctx := context.Background()
	if _, err := client.CreateBucket(ctx, &sdk.CreateBucketInput{Bucket: &bucket}); err != nil {
		t.Fatal(err)
	}
	var keys []string
	t.Cleanup(func() {
		for _, key := range keys {
			_, _ = client.DeleteObject(context.Background(), &sdk.DeleteObjectInput{Bucket: &bucket, Key: &key})
		}
		_, _ = client.DeleteBucket(context.Background(), &sdk.DeleteBucketInput{Bucket: &bucket})
	})
	storage := objects.NewS3Repository(client)
	service := usecase.NewAssetUsecase(NewSceneRepository(db), NewSceneAssetRepository(db), storage, bucket, time.Minute)
	img := image.NewRGBA(image.Rect(0, 0, 7, 11))
	img.Set(0, 0, color.RGBA{R: 255, A: 255})
	var output bytes.Buffer
	if err := png.Encode(&output, img); err != nil {
		t.Fatal(err)
	}
	data := output.Bytes()
	digest := sha256.Sum256(data)
	hash := hex.EncodeToString(digest[:])
	ref := domain.SceneRef{WorkspaceID: workspace, SceneID: scene}
	principal := domain.UserPrincipal(owner)
	req := domain.AssetUploadRequest{FileID: "real-s3-image", MimeType: "image/png", ByteSize: int64(len(data)), SHA256: &hash}
	grants, err := service.PresignPrincipalUpload(ctx, principal, ref, []domain.AssetUploadRequest{req}, time.Now().Add(time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	grant := grants[req.FileID]
	if grant.AttemptID == nil || grant.UploadUrl == "" {
		t.Fatalf("missing staging grant: %+v", grant)
	}
	keys = append(keys, grant.StorageKey)
	put := func(payload []byte) {
		t.Helper()
		httpRequest, err := http.NewRequestWithContext(ctx, http.MethodPut, grant.UploadUrl, bytes.NewReader(payload))
		if err != nil {
			t.Fatal(err)
		}
		for name, value := range grant.Headers {
			httpRequest.Header.Set(name, value)
		}
		response, err := http.DefaultClient.Do(httpRequest)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		if response.StatusCode != http.StatusOK {
			body, _ := io.ReadAll(io.LimitReader(response.Body, 1024))
			t.Fatalf("staging PUT status %d: %s", response.StatusCode, body)
		}
	}
	put(data)
	receipt, err := service.FinalizePrincipalUpload(ctx, principal, ref, domain.AssetFinalizeRequest{FileID: req.FileID, AssetID: grant.AssetID, AttemptID: *grant.AttemptID})
	if err != nil || receipt.SHA256 != hash {
		t.Fatalf("finalize=%+v err=%v", receipt, err)
	}
	rows, err := NewSceneAssetRepository(db).GetByFileIDs(ctx, workspace, scene, []string{req.FileID})
	if err != nil || len(rows) != 1 || rows[0].ObjectState != domain.SceneAssetReady || rows[0].StorageKey == grant.StorageKey {
		t.Fatalf("ready row=%+v err=%v", rows, err)
	}
	keys = append(keys, rows[0].StorageKey)
	var candidateCount int64
	if err := db.Table("scene_asset_copy_candidates").Where("attempt_id=? AND storage_bucket=? AND storage_key=? AND state='published'", *grant.AttemptID, bucket, rows[0].StorageKey).Count(&candidateCount).Error; err != nil || candidateCount != 1 {
		t.Fatalf("published S3 key lacks durable candidate: count=%d err=%v", candidateCount, err)
	}
	changed := append([]byte(nil), data...)
	changed[len(changed)-1] ^= 1
	put(changed) // A still-valid staging URL cannot target the published final key.
	late, err := storage.(domain.ExportObjectReader).ReadExportObject(ctx, bucket, grant.StorageKey, domain.MaxAssetBytes)
	if err != nil || !bytes.Equal(late, changed) {
		t.Fatalf("late PUT did not change staging bytes: got=%d err=%v", len(late), err)
	}
	verified, err := storage.(domain.ExportObjectReader).ReadExportObject(ctx, bucket, rows[0].StorageKey, domain.MaxAssetBytes)
	if err != nil || !bytes.Equal(verified, data) {
		t.Fatalf("late PUT changed final bytes: got=%d err=%v", len(verified), err)
	}
}
