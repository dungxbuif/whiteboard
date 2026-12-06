package usecase

import (
	"bytes"
	"context"
	"crypto/sha256"
	"devtool/internal/domain"
	"encoding/hex"
	"encoding/json"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
)

const versionResponseBytes = 32 * 1024

type VersionService struct {
	repo         domain.SceneVersionRepository
	features     domain.FeatureService
	caps         domain.CapabilityService
	remote       domain.AgentCollabRepository
	assets       domain.ScopedAssetViewer
	assetObjects domain.ExportObjectReader
	events       versionEventService
	scenes       domain.SceneRepository
	folders      domain.FolderRepository
	stager       domain.SceneAssetCopyStager
	access       domain.AccessService
	agentRooms   duplicateAgentRoomIssuer
}

type duplicateAgentRoomIssuer interface {
	MintRoomToken(domain.Context, domain.Principal, domain.SceneRef) (domain.RoomToken, error)
	VerifyRoomToken(string) (domain.SceneSessionIdentity, error)
}

func (s *VersionService) SetAssetViewer(assets domain.ScopedAssetViewer) { s.assets = assets }
func (s *VersionService) SetVersionAssetReader(objects domain.ExportObjectReader) {
	s.assetObjects = objects
}
func (s *VersionService) SetEventService(events versionEventService) { s.events = events }
func (s *VersionService) SetDuplicateDependencies(scenes domain.SceneRepository, folders domain.FolderRepository, stager domain.SceneAssetCopyStager, access domain.AccessService) {
	s.scenes, s.folders, s.stager, s.access = scenes, folders, stager, access
}
func (s *VersionService) SetDuplicateAgentRooms(rooms duplicateAgentRoomIssuer) { s.agentRooms = rooms }

type versionEventService interface {
	AppendEvent(domain.Context, domain.EventInput) (domain.WorkspaceEvent, error)
}

func NewVersionService(repo domain.SceneVersionRepository, features domain.FeatureService, caps domain.CapabilityService, remote domain.AgentCollabRepository) *VersionService {
	return &VersionService{repo: repo, features: features, caps: caps, remote: remote}
}

// Duplicate creates a separate v1 scene from the latest durable collaboration
// materialization, then stages scene-scoped assets and rewrites their references.
func (s *VersionService) Duplicate(ctx domain.Context, principal domain.Principal, ref domain.SceneRef, title string, folderID *uuid.UUID) (*domain.Scene, error) {
	if principal.Kind != domain.PrincipalUser || principal.UserID == nil || s.scenes == nil || s.access == nil || s.stager == nil || s.caps == nil {
		return nil, domain.ErrAccessDenied
	}
	title = strings.TrimSpace(title)
	if title == "" || utf8.RuneCountInString(title) > 200 {
		return nil, domain.ErrInvalidVersionInput
	}
	decision, err := s.access.Resolve(ctx, principal, ref)
	if err != nil {
		return nil, err
	}
	if decision.Access != domain.AccessEdit && decision.Access != domain.AccessManage {
		return nil, domain.ErrAccessDenied
	}
	workspaceDecision, err := s.access.ResolveWorkspace(ctx, principal, ref.WorkspaceID)
	if err != nil {
		return nil, err
	}
	if workspaceDecision.Access != domain.AccessEdit && workspaceDecision.Access != domain.AccessManage {
		return nil, domain.ErrAccessDenied
	}
	var destinationPath string
	if folderID != nil {
		if s.folders == nil {
			return nil, domain.ErrInaccessible
		}
		folder, folderErr := s.folders.FindByID(ctx, ref.WorkspaceID, *folderID)
		if folderErr != nil || folder == nil {
			return nil, domain.ErrInaccessible
		}
		if folder.DeletedAt.Valid {
			return nil, domain.ErrInaccessible
		}
		destinationPath = folder.Path
	}
	source, err := s.scenes.FindByID(ctx, ref.WorkspaceID, ref.SceneID)
	if err != nil {
		return nil, err
	}
	content, err := s.duplicateSourceContent(ctx, principal, ref, source)
	if err != nil {
		return nil, err
	}
	copy := &domain.Scene{ID: uuid.New(), WorkspaceID: ref.WorkspaceID, FolderID: folderID, Title: title, Content: json.RawMessage(`{"elements":[],"appState":{},"files":{}}`), ContentVersion: 1, CreatedBy: principal.UserID, UpdatedBy: principal.UserID, WriterMode: "v1", PendingDuplicate: true}
	copy.DeletedAt.Time, copy.DeletedAt.Valid = time.Now(), true // invisible until staging commits
	target := domain.SceneRef{WorkspaceID: ref.WorkspaceID, SceneID: copy.ID}
	requestID := uuid.New()
	if err = s.scenes.Create(ctx, copy); err != nil {
		return s.reconcileDuplicateFailure(target, requestID, err)
	}
	result, err := s.stager.StageSceneCopy(ctx, principal, ref, target, requestID, content)
	if err == nil {
		err = ctx.Err()
	}
	if err == nil {
		copy.Content = result
		if source.WriterMode != "v2" {
			err = validateLegacyDuplicateContent(result, true)
		}
	}
	if err == nil {
		err = s.access.WithWorkspaceLock(ctx, ref.WorkspaceID, *principal.UserID, func(locked domain.Context) error {
			sceneDecision, accessErr := s.access.Resolve(locked, principal, ref)
			if accessErr != nil {
				return accessErr
			}
			if sceneDecision.Access != domain.AccessEdit && sceneDecision.Access != domain.AccessManage {
				return domain.ErrAccessDenied
			}
			workspaceDecision, accessErr := s.access.ResolveWorkspace(locked, principal, ref.WorkspaceID)
			if accessErr != nil {
				return accessErr
			}
			if workspaceDecision.Access != domain.AccessEdit && workspaceDecision.Access != domain.AccessManage {
				return domain.ErrAccessDenied
			}
			if folderID != nil {
				folder, folderErr := s.folders.FindByID(locked, ref.WorkspaceID, *folderID)
				if folderErr != nil || folder == nil || folder.DeletedAt.Valid || folder.Path != destinationPath {
					return domain.ErrInaccessible
				}
			}
			return s.scenes.PublishDuplicate(locked, copy)
		})
	}
	if err != nil {
		return s.reconcileDuplicateFailure(target, requestID, err)
	}
	copy.DeletedAt.Valid = false
	copy.PendingDuplicate = false
	copy.ContentVersion++
	return copy, nil
}

