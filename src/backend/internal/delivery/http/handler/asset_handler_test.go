package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/uuid"

	"devtool/internal/domain"
)

type mockAssetUsecase struct {
	domain.AssetUsecase
}

type finalizeCapabilityStub struct {
	domain.CapabilityService
	principal domain.Principal
	ref       domain.SceneRef
	request   domain.AssetFinalizeRequest
}

func (s *finalizeCapabilityStub) FinalizeAssetCapability(_ domain.Context, p domain.Principal, ref domain.SceneRef, request domain.AssetFinalizeRequest) (domain.AssetFinalizeResponse, error) {
	s.principal, s.ref, s.request = p, ref, request
	return domain.AssetFinalizeResponse{AssetID: request.AssetID, SHA256: "verified"}, nil
}

func TestAssetHandler_FinalizeUploadBindsMemberScene(t *testing.T) {
	workspace, scene, user, asset, attempt := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
	stub := &finalizeCapabilityStub{}
	handler := NewAssetHandler(&mockAssetUsecase{})
	handler.SetCapabilityService(stub)
	body, _ := json.Marshal(map[string]string{"sceneId": scene.String(), "fileId": "file", "assetId": asset.String(), "attemptId": attempt.String()})
	req := httptest.NewRequest(http.MethodPost, "/assets/finalize-upload", bytes.NewReader(body))
	req.Header.Set("X-Workspace-ID", workspace.String())
	req = req.WithContext(context.WithValue(req.Context(), domain.ContextKeyUserID, user))
	response := httptest.NewRecorder()
	handler.FinalizeUpload(response, req)
	if response.Code != http.StatusOK || stub.principal.ID != user.String() || stub.ref.WorkspaceID != workspace || stub.ref.SceneID != scene || stub.request.AssetID != asset || stub.request.AttemptID != attempt || stub.request.FileID != "file" {
		t.Fatalf("member finalize was not scoped: code=%d body=%s stub=%+v", response.Code, response.Body.String(), stub)
	}
}

func (m *mockAssetUsecase) PresignUpload(ctx domain.Context, workspaceID, userID, sceneID uuid.UUID, assets []domain.AssetUploadRequest) (map[string]domain.AssetUploadResponse, error) {
	result := make(map[string]domain.AssetUploadResponse)
	for _, a := range assets {
		result[a.FileID] = domain.AssetUploadResponse{
			AssetID:    uuid.New(),
			UploadUrl:  "https://mock.upload/" + a.FileID,
			StorageKey: "mock-key",
			ExpiresAt:  time.Now().Add(time.Hour),
		}
	}
	return result, nil
}

func (m *mockAssetUsecase) PresignView(ctx domain.Context, workspaceID, sceneID uuid.UUID, fileIDs []string) (map[string]domain.AssetViewResponse, error) {
	result := make(map[string]domain.AssetViewResponse)
	for _, fid := range fileIDs {
		result[fid] = domain.AssetViewResponse{
			AssetID:   uuid.New(),
			ViewUrl:   "https://mock.view/" + fid,
			MimeType:  "image/png",
			ExpiresAt: time.Now().Add(time.Hour),
		}
	}
	return result, nil
}

func TestAssetHandler_PresignUpload(t *testing.T) {
	ucase := &mockAssetUsecase{}
	h := NewAssetHandler(ucase)

	workspaceID := uuid.New()
	userID := uuid.New()
	sceneID := uuid.New()

	body, _ := json.Marshal(map[string]interface{}{
		"sceneId": sceneID.String(),
		"assets": []map[string]interface{}{
			{"fileId": "file1", "mimeType": "image/png", "byteSize": 100},
		},
	})
	req := httptest.NewRequest("POST", "/assets/presign-upload", bytes.NewBuffer(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Workspace-ID", workspaceID.String())

	ctx := context.WithValue(req.Context(), domain.ContextKeyUserID, userID)
	req = req.WithContext(ctx)

	rr := httptest.NewRecorder()
	h.PresignUpload(rr, req)

	if rr.Code != http.StatusOK {
		t.Errorf("expected status 200, got %d", rr.Code)
	}

	var res map[string]map[string]domain.AssetUploadResponse
	json.Unmarshal(rr.Body.Bytes(), &res)

	urls, ok := res["urls"]
	if !ok || len(urls) != 1 {
		t.Fatalf("expected 1 url, got %v", urls)
	}
	if urls["file1"].UploadUrl != "https://mock.upload/file1" {
		t.Errorf("unexpected upload url: %s", urls["file1"].UploadUrl)
	}
}

func TestAssetHandler_PresignView(t *testing.T) {
	ucase := &mockAssetUsecase{}
	h := NewAssetHandler(ucase)

	workspaceID := uuid.New()
	userID := uuid.New()
	sceneID := uuid.New()

	body, _ := json.Marshal(map[string]interface{}{
		"sceneId": sceneID.String(),
		"fileIds": []string{"file1", "file2"},
	})
	req := httptest.NewRequest("POST", "/assets/presign-view", bytes.NewBuffer(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Workspace-ID", workspaceID.String())

	ctx := context.WithValue(req.Context(), domain.ContextKeyUserID, userID)
	req = req.WithContext(ctx)

	rr := httptest.NewRecorder()
	h.PresignView(rr, req)

	if rr.Code != http.StatusOK {
		t.Errorf("expected status 200, got %d", rr.Code)
	}

	var res map[string]map[string]domain.AssetViewResponse
	json.Unmarshal(rr.Body.Bytes(), &res)

	urls, ok := res["urls"]
	if !ok || len(urls) != 2 {
		t.Fatalf("expected 2 urls, got %v", urls)
	}
	if urls["file1"].ViewUrl != "https://mock.view/file1" {
		t.Errorf("unexpected view url: %s", urls["file1"].ViewUrl)
	}
}