func (s *VersionService) duplicateSourceContent(ctx domain.Context, principal domain.Principal, ref domain.SceneRef, source *domain.Scene) (json.RawMessage, error) {
	if source.WriterMode != "v2" {
		return canonicalLegacyDuplicateContent(source.Content)
	}
	if s.remote == nil || s.caps == nil {
		return nil, &domain.AgentCollabError{Status: 503, Code: "UNAVAILABLE"}
	}
	grantPrincipal := principal
	if principal.Kind == domain.PrincipalAgent {
		if s.agentRooms == nil {
			return nil, &domain.AgentCollabError{Status: 503, Code: "UNAVAILABLE"}
		}
		room, err := s.agentRooms.MintRoomToken(ctx, principal, ref)
		if err != nil {
			return nil, err
		}
		identity, err := s.agentRooms.VerifyRoomToken(room.Token)
		if err != nil {
			return nil, err
		}
		if identity.Principal.Kind != domain.PrincipalAgent || identity.Principal.ID != principal.ID || identity.SceneRef != ref {
			return nil, domain.ErrAccessDenied
		}
		grantPrincipal = identity.Principal
	}
	empty := sha256.Sum256(nil)
	grant, err := s.caps.AuthorizeCommand(ctx, grantPrincipal, domain.SceneMutation{WorkspaceID: ref.WorkspaceID.String(), SceneID: ref.SceneID.String(), Action: domain.ActionSceneExport, RequestID: uuid.NewString(), PayloadHash: hex.EncodeToString(empty[:])})
	if err != nil {
		return nil, err
	}
	raw, err := s.remote.Call(ctx, "export-projection", ref, map[string]any{"grant": grant.Token, "workspaceId": ref.WorkspaceID.String(), "sceneId": ref.SceneID.String()}, 26<<20)
	if err != nil {
		return nil, err
	}
	var projection struct {
		Content json.RawMessage `json:"content"`
	}
	if json.Unmarshal(raw, &projection) != nil || len(projection.Content) == 0 {
		return nil, domain.ErrInvalidVersionInput
	}
	return projection.Content, nil
}

// Legacy promotion retains durable scene data while dropping renderer-local
// app state and inline asset bytes. Apply the same shape before copying v1.
func canonicalLegacyDuplicateContent(raw json.RawMessage) (json.RawMessage, error) {
	var original map[string]json.RawMessage
	if json.Unmarshal(raw, &original) != nil || original == nil {
		return nil, domain.ErrInvalidVersionInput
	}
	for key := range original {
		if key != "elements" && key != "appState" && key != "files" && key != "presentationOrder" {
			return nil, domain.ErrInvalidVersionInput
		}
	}
	elements := json.RawMessage(`[]`)
	if value, ok := original["elements"]; ok {
		var list []json.RawMessage
		if json.Unmarshal(value, &list) != nil || list == nil {
			return nil, domain.ErrInvalidVersionInput
		}
		elements = value
	}
	appState := map[string]json.RawMessage{}
	if value, ok := original["appState"]; ok {
		var legacy map[string]json.RawMessage
		if json.Unmarshal(value, &legacy) != nil || legacy == nil {
			return nil, domain.ErrInvalidVersionInput
		}
		for _, key := range []string{"viewBackgroundColor", "gridSize", "gridStep", "gridModeEnabled", "theme"} {
			if field, ok := legacy[key]; ok {
				appState[key] = field
			}
		}
	}
	files := map[string]map[string]json.RawMessage{}
	if value, ok := original["files"]; ok {
		var legacy map[string]json.RawMessage
		if json.Unmarshal(value, &legacy) != nil || legacy == nil {
			return nil, domain.ErrInvalidVersionInput
		}
		for id, encoded := range legacy {
			var descriptor map[string]json.RawMessage
			if json.Unmarshal(encoded, &descriptor) != nil || descriptor == nil {
				return nil, domain.ErrInvalidVersionInput
			}
			var declaredID string
			if json.Unmarshal(descriptor["id"], &declaredID) != nil || declaredID != id {
				return nil, domain.ErrInvalidVersionInput
			}
			clean := map[string]json.RawMessage{}
			for key, field := range descriptor {
				switch key {
				case "id", "mimeType", "created", "assetId", "lastRetrieved", "version":
					clean[key] = field
				case "dataURL":
					// Inline renderer cache is never copied.
				default:
					return nil, domain.ErrInvalidVersionInput
				}
			}
			files[id] = clean
		}
	}
	canonical := map[string]any{"elements": elements, "appState": appState, "files": files}
	if order, ok := original["presentationOrder"]; ok {
		canonical["presentationOrder"] = order
	}
	encoded, err := json.Marshal(canonical)
	if err != nil {
		return nil, domain.ErrInvalidVersionInput
	}
	if err := validateLegacyDuplicateContent(encoded, false); err != nil {
		return nil, err
	}
	return encoded, nil
}

func validateLegacyDuplicateContent(raw json.RawMessage, requireAssetID bool) error {
	var top map[string]json.RawMessage
	if json.Unmarshal(raw, &top) != nil || top == nil {
		return domain.ErrInvalidVersionInput
	}
	for key := range top {
		if key != "elements" && key != "appState" && key != "files" && key != "presentationOrder" {
			return domain.ErrInvalidVersionInput
		}
	}
	if order, ok := top["presentationOrder"]; ok {
		var entries []string
		if json.Unmarshal(order, &entries) != nil || entries == nil {
			return domain.ErrInvalidVersionInput
		}
	}
	var content struct {
		Elements          []json.RawMessage          `json:"elements"`
		AppState          map[string]json.RawMessage `json:"appState"`
		Files             map[string]json.RawMessage `json:"files"`
		PresentationOrder []string                   `json:"presentationOrder"`
	}
	if json.Unmarshal(raw, &content) != nil || content.Elements == nil || content.AppState == nil || content.Files == nil {
		return domain.ErrInvalidVersionInput
	}
	for key, value := range content.AppState {
		if !validDuplicateAppStateField(key, value) {
			return domain.ErrInvalidVersionInput
		}
	}
	files := make(map[string]libraryFileJSON, len(content.Files))
	for id, encoded := range content.Files {
		file, valid := validDuplicateFileDescriptor(id, encoded, requireAssetID)
		if !valid {
			return domain.ErrInvalidVersionInput
		}
		files[id] = file
	}
	if validateLibraryElements(libraryItemJSON{Elements: content.Elements, Files: files, PresentationOrder: content.PresentationOrder}) != nil {
		return domain.ErrInvalidVersionInput
	}
	for _, encoded := range content.Elements {
		if !validDuplicateNativeElement(encoded) {
			return domain.ErrInvalidVersionInput
		}
	}
	return nil
}

// The publish write may have committed before its connection returned an
// error. Read through a fresh context and claim compensation atomically before
// deleting any staged object or scene row.
func (s *VersionService) reconcileDuplicateFailure(target domain.SceneRef, requestID uuid.UUID, cause error) (*domain.Scene, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	state, err := s.scenes.FindDuplicateState(ctx, target.WorkspaceID, target.SceneID)
	if err != nil {
		return nil, &domain.DuplicateStateError{SceneID: target.SceneID, Cause: cause, Verification: err}
	}
	if state == nil {
		return nil, cause
	}
	if !state.PendingDuplicate {
		return state, nil
	}
	claimed, err := s.scenes.ClaimDuplicateCleanup(ctx, target.WorkspaceID, target.SceneID)
	if err != nil {
		return nil, &domain.DuplicateStateError{SceneID: target.SceneID, Cause: cause, Verification: err}
	}
	if !claimed {
		state, err = s.scenes.FindDuplicateState(ctx, target.WorkspaceID, target.SceneID)
		if err != nil {
			return nil, &domain.DuplicateStateError{SceneID: target.SceneID, Cause: cause, Verification: err}
		}
		if state != nil && !state.PendingDuplicate {
			return state, nil
		}
		return nil, &domain.DuplicateStateError{SceneID: target.SceneID, Cause: cause, Verification: domain.ErrInaccessible}
	}
	if err := s.stager.CleanupSceneCopy(ctx, target, requestID); err != nil {
		return nil, &domain.DuplicateCleanupError{SceneID: target.SceneID, Phase: "asset", Cause: cause, Cleanup: err}
	}
	if err := s.scenes.HardDelete(ctx, target.WorkspaceID, target.SceneID); err != nil {
		return nil, &domain.DuplicateCleanupError{SceneID: target.SceneID, Phase: "scene", Cause: cause, Cleanup: err}
	}
	return nil, cause
}

// CurrentProjection reads the durable collaboration document, including updates
// acknowledged after the last scene-row compaction.
func (s *VersionService) CurrentProjection(ctx domain.Context, principal domain.Principal, ref domain.SceneRef) (json.RawMessage, error) {
	if principal.Kind != domain.PrincipalUser || s.caps == nil {
		return nil, domain.ErrAccessDenied
	}
	if s.remote == nil {
		return nil, &domain.AgentCollabError{Status: 503, Code: "UNAVAILABLE"}
	}
	empty := sha256.Sum256(nil)
	grant, err := s.caps.AuthorizeCommand(ctx, principal, domain.SceneMutation{WorkspaceID: ref.WorkspaceID.String(), SceneID: ref.SceneID.String(), Action: domain.ActionSceneRead, RequestID: uuid.NewString(), PayloadHash: hex.EncodeToString(empty[:])})
	if err != nil {
		return nil, err
	}
	raw, err := s.remote.Call(ctx, "projection", ref, map[string]any{"grant": grant.Token, "workspaceId": ref.WorkspaceID.String(), "sceneId": ref.SceneID.String()}, 26<<20)
	if err != nil {
		return nil, err
	}
	var projection struct {
		Content json.RawMessage `json:"content"`
	}
	if json.Unmarshal(raw, &projection) != nil || len(projection.Content) == 0 || !json.Valid(projection.Content) {
		return nil, domain.ErrInvalidVersionInput
	}
	return raw, nil
}

func validVersionLabel(label *string) bool {
	return label == nil || utf8.ValidString(*label) && strings.TrimSpace(*label) == *label && utf8.RuneCountInString(*label) >= 1 && utf8.RuneCountInString(*label) <= 255
}

func validSequence(value string) bool {
	n, err := strconv.ParseInt(value, 10, 64)
	return err == nil && n >= 0 && strconv.FormatInt(n, 10) == value
}

func canonicalVersionPayload(input domain.CreateVersionInput) ([]byte, error) {
	var buffer bytes.Buffer
	encoder := json.NewEncoder(&buffer)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(input); err != nil {
		return nil, err
	}
	return bytes.TrimSuffix(buffer.Bytes(), []byte{'\n'}), nil
}

func (s *VersionService) Create(ctx domain.Context, principal domain.Principal, ref domain.SceneRef, input domain.CreateVersionInput) (domain.SceneVersion, error) {
	validPrincipal := principal.Kind == domain.PrincipalUser && principal.UserID != nil
	if principal.Kind == domain.PrincipalAgent {
		id, err := uuid.Parse(principal.GrantID)
		validPrincipal = err == nil && id != uuid.Nil && principal.UserID == nil && principal.ID == "agent:"+id.String()
		// Agent keys are rechecked by feature and mutation authority; grants still
		// need a bounded credential lifetime without requiring scene:read room access.
		if principal.CredentialExpiresAt.IsZero() {
			principal.CredentialExpiresAt = time.Now().Add(domain.MutationLifetime)
		}
	}
	if !validPrincipal || input.RequestID == uuid.Nil || !validSequence(input.ExpectedSequence) || !validVersionLabel(input.Label) || s.features == nil || s.caps == nil {
		return domain.SceneVersion{}, domain.ErrInvalidVersionInput
	}
	if err := s.features.Require(ctx, principal, ref, domain.FeatureVersionCreate); err != nil {
		return domain.SceneVersion{}, err
	}
	if s.remote == nil {
		return domain.SceneVersion{}, &domain.AgentCollabError{Status: 503, Code: "UNAVAILABLE"}
	}
	payload, err := canonicalVersionPayload(input)
	if err != nil {
		return domain.SceneVersion{}, err
	}
	digest := sha256.Sum256(payload)
	grant, err := s.caps.AuthorizeCommand(ctx, principal, domain.SceneMutation{WorkspaceID: ref.WorkspaceID.String(), SceneID: ref.SceneID.String(), Action: domain.ActionVersionCreate, RequestID: input.RequestID.String(), PayloadHash: hex.EncodeToString(digest[:]), ExpectedSequence: input.ExpectedSequence})
	if err != nil {
		return domain.SceneVersion{}, err
	}
	raw, err := s.remote.Call(ctx, "versions", ref, map[string]any{"grant": grant.Token, "workspaceId": ref.WorkspaceID.String(), "sceneId": ref.SceneID.String(), "input": input}, versionResponseBytes)
	if err != nil {
		return domain.SceneVersion{}, err
	}
	var result domain.SceneVersion
	if json.Unmarshal(raw, &result) != nil || result.ID == uuid.Nil || result.DocumentID == uuid.Nil || result.Sequence != input.ExpectedSequence {
		return domain.SceneVersion{}, domain.ErrInvalidVersionInput
	}
	result.WorkspaceID, result.SceneID = ref.WorkspaceID, ref.SceneID
	return result, nil
}

func versionCursor(raw string) (*uuid.UUID, error) {
	if raw == "" {
		return nil, nil
	}
	id, err := uuid.Parse(raw)
	if err != nil || id == uuid.Nil {
		return nil, domain.ErrInvalidVersionInput
	}
	return &id, nil
}

func (s *VersionService) List(ctx domain.Context, principal domain.Principal, ref domain.SceneRef, cursor string, limit int) (domain.VersionPage, error) {
	out := domain.VersionPage{Items: []domain.SceneVersion{}}
	if s.repo == nil || s.features == nil || limit < 1 || limit > 50 {
		return out, domain.ErrInvalidVersionInput
	}
	if err := s.features.Require(ctx, principal, ref, domain.FeatureVersionRead); err != nil {
		return out, err
	}
	c, err := versionCursor(cursor)
	if err != nil {
		return out, err
	}
	rows, err := s.repo.ListVersions(ctx, ref, c, limit+1)
	if err != nil {
		return out, err
	}
	if len(rows) > limit {
		out.NextCursor = rows[limit-1].ID.String()
		rows = rows[:limit]
	}
	out.Items = rows
	return out, nil
}

// GetRaw returns the immutable checkpoint without minting image URLs. Agent
// transports use this boundary to keep storage credentials out of tool data.
func (s *VersionService) GetRaw(ctx domain.Context, principal domain.Principal, ref domain.SceneRef, id uuid.UUID) (domain.SceneVersion, error) {
	if id == uuid.Nil || s.repo == nil || s.features == nil {
		return domain.SceneVersion{}, domain.ErrInvalidVersionInput
	}
	if err := s.features.Require(ctx, principal, ref, domain.FeatureVersionRead); err != nil {
		return domain.SceneVersion{}, err
	}
	return s.repo.Version(ctx, ref, id)
}

func (s *VersionService) CheckRaw(ctx domain.Context, principal domain.Principal, ref domain.SceneRef, id uuid.UUID) (string, error) {
	if id == uuid.Nil || s.repo == nil || s.features == nil {
		return "", domain.ErrInvalidVersionInput
	}
	if err := s.features.Require(ctx, principal, ref, domain.FeatureVersionRead); err != nil {
		return "", err
	}
	if checker, ok := s.repo.(interface {
		VersionHash(domain.Context, domain.SceneRef, uuid.UUID) (string, error)
	}); ok {
		return checker.VersionHash(ctx, ref, id)
	}
	version, err := s.repo.Version(ctx, ref, id)
	return version.Hash, err
}

// GetAssetRaw resolves one exact checkpoint pin. Rechecking authority and row
// identity after the bounded object read prevents a stale grant or concurrent
// checkpoint/asset change from releasing bytes.
func (s *VersionService) GetAssetRaw(ctx domain.Context, principal domain.Principal, ref domain.SceneRef, versionID uuid.UUID, fileID string) (domain.VersionAssetBytes, error) {
	var empty domain.VersionAssetBytes
	if versionID == uuid.Nil || fileID == "" || len(fileID) > 128 || s.repo == nil || s.assetObjects == nil {
		return empty, domain.ErrInvalidVersionInput
	}
	if _, err := s.CheckRaw(ctx, principal, ref, versionID); err != nil {
		return empty, err
	}
	pins, ok := s.repo.(interface {
		PinnedAsset(domain.Context, domain.SceneRef, uuid.UUID, string) (domain.SceneAsset, string, error)
	})
	if !ok {
		return empty, domain.ErrInaccessible
	}
	asset, versionHash, err := pins.PinnedAsset(ctx, ref, versionID, fileID)
	if err != nil {
		return empty, err
	}
	if asset.ObjectState != domain.SceneAssetReady || asset.ObjectSHA256 == nil || asset.VerifiedAt == nil || asset.ByteSize < 1 || asset.ByteSize > domain.MaxAssetBytes {
		return empty, domain.ErrInaccessible
	}
	readCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	data, err := s.assetObjects.ReadExportObject(readCtx, asset.StorageBucket, asset.StorageKey, domain.MaxAssetBytes)
	if err != nil {
		return empty, err
	}
	verified, err := verifyRasterUpload(data, domain.AssetUploadRequest{MimeType: asset.MimeType, ByteSize: asset.ByteSize, SHA256: asset.ObjectSHA256, Width: asset.Width, Height: asset.Height})
	if err != nil || verified.SHA256 != *asset.ObjectSHA256 {
		return empty, domain.ErrInaccessible
	}
	currentHash, err := s.CheckRaw(ctx, principal, ref, versionID)
	if err != nil {
		return empty, err
	}
	if currentHash != versionHash {
		return empty, domain.ErrInaccessible
	}
	current, pinHash, err := pins.PinnedAsset(ctx, ref, versionID, fileID)
	if err != nil {
		return empty, err
	}
	if pinHash != versionHash || current.ID != asset.ID || current.ObjectState != domain.SceneAssetReady || current.StorageBucket != asset.StorageBucket || current.StorageKey != asset.StorageKey || current.ObjectSHA256 == nil || *current.ObjectSHA256 != *asset.ObjectSHA256 {
		return empty, domain.ErrInaccessible
	}
	return domain.VersionAssetBytes{Bytes: data, MimeType: asset.MimeType, SHA256: verified.SHA256, VersionHash: versionHash}, nil
}

func (s *VersionService) Get(ctx domain.Context, principal domain.Principal, ref domain.SceneRef, id uuid.UUID) (domain.SceneVersion, error) {
	version, err := s.GetRaw(ctx, principal, ref, id)
	if err != nil {
		return domain.SceneVersion{}, err
	}
	var content struct {
		Files map[string]struct {
			AssetID  string `json:"assetId"`
			MimeType string `json:"mimeType"`
		} `json:"files"`
	}
	if json.Unmarshal(version.Content, &content) != nil {
		return domain.SceneVersion{}, domain.ErrInvalidVersionInput
	}
	if len(content.Files) == 0 {
		return version, nil
	}
	if s.assets == nil {
		return domain.SceneVersion{}, domain.ErrInaccessible
	}
	files := make([]string, 0, len(content.Files))
	for file := range content.Files {
		files = append(files, file)
	}
	version.Assets, err = s.assets.PresignScopedView(ctx, ref, files, time.Now().Add(5*time.Minute))
	if err != nil {
		return domain.SceneVersion{}, err
	}
	if len(version.Assets) != len(files) {
		return domain.SceneVersion{}, domain.ErrInaccessible
	}
	for fileID, historical := range content.Files {
		id, parseErr := uuid.Parse(historical.AssetID)
		view, found := version.Assets[fileID]
		if parseErr != nil || id == uuid.Nil || !found || view.AssetID != id || historical.MimeType == "" || view.MimeType != historical.MimeType {
			return domain.SceneVersion{}, domain.ErrInaccessible
		}
	}
	return version, nil
}

func (s *VersionService) SetMetadata(ctx domain.Context, principal domain.Principal, ref domain.SceneRef, id uuid.UUID, input domain.VersionMetadataInput) (domain.SceneVersion, error) {
	if id == uuid.Nil || input.RequestID == uuid.Nil || input.ExpectedRevision < 1 || input.Label == nil && input.Pinned == nil || !validVersionLabel(input.Label) || s.repo == nil || s.features == nil || s.events == nil {
		return domain.SceneVersion{}, domain.ErrInvalidVersionInput
	}
	payload, err := json.Marshal(struct {
		VersionID uuid.UUID
		Input     domain.VersionMetadataInput
	}{id, input})
	if err != nil {
		return domain.SceneVersion{}, err
	}
	actorKind := domain.EventActorUser
	if principal.Kind == domain.PrincipalAgent {
		actorKind = domain.EventActorAgent
	}
	stored, err := s.features.Mutate(ctx, principal, ref, domain.FeatureVersionCreate, input.RequestID, payload, func(txCtx domain.Context) (domain.StoredFeatureResponse, error) {
		updated, e := s.repo.SetVersionMetadata(txCtx, ref, id, input.ExpectedRevision, input.Label, input.Pinned)
		if e != nil {
			return domain.StoredFeatureResponse{}, e
		}
		if _, e = s.events.AppendEvent(txCtx, domain.EventInput{WorkspaceID: ref.WorkspaceID, SceneID: &ref.SceneID, ActorKind: actorKind, ActorID: principal.ID, Kind: "version.metadata_updated", SubjectID: id.String(), SafeMetadata: map[string]any{"versionId": id.String(), "metadataRevision": updated.MetadataRevision, "requestId": input.RequestID.String(), "labelChanged": input.Label != nil, "pinnedChanged": input.Pinned != nil}, Source: "scene_version_metadata", SourceKey: id.String() + ":revision:" + strconv.FormatInt(updated.MetadataRevision, 10)}); e != nil {
			return domain.StoredFeatureResponse{}, e
		}
		if principal.Kind == domain.PrincipalAgent {
			updated.Content, updated.Assets = nil, nil
		}
		body, e := json.Marshal(updated)
		return domain.StoredFeatureResponse{Status: 200, Body: body}, e
	})
	if err != nil {
		return domain.SceneVersion{}, err
	}
	return decodeStored[domain.SceneVersion](stored)
}

func elementIndex(raw json.RawMessage) (map[string]json.RawMessage, map[string]json.RawMessage, error) {
	var content struct {
		Elements []json.RawMessage          `json:"elements"`
		AppState map[string]json.RawMessage `json:"appState"`
	}
	if json.Unmarshal(raw, &content) != nil {
		return nil, nil, domain.ErrInvalidVersionInput
	}
	items := make(map[string]json.RawMessage, len(content.Elements))
	for _, element := range content.Elements {
		var identity struct {
			ID string `json:"id"`
		}
		if json.Unmarshal(element, &identity) != nil || identity.ID == "" {
			return nil, nil, domain.ErrInvalidVersionInput
		}
		items[identity.ID] = element
	}
	return items, content.AppState, nil
}

func equivalentJSON(left, right json.RawMessage) (bool, error) {
	var a, b any
	if json.Unmarshal(left, &a) != nil || json.Unmarshal(right, &b) != nil {
		return false, domain.ErrInvalidVersionInput
	}
	leftCanonical, leftErr := json.Marshal(a)
	rightCanonical, rightErr := json.Marshal(b)
	if leftErr != nil || rightErr != nil {
		return false, domain.ErrInvalidVersionInput
	}
	return bytes.Equal(leftCanonical, rightCanonical), nil
}

func semanticDiff(before, after json.RawMessage) (domain.SceneDiff, error) {
	result := domain.SceneDiff{AddedIDs: []string{}, RemovedIDs: []string{}, ChangedIDs: []string{}, ChangedAppStateFields: []string{}}
	a, appA, err := elementIndex(before)
	if err != nil {
		return result, err
	}
	b, appB, err := elementIndex(after)
	if err != nil {
		return result, err
	}
	for id, right := range b {
		if left, ok := a[id]; !ok {
			result.AddedIDs = append(result.AddedIDs, id)
		} else {
			equal, compareErr := equivalentJSON(left, right)
			if compareErr != nil {
				return result, compareErr
			}
			if !equal {
				result.ChangedIDs = append(result.ChangedIDs, id)
			}
		}
	}
	for id := range a {
		if _, ok := b[id]; !ok {
			result.RemovedIDs = append(result.RemovedIDs, id)
		}
	}
	keys := map[string]struct{}{}
	for key := range appA {
		keys[key] = struct{}{}
	}
	for key := range appB {
		keys[key] = struct{}{}
	}
	for key := range keys {
		left, leftOK := appA[key]
		right, rightOK := appB[key]
		equal := leftOK == rightOK
		if equal && leftOK {
			equal, err = equivalentJSON(left, right)
			if err != nil {
				return result, err
			}
		}
		if !equal {
			result.ChangedAppStateFields = append(result.ChangedAppStateFields, key)
		}
	}
	slices.Sort(result.AddedIDs)
	slices.Sort(result.RemovedIDs)
	slices.Sort(result.ChangedIDs)
	slices.Sort(result.ChangedAppStateFields)
	return result, nil
}

func (s *VersionService) Diff(ctx domain.Context, principal domain.Principal, ref domain.SceneRef, id uuid.UUID, againstSequence string) (domain.SceneDiff, error) {
	if id == uuid.Nil || !validSequence(againstSequence) || s.repo == nil || s.features == nil || s.caps == nil {
		return domain.SceneDiff{}, domain.ErrInvalidVersionInput
	}
	if err := s.features.Require(ctx, principal, ref, domain.FeatureVersionRead); err != nil {
		return domain.SceneDiff{}, err
	}
	if s.remote == nil {
		return domain.SceneDiff{}, &domain.AgentCollabError{Status: 503, Code: "UNAVAILABLE"}
	}
	version, err := s.repo.Version(ctx, ref, id)
	if err != nil {
		return domain.SceneDiff{}, err
	}
	grantPrincipal := principal
	if principal.Kind == domain.PrincipalAgent {
		if s.agentRooms == nil {
			return domain.SceneDiff{}, &domain.AgentCollabError{Status: 503, Code: "UNAVAILABLE"}
		}
		room, roomErr := s.agentRooms.MintRoomToken(ctx, principal, ref)
		if roomErr != nil {
			return domain.SceneDiff{}, roomErr
		}
		identity, roomErr := s.agentRooms.VerifyRoomToken(room.Token)
		if roomErr != nil {
			return domain.SceneDiff{}, roomErr
		}
		if identity.Principal.Kind != domain.PrincipalAgent || identity.Principal.ID != principal.ID || identity.SceneRef != ref {
			return domain.SceneDiff{}, domain.ErrAccessDenied
		}
		grantPrincipal = identity.Principal
	}
	empty := sha256.Sum256(nil)
	grant, err := s.caps.AuthorizeCommand(ctx, grantPrincipal, domain.SceneMutation{WorkspaceID: ref.WorkspaceID.String(), SceneID: ref.SceneID.String(), Action: domain.ActionSceneRead, RequestID: uuid.NewString(), PayloadHash: hex.EncodeToString(empty[:])})
	if err != nil {
		return domain.SceneDiff{}, err
	}
	raw, err := s.remote.Call(ctx, "version-diff-projection", ref, map[string]any{"grant": grant.Token, "workspaceId": ref.WorkspaceID.String(), "sceneId": ref.SceneID.String()}, 26<<20)
	if err != nil {
		return domain.SceneDiff{}, err
	}
	if err := s.features.Require(ctx, principal, ref, domain.FeatureVersionRead); err != nil {
		return domain.SceneDiff{}, err
	}
	if _, err := s.caps.AuthorizeCommand(ctx, grantPrincipal, domain.SceneMutation{WorkspaceID: ref.WorkspaceID.String(), SceneID: ref.SceneID.String(), Action: domain.ActionSceneRead, RequestID: uuid.NewString(), PayloadHash: hex.EncodeToString(empty[:])}); err != nil {
		return domain.SceneDiff{}, err
	}
	var current struct {
		Sequence string          `json:"sequence"`
		Content  json.RawMessage `json:"content"`
	}
	if json.Unmarshal(raw, &current) != nil || current.Sequence != againstSequence {
		return domain.SceneDiff{}, domain.ErrRevisionConflict
	}
	return semanticDiff(version.Content, current.Content)
}

func canonicalRestorePayload(ref domain.SceneRef, input domain.RestoreVersionInput) ([]byte, error) {
	return json.Marshal(struct {
		WorkspaceID      string    `json:"workspaceId"`
		SceneID          string    `json:"sceneId"`
		VersionID        uuid.UUID `json:"versionId"`
		RequestID        uuid.UUID `json:"requestId"`
		ExpectedSequence string    `json:"expectedSequence"`
	}{ref.WorkspaceID.String(), ref.SceneID.String(), input.VersionID, input.RequestID, input.ExpectedSequence})
}

func (s *VersionService) Restore(ctx domain.Context, principal domain.Principal, ref domain.SceneRef, input domain.RestoreVersionInput) (domain.RestoreVersionResult, error) {
	validPrincipal := principal.Kind == domain.PrincipalUser && principal.UserID != nil
	if principal.Kind == domain.PrincipalAgent {
		id, err := uuid.Parse(principal.GrantID)
		validPrincipal = err == nil && id != uuid.Nil && principal.UserID == nil && principal.ID == "agent:"+id.String()
		if input.VersionID.Version() != 4 || input.RequestID.Version() != 4 {
			return domain.RestoreVersionResult{}, domain.ErrInvalidVersionInput
		}
		// Live key authority is checked below; the signed decision has a bounded lifetime.
		if principal.CredentialExpiresAt.IsZero() {
			principal.CredentialExpiresAt = time.Now().Add(domain.MutationLifetime)
		}
	}
	if !validPrincipal || input.VersionID == uuid.Nil || input.RequestID == uuid.Nil || !validSequence(input.ExpectedSequence) || s.features == nil || s.caps == nil {
		return domain.RestoreVersionResult{}, domain.ErrInvalidVersionInput
	}
	if err := s.features.Require(ctx, principal, ref, domain.FeatureVersionRestore); err != nil {
		return domain.RestoreVersionResult{}, err
	}
	if s.remote == nil {
		return domain.RestoreVersionResult{}, &domain.AgentCollabError{Status: 503, Code: "UNAVAILABLE"}
	}
	payload, err := canonicalRestorePayload(ref, input)
	if err != nil {
		return domain.RestoreVersionResult{}, err
	}
	digest := sha256.Sum256(payload)
	grant, err := s.caps.AuthorizeCommand(ctx, principal, domain.SceneMutation{WorkspaceID: ref.WorkspaceID.String(), SceneID: ref.SceneID.String(), Action: domain.ActionVersionRestore, RequestID: input.RequestID.String(), PayloadHash: hex.EncodeToString(digest[:]), ExpectedSequence: input.ExpectedSequence})
	if err != nil {
		return domain.RestoreVersionResult{}, err
	}
	raw, err := s.remote.Call(ctx, "version-restore", ref, map[string]any{"grant": grant.Token, "workspaceId": ref.WorkspaceID.String(), "sceneId": ref.SceneID.String(), "input": input}, versionResponseBytes)
	if err != nil {
		return domain.RestoreVersionResult{}, err
	}
	var out domain.RestoreVersionResult
	if json.Unmarshal(raw, &out) != nil || out.RequestID != input.RequestID || out.PreRestoreVersionID == uuid.Nil || !validSequence(out.Sequence) || out.StateVector == "" {
		return domain.RestoreVersionResult{}, domain.ErrInvalidVersionInput
	}
	return out, nil
}
