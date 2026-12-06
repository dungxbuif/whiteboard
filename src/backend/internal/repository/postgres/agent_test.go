package postgres

import (
	"bytes"
	"context"
	delivery "devtool/internal/delivery/http"
	"devtool/internal/delivery/http/handler"
	"devtool/internal/delivery/http/middleware"
	"devtool/internal/domain"
	"devtool/internal/usecase"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"log"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func agentFixture(t *testing.T) (*AgentRepository, *usecase.AgentService, *usecase.AccessService, uuid.UUID, domain.SceneRef) {
	t.Helper()
	db := accessTestDB(t, 8)
	owner, _, w := accessFixture(t, db)
	scene := uuid.New()
	mustExec(t, db, "INSERT INTO scenes(id,workspace_id,title) VALUES (?,?,'Agent scene')", scene, w)
	// Migration is loaded explicitly so other workers can add non-contiguous migrations.
	if b, e := os.ReadFile("../../../migrations/000010_agent_keys.up.sql"); e == nil {
		mustExec(t, db, string(b))
	}
	invitationTable, e := os.ReadFile("../../../migrations/000011_workspace_invitations.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(invitationTable))
	assetMigration, e := os.ReadFile("../../../migrations/000012_scene_asset_capabilities.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(assetMigration))
	auditMigration, e := os.ReadFile("../../../migrations/000013_agent_operation_audit.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(auditMigration))
	for _, number := range []string{"000014_enterprise_feature_policy", "000015_workspace_events", "000016_feature_jobs", "000017_comments"} {
		migration, err := os.ReadFile("../../../migrations/" + number + ".up.sql")
		if err != nil {
			t.Fatal(err)
		}
		mustExec(t, db, string(migration))
	}
	collectionMigration, e := os.ReadFile("../../../migrations/000022_collections.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(collectionMigration))
	// The agent fixture starts from a minimal schema rather than migration 29.
	mustExec(t, db, "ALTER TABLE scenes ADD COLUMN IF NOT EXISTS writer_mode text NOT NULL DEFAULT 'v1'")
	mustExec(t, db, "ALTER TABLE scenes ADD COLUMN IF NOT EXISTS pending_duplicate boolean NOT NULL DEFAULT false")
	mustExec(t, db, "ALTER TABLE scenes ADD COLUMN IF NOT EXISTS duplicate_cleanup_started boolean NOT NULL DEFAULT false")
	addElementsMigration, e := os.ReadFile("../../../migrations/000030_agent_add_elements.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(addElementsMigration))
	folderMigration, e := os.ReadFile("../../../migrations/000031_agent_list_folders.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(folderMigration))
	moveMigration, e := os.ReadFile("../../../migrations/000032_agent_move_scene.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(moveMigration))
	layoutMigration, e := os.ReadFile("../../../migrations/000033_agent_check_layout.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(layoutMigration))
	searchMigration, e := os.ReadFile("../../../migrations/000034_agent_search_scenes.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(searchMigration))
	metadataMigration, e := os.ReadFile("../../../migrations/000035_agent_scene_metadata.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(metadataMigration))
	trashMigration, e := os.ReadFile("../../../migrations/000036_agent_scene_trash.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(trashMigration))
	folderManageMigration, e := os.ReadFile("../../../migrations/000037_agent_folder_manage.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(folderManageMigration))
	commentMigration, e := os.ReadFile("../../../migrations/000038_agent_comments.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(commentMigration))
	folderCreateMigration, e := os.ReadFile("../../../migrations/000039_agent_folder_create.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(folderCreateMigration))
	folderLifecycleMigration, e := os.ReadFile("../../../migrations/000040_agent_folder_lifecycle.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(folderLifecycleMigration))
	workspaceReadMigration, e := os.ReadFile("../../../migrations/000041_agent_workspace_read.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(workspaceReadMigration))
	duplicateMigration, e := os.ReadFile("../../../migrations/000042_agent_scene_duplicate.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(duplicateMigration))
	collectionReadMigration, e := os.ReadFile("../../../migrations/000043_agent_collection_read.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(collectionReadMigration))
	collectionManageMigration, e := os.ReadFile("../../../migrations/000044_agent_collection_manage.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(collectionManageMigration))
	contentSearchMigration, e := os.ReadFile("../../../migrations/000045_agent_scene_search.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(contentSearchMigration))
	generatedMigration, e := os.ReadFile("../../../migrations/000046_agent_generated_objects.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(generatedMigration))
	presentationMigration, e := os.ReadFile("../../../migrations/000047_agent_presentation_order.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(presentationMigration))
	shareMigration, e := os.ReadFile("../../../migrations/000048_agent_share_links.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(shareMigration))
	memberMigration, e := os.ReadFile("../../../migrations/000049_agent_member_read.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(memberMigration))
	memberManageMigration, e := os.ReadFile("../../../migrations/000050_agent_member_manage.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(memberManageMigration))
	invitationMigration, e := os.ReadFile("../../../migrations/000051_agent_invitations.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(invitationMigration))
	scenePermissionMigration, e := os.ReadFile("../../../migrations/000052_agent_scene_permissions.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(scenePermissionMigration))
	workspaceSettingsMigration, e := os.ReadFile("../../../migrations/000053_agent_workspace_settings.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(workspaceSettingsMigration))
	versionReadMigration, e := os.ReadFile("../../../migrations/000054_agent_version_read.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(versionReadMigration))
	versionContentMigration, e := os.ReadFile("../../../migrations/000055_agent_version_content.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, string(versionContentMigration))
	a, e := usecase.NewAccessService(NewAccessRepository(db))
	if e != nil {
		t.Fatal(e)
	}
	r := NewAgentRepository(db)
	s := usecase.NewAgentService(r, a)
	s.SetSceneUsecase(usecase.NewSceneUsecase(NewSceneRepository(db), NewFolderRepository(db)))
	s.SetFolderUsecase(usecase.NewFolderUsecase(NewFolderRepository(db)))
	features := usecase.NewFeatureService(NewFeatureRepository(db), a)
	s.SetWorkspaceSettings(usecase.NewWorkspaceUsecase(NewWorkspaceRepository(db)), features)
	events := usecase.NewEventService(NewEventRepository(db), a)
	s.SetCommentUsecase(usecase.NewCommentService(NewCommentRepository(db), features, a, events))
	s.SetCollectionDependencies(NewCollectionRepository(db), events)
	s.SetShareLinks(NewShareLinkRepository(db))
	s.SetInvitations(usecase.NewInvitationUsecase(NewInvitationRepository(db), a, "https://whiteboard.example.test"))
	return r, s, a, owner, domain.SceneRef{WorkspaceID: w, SceneID: scene}
}
func TestAgentVersionReadIndependentScope(t *testing.T) {
	r, agents, access, owner, ref := agentFixture(t)
	ctx := context.Background()
	features := usecase.NewFeatureService(NewFeatureRepository(r.db), access)
	versionTables, err := os.ReadFile("../../../migrations/000018_scene_versions.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, r.db, string(versionTables))
	mustExec(t, r.db, "UPDATE workspace_feature_policies SET versions_enabled=true WHERE workspace_id=?", ref.WorkspaceID)
	versions := usecase.NewVersionService(NewVersionRepository(r.db), features, nil, nil)
	agents.SetDuplicateService(versions)
	mustExec(t, r.db, `INSERT INTO scene_versions(id,workspace_id,scene_id,document_id,source_sequence,content,content_bytes,content_hash,byte_size,kind,creator_kind,creator_id,request_id,payload_hash) VALUES (?,?,?,?,0,'{}'::jsonb,convert_to('{}','UTF8'),repeat('a',64),2,'manual','user','fixture','fixture-version',repeat('b',64))`, uuid.New(), ref.WorkspaceID, ref.SceneID, uuid.New())
	mustExec(t, r.db, `INSERT INTO scene_versions(id,workspace_id,scene_id,document_id,source_sequence,content,content_bytes,content_hash,byte_size,kind,creator_kind,creator_id,request_id,payload_hash) VALUES (?,?,?,?,1,'{}'::jsonb,convert_to('{}','UTF8'),repeat('a',64),2,'manual','user','fixture','fixture-version-2',repeat('b',64))`, uuid.New(), ref.WorkspaceID, ref.SceneID, uuid.New())
	key, err := agents.CreateAgentKey(ctx, owner, []string{domain.ScopeVersionRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	p, err := agents.AuthenticateAgent(ctx, key.Key)
	if err != nil {
		t.Fatal(err)
	}
	if err = features.Require(ctx, p, ref, domain.FeatureVersionRead); err != nil {
		t.Fatalf("version-only key should read history: %v", err)
	}
	decision, err := access.Resolve(ctx, p, ref)
	if err != nil || decision.Access != domain.AccessView {
		t.Fatalf("version-only key gained edit access: %+v %v", decision, err)
	}
	page, err := agents.ListSceneVersions(ctx, p, ref, "", 1)
	if err != nil || len(page.Items) != 1 || page.NextCursor == "" || len(page.Items[0].Content) != 0 || len(page.Items[0].Assets) != 0 {
		t.Fatalf("metadata-only history: %+v %v", page, err)
	}
	rawVersion, err := agents.GetSceneVersion(ctx, p, ref, page.Items[0].ID)
	if err != nil || string(rawVersion.Content) != "{}" || len(rawVersion.Assets) != 0 {
		t.Fatalf("raw history should contain immutable JSON without signed asset URLs: %+v %v", rawVersion, err)
	}
	checkedHash, err := agents.CheckSceneVersion(ctx, p, ref, rawVersion.ID)
	if err != nil || checkedHash != rawVersion.Hash {
		t.Fatalf("version authority recheck: %q %v", checkedHash, err)
	}
	routes := handler.NewAgentHandler(agents, nil, access).Routes()
	versionPath := "/workspaces/" + ref.WorkspaceID.String() + "/scenes/" + ref.SceneID.String() + "/versions/" + rawVersion.ID.String()
	for path, wantBody := range map[string]string{versionPath: `"content":{}`, versionPath + "/authority": `"hash":"` + rawVersion.Hash + `"`} {
		request := httptest.NewRequest("GET", path, nil)
		request.Header.Set("Authorization", "Bearer "+key.Key)
		response := httptest.NewRecorder()
		routes.ServeHTTP(response, request)
		if response.Code != 200 || !strings.Contains(response.Body.String(), wantBody) || strings.Contains(response.Body.String(), "signedUrl") {
			t.Fatalf("raw version HTTP %s: %d %s", path, response.Code, response.Body.String())
		}
	}
	var contentAudit int64
	if err = r.db.Table("agent_operation_audit").Where("tool=? AND scope=?", "get_scene_version", domain.ScopeVersionRead).Count(&contentAudit).Error; err != nil || contentAudit != 4 {
		t.Fatalf("raw history audit: %d %v", contentAudit, err)
	}
	downMigration, err := os.ReadFile("../../../migrations/000055_agent_version_content.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err = r.db.Exec(string(downMigration)).Error; err == nil {
		t.Fatal("migration 55 rolled back after historical-content audit")
	}
	continued, err := agents.ListSceneVersions(ctx, p, ref, page.NextCursor, 1)
	if err != nil || len(continued.Items) != 1 || continued.NextCursor != "" || continued.Items[0].ID == page.Items[0].ID {
		t.Fatalf("history cursor: %+v %v", continued, err)
	}
	otherKey, err := agents.CreateAgentKey(ctx, owner, []string{domain.ScopeVersionRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	other, err := agents.AuthenticateAgent(ctx, otherKey.Key)
	if err != nil {
		t.Fatal(err)
	}
	otherPage, err := agents.ListSceneVersions(ctx, other, ref, "", 1)
	if err != nil || len(otherPage.Items) != 1 || otherPage.Items[0].ID != page.Items[0].ID {
		t.Fatalf("second agent history: %+v %v", otherPage, err)
	}
	var auditCount int64
	if err = r.db.Table("agent_operation_audit").Where("tool=? AND scope=?", "list_scene_versions", domain.ScopeVersionRead).Count(&auditCount).Error; err != nil || auditCount != 3 {
		t.Fatalf("version read audit: %d %v", auditCount, err)
	}
	if err = access.RequireAgentScope(ctx, p, ref, domain.ScopeSceneRead); err != domain.ErrAccessDenied {
		t.Fatalf("version scope granted scene content: %v", err)
	}
	if err = features.Require(ctx, p, domain.SceneRef{WorkspaceID: ref.WorkspaceID, SceneID: uuid.New()}, domain.FeatureVersionRead); err == nil {
		t.Fatal("scene-targeted key read another scene")
	}
	mustExec(t, r.db, "UPDATE workspace_feature_policies SET versions_enabled=false WHERE workspace_id=?", ref.WorkspaceID)
	if err = features.Require(ctx, p, ref, domain.FeatureVersionRead); err != domain.ErrFeatureDisabled {
		t.Fatalf("disabled history: %v", err)
	}
	if _, err = agents.CheckSceneVersion(ctx, p, ref, rawVersion.ID); err != domain.ErrFeatureDisabled {
		t.Fatalf("disabled artifact authority: %v", err)
	}
	if _, err = agents.ListSceneVersions(ctx, p, ref, "", 20); err != domain.ErrFeatureDisabled {
		t.Fatalf("disabled history via agent route: %v", err)
	}
	mustExec(t, r.db, "UPDATE workspace_feature_policies SET versions_enabled=true WHERE workspace_id=?", ref.WorkspaceID)
	if err = agents.RevokeKey(ctx, owner, ref.WorkspaceID, key.ID); err != nil {
		t.Fatal(err)
	}
	if err = features.Require(ctx, p, ref, domain.FeatureVersionRead); err == nil {
		t.Fatal("revoked key read history")
	}
	if _, err = agents.ListSceneVersions(ctx, p, ref, "", 20); err == nil {
		t.Fatal("revoked key listed history")
	}
	if _, err = agents.CheckSceneVersion(ctx, p, ref, rawVersion.ID); err == nil {
		t.Fatal("revoked key rechecked historical artifact")
	}
}
func TestAgentShareScopeCanTargetOneScene(t *testing.T) {
	_, agents, _, owner, ref := agentFixture(t)
	key, err := agents.CreateAgentKey(context.Background(), owner, []string{"scene:share"}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatalf("scene-targeted share key: %v", err)
	}
	if len(key.Scopes) != 1 || key.Scopes[0] != "scene:share" || len(key.SceneIDs) != 1 || key.SceneIDs[0] != ref.SceneID {
		t.Fatalf("incorrect share key target or scope: %+v", key.AgentKey)
	}
}
func TestAgentShareLinksListStartsEmpty(t *testing.T) {
	_, agents, access, owner, ref := agentFixture(t)
	key, err := agents.CreateAgentKey(context.Background(), owner, []string{"scene:share"}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	h := handler.NewAgentHandler(agents, nil, access).Routes()
	request := httptest.NewRequest("GET", "/workspaces/"+ref.WorkspaceID.String()+"/scenes/"+ref.SceneID.String()+"/share-links?limit=10", nil)
	request.Header.Set("Authorization", "Bearer "+key.Key)
	response := httptest.NewRecorder()
	h.ServeHTTP(response, request)
	if response.Code != 200 || !strings.Contains(response.Body.String(), `"items":[]`) {
		t.Fatalf("empty share page: %d %s", response.Code, response.Body.String())
	}
}
func TestAgentShareLinkAcceptsSixByteUnicodePassword(t *testing.T) {
	_, agents, access, owner, ref := agentFixture(t)
	key, err := agents.CreateAgentKey(context.Background(), owner, []string{"scene:share"}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	h := handler.NewAgentHandler(agents, nil, access).Routes()
	body := fmt.Sprintf(`{"requestId":%q,"access":"view","allowComments":false,"password":"ééé"}`, uuid.New().String())
	request := httptest.NewRequest("POST", "/workspaces/"+ref.WorkspaceID.String()+"/scenes/"+ref.SceneID.String()+"/share-links", strings.NewReader(body))
	request.Header.Set("Authorization", "Bearer "+key.Key)
	response := httptest.NewRecorder()
	h.ServeHTTP(response, request)
	if response.Code != 201 {
		t.Fatalf("six-byte password rejected: %d %s", response.Code, response.Body.String())
	}
}
func TestAgentShareLinkCreateRetryAndRevoke(t *testing.T) {
	repo, agents, access, owner, ref := agentFixture(t)
	key, err := agents.CreateAgentKey(context.Background(), owner, []string{"scene:share"}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	h := handler.NewAgentHandler(agents, nil, access).Routes()
	base := "/workspaces/" + ref.WorkspaceID.String() + "/scenes/" + ref.SceneID.String() + "/share-links"
	requestID := uuid.New()
	body := fmt.Sprintf(`{"requestId":%q,"access":"view","allowComments":true,"password":"secret-pass"}`, requestID.String())
	call := func(method, path, payload string) *httptest.ResponseRecorder {
		t.Helper()
		request := httptest.NewRequest(method, path, strings.NewReader(payload))
		request.Header.Set("Authorization", "Bearer "+key.Key)
		if payload != "" {
			request.Header.Set("Content-Type", "application/json")
		}
		response := httptest.NewRecorder()
		h.ServeHTTP(response, request)
		return response
	}
	first := call("POST", base, body)
	if first.Code != 201 {
		t.Fatalf("create link: %d %s", first.Code, first.Body.String())
	}
	var created domain.CreatedShareLink
	if err := json.Unmarshal(first.Body.Bytes(), &created); err != nil || created.Token == "" || created.ID == uuid.Nil {
		t.Fatalf("created link: %+v %v", created, err)
	}
	rooms, err := usecase.NewRoomService(NewShareLinkRepository(repo.db), access, []byte(strings.Repeat("r", 32)))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := rooms.ExchangePublicSession(context.Background(), created.Token, "wrong-pass", "Guest"); !errors.Is(err, domain.ErrSharePassword) {
		t.Fatalf("share password bypass: %v", err)
	}
	guest, err := rooms.ExchangePublicSession(context.Background(), created.Token, "secret-pass", "Guest")
	if err != nil {
		t.Fatalf("share token cannot open public session: %v", err)
	}
	identity, err := rooms.ParseSceneSession(guest.Token)
	if err != nil {
		t.Fatal(err)
	}
	if decision, err := access.Resolve(context.Background(), identity.Principal, ref); err != nil || decision.Access != domain.AccessView {
		t.Fatalf("guest view access: %+v %v", decision, err)
	}
	replay := call("POST", base, body)
	if replay.Code != 201 || !bytes.Equal(first.Body.Bytes(), replay.Body.Bytes()) {
		t.Fatalf("exact retry: %d %s", replay.Code, replay.Body.String())
	}
	changed := call("POST", base, strings.Replace(body, `"view"`, `"edit"`, 1))
	if changed.Code != 409 || !strings.Contains(changed.Body.String(), "REQUEST_ID_REUSED") {
		t.Fatalf("changed retry: %d %s", changed.Code, changed.Body.String())
	}
	listed := call("GET", base+"?limit=10", "")
	if listed.Code != 200 || !strings.Contains(listed.Body.String(), created.ID.String()) || strings.Contains(listed.Body.String(), created.Token) || strings.Contains(listed.Body.String(), "secret-pass") {
		t.Fatalf("list metadata: %d %s", listed.Code, listed.Body.String())
	}
	revoked := call("POST", base+"/"+created.ID.String()+"/revoke", "")
	if revoked.Code != 200 {
		t.Fatalf("revoke link: %d %s", revoked.Code, revoked.Body.String())
	}
	if call("POST", base+"/"+created.ID.String()+"/revoke", "").Code != 200 {
		t.Fatal("revoke retry did not converge")
	}
	if replayAfterRevoke := call("POST", base, body); replayAfterRevoke.Code != 404 {
		t.Fatalf("revoked create receipt reissued dead token: %d %s", replayAfterRevoke.Code, replayAfterRevoke.Body.String())
	}
	if _, err := rooms.MintRoomToken(context.Background(), identity.Principal, ref); err == nil {
		t.Fatal("revoked guest session retained access")
	}
	if _, err := rooms.ExchangePublicSession(context.Background(), created.Token, "secret-pass", "Guest"); err == nil {
		t.Fatal("revoked token retained access")
	}
	var count int64
	if err := repo.db.Table("share_links").Where("id=?", created.ID).Count(&count).Error; err != nil || count != 1 {
		t.Fatalf("link persisted once: %d %v", count, err)
	}
	var persisted struct {
		TokenHash    string
		PasswordHash string
	}
	if err := repo.db.Table("share_links").Select("token_hash,password_hash").Where("id=?", created.ID).Scan(&persisted).Error; err != nil || persisted.TokenHash == created.Token || persisted.PasswordHash == "secret-pass" {
		t.Fatalf("plaintext credential persisted: %v", err)
	}
	var receipt struct {
		PayloadHash string
		Response    string
	}
	if err := repo.db.Table("agent_share_link_create_receipts").Select("payload_hash,response::text AS response").Where("key_id=? AND request_id=?", key.ID, requestID).Scan(&receipt).Error; err != nil || strings.Contains(receipt.Response, created.Token) || strings.Contains(receipt.Response, "secret-pass") || receipt.PayloadHash == "" {
		t.Fatalf("receipt leaked secret: %+v %v", receipt, err)
	}
	for _, tool := range []string{"create_share_link", "list_share_links", "revoke_share_link"} {
		count = 0
		if err := repo.db.Table("agent_operation_audit").Where("key_id=? AND tool=? AND scope='scene:share' AND outcome='success'", key.ID, tool).Count(&count).Error; err != nil || count == 0 {
			t.Fatalf("missing share operation audit %s: %d %v", tool, count, err)
		}
	}
}
func TestAgentShareLinkAuthorityAndReceiptReplay(t *testing.T) {
	repo, agents, access, owner, ref := agentFixture(t)
	otherScene := uuid.New()
	mustExec(t, repo.db, "INSERT INTO scenes(id,workspace_id,title) VALUES (?,?,'Other scene')", otherScene, ref.WorkspaceID)
	share, err := agents.CreateAgentKey(context.Background(), owner, []string{"scene:share"}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	read, err := agents.CreateAgentKey(context.Background(), owner, []string{domain.ScopeSceneRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	h := handler.NewAgentHandler(agents, nil, access).Routes()
	requestID := uuid.New()
	body := fmt.Sprintf(`{"requestId":%q,"access":"view","allowComments":false}`, requestID.String())
	path := func(scene uuid.UUID) string {
		return "/workspaces/" + ref.WorkspaceID.String() + "/scenes/" + scene.String() + "/share-links"
	}
	call := func(key, method, url, payload string) *httptest.ResponseRecorder {
		t.Helper()
		request := httptest.NewRequest(method, url, strings.NewReader(payload))
		request.Header.Set("Authorization", "Bearer "+key)
		response := httptest.NewRecorder()
		h.ServeHTTP(response, request)
		return response
	}
	if response := call(read.Key, "POST", path(ref.SceneID), body); response.Code != 403 {
		t.Fatalf("read key created link: %d %s", response.Code, response.Body.String())
	}
	if response := call(share.Key, "POST", path(otherScene), body); response.Code != 404 {
		t.Fatalf("cross-scene share: %d %s", response.Code, response.Body.String())
	}
	mustExec(t, repo.db, "UPDATE scenes SET pending_duplicate=true WHERE id=?", ref.SceneID)
	if response := call(share.Key, "POST", path(ref.SceneID), body); response.Code != 404 {
		t.Fatalf("pending duplicate shared: %d %s", response.Code, response.Body.String())
	}
	mustExec(t, repo.db, "UPDATE scenes SET pending_duplicate=false WHERE id=?", ref.SceneID)
	first := call(share.Key, "POST", path(ref.SceneID), body)
	if first.Code != 201 {
		t.Fatalf("create: %d %s", first.Code, first.Body.String())
	}
	mustExec(t, repo.db, "UPDATE workspace_members SET role='editor' WHERE workspace_id=? AND user_id=?", ref.WorkspaceID, owner)
	if response := call(share.Key, "POST", path(ref.SceneID), body); response.Code != 403 {
		t.Fatalf("lost owner replayed receipt: %d %s", response.Code, response.Body.String())
	}
	mustExec(t, repo.db, "UPDATE workspace_members SET role='owner' WHERE workspace_id=? AND user_id=?", ref.WorkspaceID, owner)
	if err := agents.RevokeKey(context.Background(), owner, ref.WorkspaceID, share.ID); err != nil {
		t.Fatal(err)
	}
	if response := call(share.Key, "POST", path(ref.SceneID), body); response.Code != 401 {
		t.Fatalf("revoked key replayed receipt: %d %s", response.Code, response.Body.String())
	}
	if response := call(share.Key, "GET", path(ref.SceneID), ""); response.Code != 401 {
		t.Fatalf("revoked key listed links: %d %s", response.Code, response.Body.String())
	}
}
func TestAgentShareLinkConcurrentRetryAndIndependentKeys(t *testing.T) {
	repo, agents, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	first, err := agents.CreateAgentKey(ctx, owner, []string{"scene:share"}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	second, err := agents.CreateAgentKey(ctx, owner, []string{"scene:share"}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	a, err := agents.AuthenticateAgent(ctx, first.Key)
	if err != nil {
		t.Fatal(err)
	}
	b, err := agents.AuthenticateAgent(ctx, second.Key)
	if err != nil {
		t.Fatal(err)
	}
	requestID := uuid.New()
	input := domain.CreateShareLink{Access: "edit", AllowComments: true}
	type outcome struct {
		link domain.CreatedShareLink
		err  error
	}
	results := make(chan outcome, 2)
	for i := 0; i < 2; i++ {
		go func() {
			link, err := agents.CreateShareLink(ctx, a, first.Key, ref, requestID, input)
			results <- outcome{link, err}
		}()
	}
	left, right := <-results, <-results
	if left.err != nil || right.err != nil || left.link.ID != right.link.ID || left.link.Token != right.link.Token {
		t.Fatalf("same-key concurrent retry diverged: %+v %+v", left, right)
	}
	other, err := agents.CreateShareLink(ctx, b, second.Key, ref, requestID, input)
	if err != nil || other.ID == left.link.ID || other.Token == left.link.Token {
		t.Fatalf("independent key link: %+v %v", other, err)
	}
	var count int64
	if err := repo.db.Table("share_links").Where("workspace_id=? AND scene_id=?", ref.WorkspaceID, ref.SceneID).Count(&count).Error; err != nil || count != 2 {
		t.Fatalf("expected two links, one per key: %d %v", count, err)
	}
}
func TestAgentShareLinkMigrationDownKeepsReceiptsAndAudit(t *testing.T) {
	repo, agents, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	key, err := agents.CreateAgentKey(ctx, owner, []string{"scene:share"}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	principal, err := agents.AuthenticateAgent(ctx, key.Key)
	if err != nil {
		t.Fatal(err)
	}
	created, err := agents.CreateShareLink(ctx, principal, key.Key, ref, uuid.New(), domain.CreateShareLink{Access: "view"})
	if err != nil || created.Token == "" {
		t.Fatalf("create: %+v %v", created, err)
	}
	down, err := os.ReadFile("../../../migrations/000048_agent_share_links.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := repo.db.Exec(string(down)).Error; err == nil {
		t.Fatal("lossy share-link rollback accepted")
	}
	var count int64
	if err := repo.db.Table("agent_share_link_create_receipts").Where("link_id=?", created.ID).Count(&count).Error; err != nil || count != 1 {
		t.Fatalf("receipt lost: %d %v", count, err)
	}
	if err := repo.db.Table("agent_operation_audit").Where("tool='create_share_link' AND key_id=?", key.ID).Count(&count).Error; err != nil || count != 1 {
		t.Fatalf("audit lost: %d %v", count, err)
	}
}
func TestAgentAddElementsAuditConstraintPreservesRows(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	key, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneWrite}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	principal, err := s.AuthenticateAgent(ctx, key.Key)
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.RunAuditedRemoteOperation(ctx, principal, "add_elements", ref, func(domain.Context) (any, error) { return map[string]string{"sequence": "1"}, nil })
	if err != nil {
		t.Fatal(err)
	}
	down, err := os.ReadFile("../../../migrations/000030_agent_add_elements.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err = r.db.Exec(string(down)).Error; err == nil {
		t.Fatal("down migration erased the new audit tool value")
	}
	var count int64
	if err = r.db.Table("agent_operation_audit").Where("tool = ?", "add_elements").Count(&count).Error; err != nil || count != 1 {
		t.Fatalf("audit row lost after rejected down migration: count=%d err=%v", count, err)
	}
}
func TestAgentAddElementsAuditConstraintUpDownWithExistingRows(t *testing.T) {
	db := accessTestDB(t, 8)
	auditMigration, err := os.ReadFile("../../../migrations/000013_agent_operation_audit.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, db, string(auditMigration))
	keyID := uuid.New()
	mustExec(t, db, "INSERT INTO agent_operation_audit(correlation_id,key_id,principal_id,workspace_id,tool,scope,outcome,latency_ms) VALUES (?,?,?,?,?,?,?,?)",
		uuid.New(), keyID, "agent:"+keyID.String(), uuid.New(), "generate_diagram", domain.ScopeSceneWrite, "success", 1)
	up, err := os.ReadFile("../../../migrations/000030_agent_add_elements.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, db, string(up))
	down, err := os.ReadFile("../../../migrations/000030_agent_add_elements.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, db, string(down))
	var count int64
	if err := db.Table("agent_operation_audit").Where("tool = ?", "generate_diagram").Count(&count).Error; err != nil || count != 1 {
		t.Fatalf("existing audit row changed across up/down: count=%d err=%v", count, err)
	}
}
func TestAgentScopeIntersection(t *testing.T) {
	r, s, a, owner, ref := agentFixture(t)
	ctx := context.Background()
	k, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceRead, domain.ScopeSceneRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if e != nil {
		t.Fatalf("owner could not create scoped key: %v", e)
	}
	p, e := s.AuthenticateAgent(ctx, k.Key)
	if e != nil || p.UserID != nil || p.Kind != domain.PrincipalAgent {
		t.Fatalf("identity: %+v %v", p, e)
	}
	d, e := a.Resolve(ctx, p, ref)
	if e != nil || d.Access != "view" || d.Owner {
		t.Fatalf("read-only key exceeded scope: %+v %v", d, e)
	}
	if _, e = a.Resolve(ctx, p, domain.SceneRef{WorkspaceID: uuid.New(), SceneID: ref.SceneID}); e == nil {
		t.Fatal("key escaped workspace")
	}
	other := uuid.New()
	mustExec(t, r.db, "INSERT INTO scenes(id,workspace_id,title) VALUES (?,?,'Other')", other, ref.WorkspaceID)
	if _, e = a.Resolve(ctx, p, domain.SceneRef{WorkspaceID: ref.WorkspaceID, SceneID: other}); e == nil {
		t.Fatal("key escaped scene target")
	}
	var stored string
	r.db.Table("agent_keys").Select("token_hash").Where("id=?", k.ID).Scan(&stored)
	if len(stored) != 64 || strings.Contains(stored, k.Key) {
		t.Fatal("key not hash-only")
	}
	rows, e := r.List(ctx, ref.WorkspaceID)
	b, _ := json.Marshal(rows)
	if e != nil || strings.Contains(string(b), k.Key) || strings.Contains(string(b), stored) {
		t.Fatal("list leaks credential")
	}
	mustExec(t, r.db, "UPDATE users SET deleted_at=now() WHERE id=?", owner)
	if _, e = s.AuthenticateAgent(ctx, k.Key); e == nil {
		t.Fatal("inactive owner authenticated")
	}
	if _, e = a.Resolve(ctx, p, ref); e == nil {
		t.Fatal("inactive owner room retained access")
	}
	mustExec(t, r.db, "UPDATE users SET deleted_at=NULL WHERE id=?", owner)
	if e = r.Revoke(ctx, ref.WorkspaceID, k.ID); e != nil {
		t.Fatal(e)
	}
	if _, e = s.AuthenticateAgent(ctx, k.Key); e == nil {
		t.Fatal("revoked key authenticated")
	}
	if _, e = a.Resolve(ctx, p, ref); e == nil {
		t.Fatal("revoked key room retained access")
	}
}

func TestAgentRoomAndExactScopes(t *testing.T) {
	r, s, a, owner, ref := agentFixture(t)
	ctx := context.Background()
	k, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneWrite}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if e != nil {
		t.Fatal(e)
	}
	p, e := s.AuthenticateAgent(ctx, k.Key)
	if e != nil {
		t.Fatal(e)
	}
	if e = s.RequireScope(ctx, p, ref, domain.ScopeSceneRead); e == nil {
		t.Fatal("write implied read")
	}
	if _, e = s.CreateScene(ctx, p, ref.WorkspaceID, "Denied"); e == nil {
		t.Fatal("write implied create")
	}
	rooms, e := usecase.NewRoomService(NewShareLinkRepository(r.db), a, []byte("0123456789abcdef0123456789abcdef"))
	if e != nil {
		t.Fatal(e)
	}
	token, e := rooms.MintRoomToken(ctx, p, ref)
	if e != nil {
		t.Fatalf("agent room exchange denied: %v", e)
	}
	identity, e := rooms.VerifyRoomToken(token.Token)
	if e != nil || identity.Principal.Kind != domain.PrincipalAgent || identity.Principal.UserID != nil {
		t.Fatalf("invalid room identity: %+v %v", identity, e)
	}
	if _, e = rooms.ParseSceneSession(token.Token); e == nil {
		t.Fatal("room token used as public session")
	}
	if e = s.RevokeKey(ctx, owner, ref.WorkspaceID, k.ID); e != nil {
		t.Fatal(e)
	}
	if _, e = rooms.MintRoomToken(ctx, identity.Principal, ref); e == nil {
		t.Fatal("revoked agent room renewed")
	}
}
func TestAgentMoveScene(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	folder := uuid.New()
	mustExec(t, r.db, "INSERT INTO folders(id,workspace_id,name,path) VALUES (?,?,?,?)", folder, ref.WorkspaceID, "Destination", "/Destination")
	key, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneMove}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if e != nil {
		t.Fatal(e)
	}
	p, e := s.AuthenticateAgent(ctx, key.Key)
	if e != nil {
		t.Fatal(e)
	}
	for i := 0; i < 2; i++ {
		out, e := s.MoveScene(ctx, p, ref, &folder)
		if e != nil || out.FolderID == nil || *out.FolderID != folder {
			t.Fatalf("move %d: %+v %v", i, out, e)
		}
	}
	root, e := s.MoveScene(ctx, p, ref, nil)
	if e != nil || root.FolderID != nil {
		t.Fatalf("root: %+v %v", root, e)
	}
	second, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneMove}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if e != nil {
		t.Fatal(e)
	}
	secondPrincipal, e := s.AuthenticateAgent(ctx, second.Key)
	if e != nil {
		t.Fatal(e)
	}
	if out, e := s.MoveScene(ctx, secondPrincipal, ref, &folder); e != nil || out.FolderID == nil || *out.FolderID != folder {
		t.Fatalf("second key: %+v %v", out, e)
	}
	if _, e := s.MoveScene(ctx, p, domain.SceneRef{WorkspaceID: ref.WorkspaceID, SceneID: uuid.New()}, &folder); e != domain.ErrInaccessible {
		t.Fatalf("scene target: %v", e)
	}
	foreign := uuid.New()
	otherWorkspace := uuid.New()
	mustExec(t, r.db, "INSERT INTO workspaces(id,name,owner_id) VALUES (?,'Other',?)", otherWorkspace, owner)
	mustExec(t, r.db, "INSERT INTO folders(id,workspace_id,name,path) VALUES (?,?,?,?)", foreign, otherWorkspace, "Foreign", "/Foreign")
	if _, e := s.MoveScene(ctx, p, ref, &foreign); e != domain.ErrInaccessible {
		t.Fatalf("foreign folder: %v", e)
	}
	readOnly, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if e != nil {
		t.Fatal(e)
	}
	rp, e := s.AuthenticateAgent(ctx, readOnly.Key)
	if e != nil {
		t.Fatal(e)
	}
	if _, e := s.MoveScene(ctx, rp, ref, &folder); e != domain.ErrAccessDenied {
		t.Fatalf("scope denial: %v", e)
	}
}
func TestAgentSceneMetadataManagement(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	other := uuid.New()
	mustExec(t, r.db, "INSERT INTO scenes(id,workspace_id,title) VALUES (?,?,?)", other, ref.WorkspaceID, "Unrelated scene")
	key, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneManage}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if e != nil {
		t.Fatal(e)
	}
	p, _ := s.AuthenticateAgent(ctx, key.Key)
	second, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneManage}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if e != nil {
		t.Fatal(e)
	}
	sp, _ := s.AuthenticateAgent(ctx, second.Key)
	type persisted struct {
		Content        string
		ContentVersion int64
		FolderID       *uuid.UUID
	}
	read := func(id uuid.UUID) persisted {
		var out persisted
		if e := r.db.Raw("SELECT content::text AS content,content_version,folder_id FROM scenes WHERE id=?", id).Scan(&out).Error; e != nil {
			t.Fatal(e)
		}
		return out
	}
	baseline, unrelated := read(ref.SceneID), read(other)
	for index, principal := range []domain.Principal{p, sp} {
		out, e := s.RenameScene(ctx, principal, ref, "  New name  ")
		if e != nil || out.Title != "New name" || out.IsStarred != (index == 1) || out.ID != ref.SceneID {
			t.Fatalf("rename: %+v %v", out, e)
		}
		star, e := s.SetSceneStar(ctx, principal, ref, true)
		if e != nil || !star.IsStarred || star.Title != "New name" {
			t.Fatalf("star: %+v %v", star, e)
		}
	}
	if got := read(ref.SceneID); got.Content != baseline.Content || got.ContentVersion != baseline.ContentVersion || got.FolderID != nil {
		t.Fatalf("content changed: %+v", got)
	}
	if got := read(other); got != unrelated {
		t.Fatalf("unrelated changed: %+v", got)
	}
	if _, e = s.RenameScene(ctx, p, domain.SceneRef{WorkspaceID: ref.WorkspaceID, SceneID: other}, "Forbidden"); e != domain.ErrInaccessible {
		t.Fatalf("targeted rename: %v", e)
	}
	if _, e = s.SetSceneStar(ctx, p, domain.SceneRef{WorkspaceID: ref.WorkspaceID, SceneID: other}, true); e != domain.ErrInaccessible {
		t.Fatalf("targeted star: %v", e)
	}
	if _, e = s.RenameScene(ctx, p, ref, " "); e != domain.ErrAgentInput {
		t.Fatalf("empty title: %v", e)
	}
	writeKey, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneWrite}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if e != nil {
		t.Fatal(e)
	}
	wp, _ := s.AuthenticateAgent(ctx, writeKey.Key)
	if _, e = s.RenameScene(ctx, wp, ref, "Denied"); e != domain.ErrAccessDenied {
		t.Fatalf("write-only rename: %v", e)
	}
	if e = s.RevokeKey(ctx, owner, ref.WorkspaceID, key.ID); e != nil {
		t.Fatal(e)
	}
	if _, e = s.SetSceneStar(ctx, p, ref, false); e == nil {
		t.Fatal("revoked key changed star")
	}
	var count int64
	if e = r.db.Raw("SELECT count(*) FROM agent_operation_audit WHERE tool IN ('rename_scene','set_scene_star') AND outcome='success' AND scene_id=?", ref.SceneID).Scan(&count).Error; e != nil || count != 4 {
		t.Fatalf("audit: %d %v", count, e)
	}
}
func TestAgentSceneTrashAndRestore(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	other := uuid.New()
	mustExec(t, r.db, "INSERT INTO scenes(id,workspace_id,title) VALUES (?,?,?)", other, ref.WorkspaceID, "Unrelated")
	first, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneTrash}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if e != nil {
		t.Fatal(e)
	}
	second, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneTrash}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if e != nil {
		t.Fatal(e)
	}
	p, _ := s.AuthenticateAgent(ctx, first.Key)
	sp, _ := s.AuthenticateAgent(ctx, second.Key)
	before, e := r.LifecycleScene(ctx, ref)
	if e != nil || before.DeletedAt != nil {
		t.Fatalf("initial: %+v %v", before, e)
	}
	list, e := s.ListTrashedScenes(ctx, p, ref.WorkspaceID, "", 50)
	if e != nil || len(list.Items) != 0 {
		t.Fatalf("initial trash list: %+v %v", list, e)
	}
	for i := 0; i < 2; i++ {
		out, e := s.TrashScene(ctx, p, ref)
		if e != nil || !out.Trashed || out.ID != ref.SceneID {
			t.Fatalf("trash %d: %+v %v", i, out, e)
		}
	}
	list, e = s.ListTrashedScenes(ctx, sp, ref.WorkspaceID, "", 50)
	if e != nil || len(list.Items) != 1 || list.Items[0].ID != ref.SceneID || list.Items[0].DeletedAt == nil {
		t.Fatalf("trashed list: %+v %v", list, e)
	}
	for i := 0; i < 2; i++ {
		out, e := s.RestoreScene(ctx, sp, ref)
		if e != nil || out.Trashed || out.ID != ref.SceneID {
			t.Fatalf("restore %d: %+v %v", i, out, e)
		}
	}
	list, e = s.ListTrashedScenes(ctx, p, ref.WorkspaceID, "", 50)
	if e != nil || len(list.Items) != 0 {
		t.Fatalf("restored list: %+v %v", list, e)
	}
	after, e := r.LifecycleScene(ctx, ref)
	if e != nil || after.DeletedAt != nil || after.ContentVersion != before.ContentVersion || after.Title != before.Title {
		t.Fatalf("restored content: %+v %v", after, e)
	}
	visibleA, visibleB, hidden := uuid.New(), uuid.New(), uuid.New()
	for _, id := range []uuid.UUID{visibleA, visibleB, hidden} {
		mustExec(t, r.db, "INSERT INTO scenes(id,workspace_id,title,deleted_at,pending_duplicate) VALUES (?,?,?,clock_timestamp(),?)", id, ref.WorkspaceID, "Discarded", id == hidden)
	}
	wide, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneTrash}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if e != nil {
		t.Fatal(e)
	}
	widePrincipal, _ := s.AuthenticateAgent(ctx, wide.Key)
	firstPage, e := s.ListTrashedScenes(ctx, widePrincipal, ref.WorkspaceID, "", 1)
	if e != nil || len(firstPage.Items) != 1 || firstPage.NextCursor == "" {
		t.Fatalf("trash page one: %+v %v", firstPage, e)
	}
	secondPage, e := s.ListTrashedScenes(ctx, widePrincipal, ref.WorkspaceID, firstPage.NextCursor, 1)
	if e != nil || len(secondPage.Items) != 1 || secondPage.NextCursor != "" {
		t.Fatalf("trash page two: %+v %v", secondPage, e)
	}
	seen := map[uuid.UUID]bool{firstPage.Items[0].ID: true, secondPage.Items[0].ID: true}
	if !seen[visibleA] || !seen[visibleB] || seen[hidden] {
		t.Fatalf("trash visibility: %+v", seen)
	}
	if _, e = s.RestoreScene(ctx, widePrincipal, domain.SceneRef{WorkspaceID: ref.WorkspaceID, SceneID: hidden}); e != domain.ErrInaccessible {
		t.Fatalf("pending hidden restore: %v", e)
	}
	if _, e = s.TrashScene(ctx, p, domain.SceneRef{WorkspaceID: ref.WorkspaceID, SceneID: other}); e != domain.ErrInaccessible {
		t.Fatalf("target: %v", e)
	}
	if _, e = s.RestoreScene(ctx, p, domain.SceneRef{WorkspaceID: ref.WorkspaceID, SceneID: other}); e != domain.ErrInaccessible {
		t.Fatalf("target restore: %v", e)
	}
	writeKey, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneWrite}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if e != nil {
		t.Fatal(e)
	}
	wp, _ := s.AuthenticateAgent(ctx, writeKey.Key)
	if _, e = s.TrashScene(ctx, wp, ref); e != domain.ErrAccessDenied {
		t.Fatalf("scope: %v", e)
	}
	mustExec(t, r.db, "UPDATE workspace_members SET role='editor' WHERE workspace_id=? AND user_id=?", ref.WorkspaceID, owner)
	if _, e = s.TrashScene(ctx, p, ref); e != domain.ErrAccessDenied {
		t.Fatalf("owner role: %v", e)
	}
	mustExec(t, r.db, "UPDATE workspace_members SET role='owner' WHERE workspace_id=? AND user_id=?", ref.WorkspaceID, owner)
	if e = s.RevokeKey(ctx, owner, ref.WorkspaceID, first.ID); e != nil {
		t.Fatal(e)
	}
	if _, e = s.TrashScene(ctx, p, ref); e == nil {
		t.Fatal("revoked key trashed scene")
	}
	var count int64
	if e = r.db.Raw("SELECT count(*) FROM agent_operation_audit WHERE tool IN ('trash_scene','restore_scene') AND outcome='success' AND scene_id=?", ref.SceneID).Scan(&count).Error; e != nil || count != 4 {
		t.Fatalf("audit: %d %v", count, e)
	}
}
func TestAgentFolderDiscovery(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	for _, name := range []string{"Alpha", "Beta"} {
		mustExec(t, r.db, "INSERT INTO folders(id,workspace_id,name,path) VALUES (?,?,?,?)", uuid.New(), ref.WorkspaceID, name, "/"+name)
	}
	k, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if e != nil {
		t.Fatal(e)
	}
	p, e := s.AuthenticateAgent(ctx, k.Key)
	if e != nil {
		t.Fatal(e)
	}
	first, e := s.ListFolders(ctx, p, ref.WorkspaceID, "", 1)
	if e != nil || len(first.Items) != 1 || first.NextCursor == "" {
		t.Fatalf("first page: %+v %v", first, e)
	}
	second, e := s.ListFolders(ctx, p, ref.WorkspaceID, first.NextCursor, 1)
	if e != nil || len(second.Items) != 1 || second.Items[0].ID == first.Items[0].ID {
		t.Fatalf("second page: %+v %v", second, e)
	}
	if _, e := s.ListFolders(ctx, p, uuid.New(), "", 50); e != domain.ErrAccessDenied && e != domain.ErrInaccessible {
		t.Fatalf("cross-workspace: %v", e)
	}
	if _, e := s.ListFolders(ctx, p, ref.WorkspaceID, "bad", 50); e != domain.ErrAgentInput {
		t.Fatalf("cursor: %v", e)
	}
	if _, e := s.ListFolders(ctx, p, ref.WorkspaceID, "", 51); e != domain.ErrAgentInput {
		t.Fatalf("limit: %v", e)
	}
	targeted, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if e != nil {
		t.Fatal(e)
	}
	tp, e := s.AuthenticateAgent(ctx, targeted.Key)
	if e != nil {
		t.Fatal(e)
	}
	if _, e := s.ListFolders(ctx, tp, ref.WorkspaceID, "", 50); e != domain.ErrAccessDenied {
		t.Fatalf("scene-targeted key: %v", e)
	}
}
func TestAgentCommentWorkflow(t *testing.T) {
	r, s, access, owner, ref := agentFixture(t)
	ctx := context.Background()
	mustExec(t, r.db, "UPDATE workspace_feature_policies SET comments_enabled=TRUE WHERE workspace_id=?", ref.WorkspaceID)
	principal := func(scopes []string, targets []uuid.UUID) domain.Principal {
		t.Helper()
		key, err := s.CreateAgentKey(ctx, owner, scopes, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: targets})
		if err != nil {
			t.Fatal(err)
		}
		p, err := s.AuthenticateAgent(ctx, key.Key)
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	a := principal([]string{domain.ScopeCommentRead, domain.ScopeCommentWrite}, []uuid.UUID{ref.SceneID})
	b := principal([]string{domain.ScopeCommentRead, domain.ScopeCommentWrite}, []uuid.UUID{ref.SceneID})
	reader := principal([]string{domain.ScopeCommentRead}, []uuid.UUID{ref.SceneID})
	writer := principal([]string{domain.ScopeCommentWrite}, []uuid.UUID{ref.SceneID})
	rooms, err := usecase.NewRoomService(NewShareLinkRepository(r.db), access, []byte("0123456789abcdef0123456789abcdef"))
	if err != nil {
		t.Fatal(err)
	}
	for _, commentOnly := range []domain.Principal{reader, writer} {
		if _, err := rooms.MintRoomToken(ctx, commentOnly, ref); err != domain.ErrAccessDenied {
			t.Fatalf("comment scope minted canvas room: %v", err)
		}
		if _, err := access.Resolve(ctx, commentOnly, ref); err != domain.ErrAccessDenied {
			t.Fatalf("comment scope resolved canvas access: %v", err)
		}
	}
	request := uuid.New()
	in := domain.CreateThreadInput{RequestID: request, Anchor: domain.CommentAnchor{X: 12, Y: 34}, Body: "Review this diagram"}
	thread, err := s.CreateCommentThread(ctx, a, ref, in)
	if err != nil || thread.CreatorKind != domain.PrincipalAgent || len(thread.Messages) != 1 {
		t.Fatalf("create: %+v %v", thread, err)
	}
	repeat, err := s.CreateCommentThread(ctx, a, ref, in)
	if err != nil || repeat.ID != thread.ID || repeat.Messages[0].ID != thread.Messages[0].ID {
		t.Fatalf("retry: %+v %v", repeat, err)
	}
	changed := in
	changed.Body = "Different body"
	if _, err := s.CreateCommentThread(ctx, a, ref, changed); err != domain.ErrRequestIDReused {
		t.Fatalf("request reuse: %v", err)
	}
	if _, err := s.CreateCommentThread(ctx, reader, ref, domain.CreateThreadInput{RequestID: uuid.New(), Anchor: in.Anchor, Body: "Denied"}); err != domain.ErrAccessDenied {
		t.Fatalf("read-only: %v", err)
	}
	if _, err := s.ListCommentThreads(ctx, writer, ref, "", 50); err != domain.ErrAccessDenied {
		t.Fatalf("write-only list: %v", err)
	}
	reply, err := s.ReplyCommentThread(ctx, b, ref, thread.ID, domain.ReplyInput{RequestID: uuid.New(), Body: "I can revise it"})
	if err != nil || reply.AuthorKind != domain.PrincipalAgent {
		t.Fatalf("reply: %+v %v", reply, err)
	}
	if _, err := s.EditCommentMessage(ctx, a, ref, thread.ID, reply.ID, domain.CommentEditInput{RequestID: uuid.New(), ExpectedRevision: 1, Body: "Impersonate"}); err != domain.ErrAccessDenied {
		t.Fatalf("cross-agent edit: %v", err)
	}
	edited, err := s.EditCommentMessage(ctx, b, ref, thread.ID, reply.ID, domain.CommentEditInput{RequestID: uuid.New(), ExpectedRevision: 1, Body: "Revised"})
	if err != nil || edited.Revision != 2 {
		t.Fatalf("edit: %+v %v", edited, err)
	}
	if _, err := s.EditCommentMessage(ctx, b, ref, thread.ID, reply.ID, domain.CommentEditInput{RequestID: uuid.New(), ExpectedRevision: 1, Body: "Stale"}); err != domain.ErrRevisionConflict {
		t.Fatalf("revision conflict: %v", err)
	}
	if _, err := s.DeleteCommentMessage(ctx, b, ref, thread.ID, reply.ID, domain.RevisionInput{RequestID: uuid.New(), ExpectedRevision: 2}); err != nil {
		t.Fatalf("delete: %v", err)
	}
	resolved := true
	updated, err := s.SetCommentThreadResolved(ctx, a, ref, thread.ID, domain.ThreadEditInput{RequestID: uuid.New(), ExpectedRevision: 1, Resolved: &resolved})
	if err != nil || updated.Status != domain.CommentStatusResolved {
		t.Fatalf("resolve: %+v %v", updated, err)
	}
	page, err := s.ListCommentThreads(ctx, reader, ref, "", 50)
	if err != nil || len(page.Items) != 1 || page.Items[0].ID != thread.ID {
		t.Fatalf("list: %+v %v", page, err)
	}
	loaded, err := s.GetCommentThread(ctx, b, ref, thread.ID, "", 50)
	if err != nil || len(loaded.Messages) != 2 || loaded.Messages[1].DeletedAt == nil {
		t.Fatalf("get: %+v %v", loaded, err)
	}
	if _, err := s.ListCommentThreads(ctx, a, domain.SceneRef{WorkspaceID: ref.WorkspaceID, SceneID: uuid.New()}, "", 50); err != domain.ErrInaccessible {
		t.Fatalf("target: %v", err)
	}
	mustExec(t, r.db, "UPDATE workspace_feature_policies SET comments_enabled=FALSE WHERE workspace_id=?", ref.WorkspaceID)
	if _, err := s.ListCommentThreads(ctx, reader, ref, "", 50); err != domain.ErrFeatureDisabled {
		t.Fatalf("disabled: %v", err)
	}
	mustExec(t, r.db, "UPDATE workspace_feature_policies SET comments_enabled=TRUE WHERE workspace_id=?", ref.WorkspaceID)
	if err := s.RevokeKey(ctx, owner, ref.WorkspaceID, uuid.MustParse(b.GrantID)); err != nil {
		t.Fatal(err)
	}
	if _, err := s.GetCommentThread(ctx, b, ref, thread.ID, "", 50); err != domain.ErrAgentCredential {
		t.Fatalf("revoked: %v", err)
	}
	var actorKinds []string
	if err := r.db.Raw("SELECT actor_kind FROM workspace_events WHERE workspace_id=? AND kind LIKE 'comment.%' ORDER BY id", ref.WorkspaceID).Scan(&actorKinds).Error; err != nil {
		t.Fatal(err)
	}
	if len(actorKinds) < 4 {
		t.Fatalf("missing comment events: %v", actorKinds)
	}
	for _, kind := range actorKinds {
		if kind != "agent" {
			t.Fatalf("wrong event actor: %v", actorKinds)
		}
	}
}
func TestAgentCommentProjectionBound(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	mustExec(t, r.db, "UPDATE workspace_feature_policies SET comments_enabled=TRUE WHERE workspace_id=?", ref.WorkspaceID)
	key, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeCommentRead, domain.ScopeCommentWrite}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	p, err := s.AuthenticateAgent(ctx, key.Key)
	if err != nil {
		t.Fatal(err)
	}
	thread, err := s.CreateCommentThread(ctx, p, ref, domain.CreateThreadInput{RequestID: uuid.New(), Anchor: domain.CommentAnchor{X: 1, Y: 1}, Body: "Start"})
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 20; i++ {
		mustExec(t, r.db, "INSERT INTO comments(id,workspace_id,scene_id,thread_id,author_kind,author_id,author_name,body) VALUES (?,?,?,?,'agent',?,'Agent',?)", uuid.New(), ref.WorkspaceID, ref.SceneID, thread.ID, p.ID, strings.Repeat("💡", 4000))
	}
	if _, err := s.GetCommentThread(ctx, p, ref, thread.ID, "", 50); err != domain.ErrAgentProjection {
		t.Fatalf("oversized projection: %v", err)
	}
	if one, err := s.GetCommentThread(ctx, p, ref, thread.ID, "", 1); err != nil || len(one.Messages) != 1 {
		t.Fatalf("bounded page: %+v %v", one, err)
	}
	if page, err := s.ListCommentThreads(ctx, p, ref, "", 50); err != nil || len(page.Items) != 1 || len(page.Items[0].Messages) != 0 {
		t.Fatalf("metadata page: %+v %v", page, err)
	}
}
func TestAgentFolderManagement(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	folders := usecase.NewFolderUsecase(NewFolderRepository(r.db))
	root, err := folders.Create(ctx, ref.WorkspaceID, owner, "Root", nil)
	if err != nil {
		t.Fatal(err)
	}
	child, err := folders.Create(ctx, ref.WorkspaceID, owner, "Child", &root.ID)
	if err != nil {
		t.Fatal(err)
	}
	keys := make([]domain.Principal, 2)
	for i := range keys {
		key, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeFolderManage, domain.ScopeWorkspaceRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
		if e != nil {
			t.Fatal(e)
		}
		keys[i], e = s.AuthenticateAgent(ctx, key.Key)
		if e != nil {
			t.Fatal(e)
		}
	}
	if _, err = s.RenameFolder(ctx, keys[0], ref.WorkspaceID, root.ID, "  Rễ thư mục  "); err != nil {
		t.Fatal(err)
	}
	if out, e := s.SetFolderStar(ctx, keys[1], ref.WorkspaceID, root.ID, true); e != nil || !out.IsStarred || out.Name != "Rễ thư mục" {
		t.Fatalf("star: %+v %v", out, e)
	}
	if out, e := s.SetFolderStar(ctx, keys[0], ref.WorkspaceID, root.ID, true); e != nil || !out.IsStarred {
		t.Fatalf("repeat star: %+v %v", out, e)
	}
	if out, e := s.MoveFolder(ctx, keys[1], ref.WorkspaceID, child.ID, nil); e != nil || out.ParentID != nil {
		t.Fatalf("move root: %+v %v", out, e)
	}
	if out, e := s.MoveFolder(ctx, keys[0], ref.WorkspaceID, child.ID, nil); e != nil || out.ParentID != nil {
		t.Fatalf("repeat move: %+v %v", out, e)
	}
	if out, e := s.MoveFolder(ctx, keys[0], ref.WorkspaceID, root.ID, &child.ID); e != nil || out.ParentID == nil || *out.ParentID != child.ID {
		t.Fatalf("move parent: %+v %v", out, e)
	}
	if _, e := s.MoveFolder(ctx, keys[1], ref.WorkspaceID, child.ID, &root.ID); e != domain.ErrAgentInput {
		t.Fatalf("cycle: %v", e)
	}
	if _, e := s.MoveFolder(ctx, keys[1], ref.WorkspaceID, root.ID, &root.ID); e != domain.ErrAgentInput {
		t.Fatalf("self parent: %v", e)
	}
	if _, e := s.MoveFolder(ctx, keys[0], ref.WorkspaceID, root.ID, &[]uuid.UUID{uuid.New()}[0]); e != domain.ErrInaccessible {
		t.Fatalf("foreign parent: %v", e)
	}
	page, e := s.ListFolders(ctx, keys[1], ref.WorkspaceID, "", 50)
	if e != nil || len(page.Items) != 2 {
		t.Fatalf("list: %+v %v", page, e)
	}
	if _, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeFolderManage}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}}); e != domain.ErrAgentInput {
		t.Fatalf("targeted key: %v", e)
	}
	readKey, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if e != nil {
		t.Fatal(e)
	}
	readPrincipal, e := s.AuthenticateAgent(ctx, readKey.Key)
	if e != nil {
		t.Fatal(e)
	}
	if _, e := s.RenameFolder(ctx, readPrincipal, ref.WorkspaceID, root.ID, "Denied"); e != domain.ErrAccessDenied {
		t.Fatalf("missing scope: %v", e)
	}
	if err := s.RevokeKey(ctx, owner, ref.WorkspaceID, uuid.MustParse(keys[0].GrantID)); err != nil {
		t.Fatal(err)
	}
	if _, e := s.SetFolderStar(ctx, keys[0], ref.WorkspaceID, root.ID, false); e != domain.ErrAgentCredential {
		t.Fatalf("revoked: %v", e)
	}
	var path string
	if e := r.db.Raw("SELECT path FROM folders WHERE id=?", root.ID).Scan(&path).Error; e != nil || !strings.Contains(path, strings.ReplaceAll(child.ID.String(), "-", "")) {
		t.Fatalf("path: %s %v", path, e)
	}
}
func TestAgentCreateFolderReceipt(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	newKey := func(scopes []string) domain.Principal {
		t.Helper()
		key, err := s.CreateAgentKey(ctx, owner, scopes, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
		if err != nil {
			t.Fatal(err)
		}
		p, err := s.AuthenticateAgent(ctx, key.Key)
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	a, b := newKey([]string{domain.ScopeFolderManage}), newKey([]string{domain.ScopeFolderManage})
	readOnly := newKey([]string{domain.ScopeWorkspaceRead})
	requestID := uuid.New()
	root, err := s.CreateFolder(ctx, a, ref.WorkspaceID, requestID, "  Agent root  ", nil)
	if err != nil || root.Name != "Agent root" || root.ParentID != nil {
		t.Fatalf("root: %+v %v", root, err)
	}
	retry, err := s.CreateFolder(ctx, a, ref.WorkspaceID, requestID, "Agent root", nil)
	if err != nil || retry.ID != root.ID {
		t.Fatalf("retry: %+v %v", retry, err)
	}
	if _, err := s.CreateFolder(ctx, a, ref.WorkspaceID, requestID, "Changed", nil); err != domain.ErrRequestIDReused {
		t.Fatalf("reuse: %v", err)
	}
	child, err := s.CreateFolder(ctx, b, ref.WorkspaceID, requestID, "Agent child", &root.ID)
	if err != nil || child.ParentID == nil || *child.ParentID != root.ID {
		t.Fatalf("child: %+v %v", child, err)
	}
	if child.ID == root.ID {
		t.Fatal("different keys shared a receipt")
	}
	if _, err := s.CreateFolder(ctx, b, ref.WorkspaceID, uuid.New(), "Foreign", &[]uuid.UUID{uuid.New()}[0]); err != domain.ErrInaccessible {
		t.Fatalf("foreign parent: %v", err)
	}
	if _, err := s.CreateFolder(ctx, readOnly, ref.WorkspaceID, uuid.New(), "Denied", nil); err != domain.ErrAccessDenied {
		t.Fatalf("scope: %v", err)
	}
	var count int
	if err := r.db.Raw("SELECT count(*) FROM folders WHERE workspace_id=?", ref.WorkspaceID).Scan(&count).Error; err != nil || count != 2 {
		t.Fatalf("folder count: %d %v", count, err)
	}
	var receiptCount int
	if err := r.db.Raw("SELECT count(*) FROM agent_folder_create_receipts WHERE workspace_id=? AND key_id=? AND request_id=?", ref.WorkspaceID, uuid.MustParse(a.GrantID), requestID).Scan(&receiptCount).Error; err != nil || receiptCount != 1 {
		t.Fatalf("receipt count: %d %v", receiptCount, err)
	}
	down, err := os.ReadFile("../../../migrations/000039_agent_folder_create.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := r.db.Exec(string(down)).Error; err == nil {
		t.Fatal("down migration discarded an existing folder receipt")
	}
	mustExec(t, r.db, "UPDATE workspace_members SET role='editor' WHERE workspace_id=? AND user_id=?", ref.WorkspaceID, owner)
	if _, err := s.CreateFolder(ctx, a, ref.WorkspaceID, requestID, "Agent root", nil); err != domain.ErrAccessDenied {
		t.Fatalf("owner role loss: %v", err)
	}
	mustExec(t, r.db, "UPDATE workspace_members SET role='owner' WHERE workspace_id=? AND user_id=?", ref.WorkspaceID, owner)
	deepest := child.ID
	folders := usecase.NewFolderUsecase(NewFolderRepository(r.db))
	for depth := 2; depth < domain.MaxFolderDepth; depth++ {
		folder, err := folders.Create(ctx, ref.WorkspaceID, owner, fmt.Sprintf("Depth %d", depth), &deepest)
		if err != nil {
			t.Fatal(err)
		}
		deepest = folder.ID
	}
	if _, err := s.CreateFolder(ctx, b, ref.WorkspaceID, uuid.New(), "Too deep", &deepest); err != domain.ErrAgentInput {
		t.Fatalf("depth: %v", err)
	}
	if err := s.RevokeKey(ctx, owner, ref.WorkspaceID, uuid.MustParse(a.GrantID)); err != nil {
		t.Fatal(err)
	}
	if _, err := s.CreateFolder(ctx, a, ref.WorkspaceID, requestID, "Agent root", nil); err != domain.ErrAgentCredential {
		t.Fatalf("revoked replay: %v", err)
	}
	var audits []string
	if err := r.db.Raw("SELECT outcome FROM agent_operation_audit WHERE workspace_id=? AND tool='create_folder' ORDER BY created_at", ref.WorkspaceID).Scan(&audits).Error; err != nil {
		t.Fatal(err)
	}
	if len(audits) < 6 {
		t.Fatalf("missing operation audit: %v", audits)
	}
}
func TestAgentFolderTrashProvenance(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	folders := usecase.NewFolderUsecase(NewFolderRepository(r.db))
	root, err := folders.Create(ctx, ref.WorkspaceID, owner, "Trash root", nil)
	if err != nil {
		t.Fatal(err)
	}
	child, err := folders.Create(ctx, ref.WorkspaceID, owner, "Trash child", &root.ID)
	if err != nil {
		t.Fatal(err)
	}
	active, prior, pending := uuid.New(), uuid.New(), uuid.New()
	for _, id := range []uuid.UUID{active, prior, pending} {
		mustExec(t, r.db, "INSERT INTO scenes(id,workspace_id,folder_id,title,pending_duplicate) VALUES (?,?,?,?,?)", id, ref.WorkspaceID, child.ID, id.String(), id == pending)
	}
	mustExec(t, r.db, "UPDATE scenes SET deleted_at=? WHERE id IN (?,?)", time.Now().Add(-time.Hour), prior, pending)
	key, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeFolderManage}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	p, err := s.AuthenticateAgent(ctx, key.Key)
	if err != nil {
		t.Fatal(err)
	}
	if out, err := s.TrashFolder(ctx, p, ref.WorkspaceID, root.ID); err != nil || !out.Trashed {
		t.Fatalf("trash: %+v %v", out, err)
	}
	if out, err := s.TrashFolder(ctx, p, ref.WorkspaceID, root.ID); err != nil || !out.Trashed {
		t.Fatalf("repeat trash: %+v %v", out, err)
	}
	page, err := s.ListTrashedFolders(ctx, p, ref.WorkspaceID, "", 50)
	if err != nil || len(page.Items) != 2 {
		t.Fatalf("trash list: %+v %v", page, err)
	}
	for _, item := range page.Items {
		if !item.RestoreSupported {
			t.Fatalf("new cascade marked legacy: %+v", item)
		}
	}
	readKey, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	reader, err := s.AuthenticateAgent(ctx, readKey.Key)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.ListTrashedFolders(ctx, reader, ref.WorkspaceID, "", 50); err != domain.ErrAccessDenied {
		t.Fatalf("missing lifecycle scope: %v", err)
	}
	if err := r.db.Exec("UPDATE folders SET deleted_at=NULL WHERE id=?", root.ID).Error; err == nil {
		t.Fatal("old restore path bypassed folder provenance guard")
	}
	down, err := os.ReadFile("../../../migrations/000040_agent_folder_lifecycle.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := r.db.Exec(string(down)).Error; err == nil {
		t.Fatal("down migration discarded folder provenance")
	}
	if out, err := s.RestoreFolder(ctx, p, ref.WorkspaceID, child.ID); err != nil || out.Trashed {
		t.Fatalf("child restore: %+v %v", out, err)
	}
	if out, err := s.TrashFolder(ctx, p, ref.WorkspaceID, child.ID); err != nil || !out.Trashed {
		t.Fatalf("child retrash: %+v %v", out, err)
	}
	if out, err := s.RestoreFolder(ctx, p, ref.WorkspaceID, root.ID); err != nil || out.Trashed {
		t.Fatalf("root restore: %+v %v", out, err)
	}
	var childDeleted, activeDeleted, priorDeleted, pendingDeleted bool
	if err := r.db.Raw("SELECT deleted_at IS NOT NULL FROM folders WHERE id=?", child.ID).Scan(&childDeleted).Error; err != nil || !childDeleted {
		t.Fatalf("child retrash was revived: %v %v", childDeleted, err)
	}
	for _, tc := range []struct {
		id     uuid.UUID
		result *bool
	}{{active, &activeDeleted}, {prior, &priorDeleted}, {pending, &pendingDeleted}} {
		if err := r.db.Raw("SELECT deleted_at IS NOT NULL FROM scenes WHERE id=?", tc.id).Scan(tc.result).Error; err != nil {
			t.Fatal(err)
		}
	}
	if !activeDeleted || !priorDeleted || !pendingDeleted {
		t.Fatalf("scene trash lost: active=%v prior=%v pending=%v", activeDeleted, priorDeleted, pendingDeleted)
	}
	if out, err := s.RestoreFolder(ctx, p, ref.WorkspaceID, child.ID); err != nil || out.Trashed {
		t.Fatalf("retrash restore: %+v %v", out, err)
	}
	if err := r.db.Raw("SELECT deleted_at IS NOT NULL FROM scenes WHERE id=?", active).Scan(&activeDeleted).Error; err != nil || activeDeleted {
		t.Fatalf("active scene not restored: %v %v", activeDeleted, err)
	}
	if err := r.db.Raw("SELECT deleted_at IS NOT NULL FROM scenes WHERE id=?", prior).Scan(&priorDeleted).Error; err != nil || !priorDeleted {
		t.Fatalf("prior trash revived: %v %v", priorDeleted, err)
	}
	legacy, err := folders.Create(ctx, ref.WorkspaceID, owner, "Legacy trash", nil)
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, r.db, "UPDATE folders SET deleted_at=?,cascade_delete_version=0 WHERE id=?", time.Now().Add(-time.Hour), legacy.ID)
	legacyPage, err := s.ListTrashedFolders(ctx, p, ref.WorkspaceID, "", 50)
	if err != nil {
		t.Fatal(err)
	}
	var sawLegacy bool
	for _, item := range legacyPage.Items {
		if item.ID == legacy.ID {
			sawLegacy = true
			if item.RestoreSupported {
				t.Fatal("legacy folder marked safe")
			}
		}
	}
	if !sawLegacy {
		t.Fatal("legacy folder missing from trash list")
	}
	if _, err := s.RestoreFolder(ctx, p, ref.WorkspaceID, legacy.ID); err != domain.ErrAgentInput {
		t.Fatalf("legacy agent restore: %v", err)
	}
	if _, err := s.TrashFolder(ctx, p, uuid.New(), root.ID); err != domain.ErrInaccessible {
		t.Fatalf("foreign workspace: %v", err)
	}
	if err := s.RevokeKey(ctx, owner, ref.WorkspaceID, uuid.MustParse(p.GrantID)); err != nil {
		t.Fatal(err)
	}
	if _, err := s.TrashFolder(ctx, p, ref.WorkspaceID, root.ID); err != domain.ErrAgentCredential {
		t.Fatalf("revoked: %v", err)
	}
}
func TestAgentSceneTitleSearch(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	first := uuid.MustParse("00000000-0000-4000-8000-000000000101")
	second := uuid.MustParse("00000000-0000-4000-8000-000000000102")
	wildcard := uuid.MustParse("00000000-0000-4000-8000-000000000103")
	trashed := uuid.MustParse("00000000-0000-4000-8000-000000000104")
	underscore := uuid.MustParse("00000000-0000-4000-8000-000000000105")
	backslash := uuid.MustParse("00000000-0000-4000-8000-000000000106")
	for _, item := range []struct {
		id    uuid.UUID
		title string
	}{{first, "Alpha Board"}, {second, "alpha Notes"}, {wildcard, "A% literal"}, {trashed, "Alpha Trash"}, {underscore, "A_ literal"}, {backslash, "A\\ literal"}} {
		mustExec(t, r.db, "INSERT INTO scenes(id,workspace_id,title) VALUES (?,?,?)", item.id, ref.WorkspaceID, item.title)
	}
	mustExec(t, r.db, "UPDATE scenes SET deleted_at=clock_timestamp() WHERE id=?", trashed)
	key, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if e != nil {
		t.Fatal(e)
	}
	p, e := s.AuthenticateAgent(ctx, key.Key)
	if e != nil {
		t.Fatal(e)
	}
	page, e := s.SearchScenes(ctx, p, ref.WorkspaceID, "ALPHA", "", 1)
	if e != nil || len(page.Items) != 1 || page.Items[0].ID != first || page.NextCursor == "" {
		t.Fatalf("page one: %+v %v", page, e)
	}
	if len(page.Items[0].Content) != 0 {
		t.Fatal("search projected scene content")
	}
	next, e := s.SearchScenes(ctx, p, ref.WorkspaceID, "alpha", page.NextCursor, 1)
	if e != nil || len(next.Items) != 1 || next.Items[0].ID != second || next.NextCursor != "" {
		t.Fatalf("page two: %+v %v", next, e)
	}
	literal, e := s.SearchScenes(ctx, p, ref.WorkspaceID, "%", "", 50)
	if e != nil || len(literal.Items) != 1 || literal.Items[0].ID != wildcard {
		t.Fatalf("literal wildcard: %+v %v", literal, e)
	}
	for _, item := range []struct {
		query string
		id    uuid.UUID
	}{{"_", underscore}, {"\\", backslash}} {
		matched, err := s.SearchScenes(ctx, p, ref.WorkspaceID, item.query, "", 50)
		if err != nil || len(matched.Items) != 1 || matched.Items[0].ID != item.id {
			t.Fatalf("literal %q: %+v %v", item.query, matched, err)
		}
	}
	target, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{second}})
	if e != nil {
		t.Fatal(e)
	}
	tp, _ := s.AuthenticateAgent(ctx, target.Key)
	limited, e := s.SearchScenes(ctx, tp, ref.WorkspaceID, "alpha", "", 50)
	if e != nil || len(limited.Items) != 1 || limited.Items[0].ID != second {
		t.Fatalf("targeted key: %+v %v", limited, e)
	}
	if _, e = s.SearchScenes(ctx, p, uuid.New(), "alpha", "", 50); e != domain.ErrInaccessible && e != domain.ErrAccessDenied {
		t.Fatalf("foreign workspace: %v", e)
	}
	if _, e = s.SearchScenes(ctx, p, ref.WorkspaceID, " ", "", 50); e != domain.ErrAgentInput {
		t.Fatalf("empty query: %v", e)
	}
	if _, e = s.SearchScenes(ctx, p, ref.WorkspaceID, "alpha", "", 51); e != domain.ErrAgentInput {
		t.Fatalf("oversize page: %v", e)
	}
	if e = s.RevokeKey(ctx, owner, ref.WorkspaceID, key.ID); e != nil {
		t.Fatal(e)
	}
	if _, e = s.SearchScenes(ctx, p, ref.WorkspaceID, "alpha", "", 50); e == nil {
		t.Fatal("revoked key searched")
	}
}
func TestAgentDuplicateReceiptMigration(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	key, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	requestID, targetID := uuid.New(), uuid.New()
	insert := `INSERT INTO agent_scene_duplicate_requests(workspace_id,key_id,request_id,source_scene_id,target_scene_id,title,payload_hash,source_writer_mode,source_content,state)
		VALUES (?,?,?,?,?,'Copy',?,'v1','{"elements":[],"appState":{},"files":{}}'::jsonb,'retryable')`
	if err = r.db.Exec(insert, ref.WorkspaceID, key.ID, requestID, ref.SceneID, targetID, strings.Repeat("a", 64)).Error; err != nil {
		t.Fatal(err)
	}
	if err = r.db.Exec(insert, ref.WorkspaceID, key.ID, requestID, ref.SceneID, uuid.New(), strings.Repeat("a", 64)).Error; err == nil {
		t.Fatal("duplicate request ID accepted")
	}
	if err = r.db.Exec(`UPDATE agent_scene_duplicate_requests SET state='published' WHERE workspace_id=? AND key_id=? AND request_id=?`, ref.WorkspaceID, key.ID, requestID).Error; err == nil {
		t.Fatal("published receipt without response accepted")
	}
	if err = r.db.Exec(`UPDATE agent_scene_duplicate_requests SET state='pending' WHERE workspace_id=? AND key_id=? AND request_id=?`, ref.WorkspaceID, key.ID, requestID).Error; err == nil {
		t.Fatal("pending receipt without lease accepted")
	}
	down, err := os.ReadFile("../../../migrations/000042_agent_scene_duplicate.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err = r.db.Exec(string(down)).Error; err == nil {
		t.Fatal("downgrade discarded duplicate request")
	}
}

func TestAgentDuplicateAssetPrincipalConstraintAndDownGuard(t *testing.T) {
	r, _, _, _, ref := agentFixture(t)
	principalID := "agent:" + uuid.NewString()
	assetID := uuid.New()
	mustExec(t, r.db, `INSERT INTO scene_assets(id,workspace_id,scene_id,uploaded_principal_id,uploaded_principal_type,asset_kind,file_id,storage_bucket,storage_key,mime_type,byte_size)
		VALUES(?,?,?,?,'agent','excalidraw_file','agent-image','bucket','agent-image','image/png',7)`, assetID, ref.WorkspaceID, ref.SceneID, principalID)
	if err := r.db.Exec(`INSERT INTO scene_assets(workspace_id,scene_id,uploaded_principal_id,uploaded_principal_type,asset_kind,file_id,storage_bucket,storage_key,mime_type,byte_size)
		VALUES(?,?,'agent:not-a-uuid','agent','excalidraw_file','invalid-agent','bucket','invalid-agent','image/png',7)`, ref.WorkspaceID, ref.SceneID).Error; err == nil {
		t.Fatal("malformed agent principal accepted")
	}
	if err := r.db.Exec(`INSERT INTO scene_assets(workspace_id,scene_id,uploaded_principal_id,uploaded_principal_type,asset_kind,file_id,storage_bucket,storage_key,mime_type,byte_size)
		VALUES(?,?,'guest:test','public','excalidraw_file','guest-image','bucket','guest-image','image/png',7)`, ref.WorkspaceID, ref.SceneID).Error; err != nil {
		t.Fatalf("existing public principal rejected: %v", err)
	}
	down, err := os.ReadFile("../../../migrations/000042_agent_scene_duplicate.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err = r.db.Exec(string(down)).Error; err == nil {
		t.Fatal("downgrade discarded agent asset principal")
	}
}

func TestAgentDuplicateReceiptTransitions(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	key, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	leaseToken := uuid.New()
	receipt := domain.AgentDuplicateReceipt{
		WorkspaceID: ref.WorkspaceID, KeyID: key.ID, RequestID: uuid.New(),
		SourceSceneID: ref.SceneID, TargetSceneID: uuid.New(), Title: "Copy",
		PayloadHash: strings.Repeat("a", 64), SourceWriterMode: "v1",
		SourceContent: json.RawMessage(`{"elements":[],"appState":{},"files":{}}`), LeaseToken: &leaseToken,
	}
	created, err := r.ReserveDuplicateReceipt(ctx, receipt)
	if err != nil || !created {
		t.Fatalf("reserve: %t %v", created, err)
	}
	created, err = r.ReserveDuplicateReceipt(ctx, receipt)
	if err != nil || created {
		t.Fatalf("same request reserved twice: %t %v", created, err)
	}
	stored, found, err := r.FindDuplicateReceipt(ctx, receipt.WorkspaceID, receipt.KeyID, receipt.RequestID)
	if err != nil || !found || stored.TargetSceneID != receipt.TargetSceneID || string(stored.SourceContent) == "" || stored.State != "pending" {
		t.Fatalf("frozen receipt: %+v %t %v", stored, found, err)
	}
	claimed, err := r.ClaimDuplicateReceipt(ctx, receipt.WorkspaceID, receipt.KeyID, receipt.RequestID, uuid.New())
	if err != nil || claimed {
		t.Fatalf("live lease claimed: %t %v", claimed, err)
	}
	mustExec(t, r.db, "UPDATE agent_scene_duplicate_requests SET lease_until=clock_timestamp()-interval '1 second' WHERE request_id=?", receipt.RequestID)
	takeoverToken := uuid.New()
	claimed, err = r.ClaimDuplicateReceipt(ctx, receipt.WorkspaceID, receipt.KeyID, receipt.RequestID, takeoverToken)
	if err != nil || claimed {
		t.Fatalf("expired lease restaged before cleanup: %t %v", claimed, err)
	}
	claimed, err = r.BeginExpiredDuplicateCleanup(ctx, receipt.WorkspaceID, receipt.KeyID, receipt.RequestID, takeoverToken)
	if err != nil || claimed {
		t.Fatalf("wrong token fenced expired cleanup: %t %v", claimed, err)
	}
	claimed, err = r.BeginExpiredDuplicateCleanup(ctx, receipt.WorkspaceID, receipt.KeyID, receipt.RequestID, leaseToken)
	if err != nil || !claimed {
		t.Fatalf("expired cleanup not fenced: %t %v", claimed, err)
	}
	claimed, err = r.BeginDuplicateCleanup(ctx, receipt.WorkspaceID, receipt.KeyID, receipt.RequestID, leaseToken)
	if err != nil || claimed {
		t.Fatalf("old worker began second cleanup: %t %v", claimed, err)
	}
	if err = r.MarkDuplicateRetryable(ctx, receipt.WorkspaceID, receipt.KeyID, receipt.RequestID); err != nil {
		t.Fatal(err)
	}
	retryToken := uuid.New()
	claimed, err = r.ClaimDuplicateReceipt(ctx, receipt.WorkspaceID, receipt.KeyID, receipt.RequestID, retryToken)
	if err != nil || !claimed {
		t.Fatalf("retry not claimed: %t %v", claimed, err)
	}
	response := domain.AgentDuplicateResult{ID: receipt.TargetSceneID, WorkspaceID: receipt.WorkspaceID, Title: receipt.Title, ContentVersion: 2}
	if err = r.MarkDuplicatePublished(ctx, receipt.WorkspaceID, receipt.KeyID, receipt.RequestID, takeoverToken, response); err == nil {
		t.Fatal("stale worker published")
	}
	if err = r.MarkDuplicatePublished(ctx, receipt.WorkspaceID, receipt.KeyID, receipt.RequestID, retryToken, response); err != nil {
		t.Fatal(err)
	}
	stored, found, err = r.FindDuplicateReceipt(ctx, receipt.WorkspaceID, receipt.KeyID, receipt.RequestID)
	if err != nil || !found || stored.State != "published" || stored.Response == nil || stored.Response.ID != response.ID || len(stored.SourceContent) != 0 {
		t.Fatalf("published receipt: %+v %t %v", stored, found, err)
	}
	claimed, err = r.ClaimDuplicateReceipt(ctx, receipt.WorkspaceID, receipt.KeyID, receipt.RequestID, uuid.New())
	if err != nil || claimed {
		t.Fatalf("published receipt claimed: %t %v", claimed, err)
	}
	if err = r.MarkDuplicateRetryable(ctx, receipt.WorkspaceID, receipt.KeyID, receipt.RequestID); err == nil {
		t.Fatal("published receipt became retryable")
	}
	receipt.RequestID, receipt.TargetSceneID = uuid.New(), uuid.New()
	created, err = r.ReserveDuplicateReceipt(ctx, receipt)
	if err != nil || !created {
		t.Fatalf("repair setup: %t %v", created, err)
	}
	claimed, err = r.BeginDuplicateCleanup(ctx, receipt.WorkspaceID, receipt.KeyID, receipt.RequestID, leaseToken)
	if err != nil || !claimed {
		t.Fatalf("repair not fenced: %t %v", claimed, err)
	}
	claimed, err = r.ClaimDuplicateReceipt(ctx, receipt.WorkspaceID, receipt.KeyID, receipt.RequestID, uuid.New())
	if err != nil || claimed {
		t.Fatalf("repair receipt claimed: %t %v", claimed, err)
	}
	claimed, err = r.ClaimStaleDuplicateRepair(ctx, receipt.WorkspaceID, receipt.KeyID, receipt.RequestID)
	if err != nil || claimed {
		t.Fatalf("fresh repair stolen: %t %v", claimed, err)
	}
	mustExec(t, r.db, `UPDATE agent_scene_duplicate_requests SET updated_at=clock_timestamp()-interval '3 minutes' WHERE request_id=?`, receipt.RequestID)
	claimed, err = r.ClaimStaleDuplicateRepair(ctx, receipt.WorkspaceID, receipt.KeyID, receipt.RequestID)
	if err != nil || !claimed {
		t.Fatalf("stale repair not claimed: %t %v", claimed, err)
	}
	claimed, err = r.ClaimStaleDuplicateRepair(ctx, receipt.WorkspaceID, receipt.KeyID, receipt.RequestID)
	if err != nil || claimed {
		t.Fatalf("stale repair claimed twice: %t %v", claimed, err)
	}
}

type agentDuplicateStagerStub struct {
	calls      int
	principal  domain.Principal
	fail       error
	cleanupErr error
}

type agentImageObjectCopier struct {
	objects map[string][]byte
	copies  int
}

func (c *agentImageObjectCopier) CopyObject(_ domain.Context, sourceBucket, sourceKey, targetBucket, targetKey string) error {
	source, ok := c.objects[sourceBucket+"/"+sourceKey]
	if !ok {
		return errors.New("source object missing")
	}
	c.objects[targetBucket+"/"+targetKey] = append([]byte(nil), source...)
	c.copies++
	return nil
}

func (c *agentImageObjectCopier) Delete(_ domain.Context, bucket, key string) error {
	delete(c.objects, bucket+"/"+key)
	return nil
}
func (c *agentImageObjectCopier) ReadExportObject(_ domain.Context, bucket, key string, limit int64) ([]byte, error) {
	data, ok := c.objects[bucket+"/"+key]
	if !ok {
		return nil, errors.New("object missing")
	}
	if int64(len(data)) > limit {
		return nil, domain.ErrAgentProjection
	}
	return append([]byte(nil), data...), nil
}

type agentBlockingDuplicateStager struct {
	entered chan struct{}
	release chan struct{}
}

type agentLeaseRecoveryStager struct {
	entered  chan struct{}
	release  chan struct{}
	calls    atomic.Int32
	cleanups atomic.Int32
}

func (s *agentLeaseRecoveryStager) StageSceneCopy(_ domain.Context, _ domain.Principal, _, _ domain.SceneRef, _ uuid.UUID, content json.RawMessage) (json.RawMessage, error) {
	if s.calls.Add(1) == 1 {
		close(s.entered)
		<-s.release
	}
	return content, nil
}

func (s *agentLeaseRecoveryStager) CleanupSceneCopy(domain.Context, domain.SceneRef, uuid.UUID) error {
	s.cleanups.Add(1)
	return nil
}

func TestAgentDuplicateSceneRecoversExpiredPendingBeforeRestaging(t *testing.T) {
	r, s, a, owner, ref := agentFixture(t)
	mustExec(t, r.db, `UPDATE scenes SET content='{"elements":[],"appState":{},"files":{}}'::jsonb WHERE id=?`, ref.SceneID)
	caps, err := usecase.NewCapabilityService(a, nil, nil, []byte(strings.Repeat("g", 32)))
	if err != nil {
		t.Fatal(err)
	}
	stager := &agentLeaseRecoveryStager{entered: make(chan struct{}), release: make(chan struct{})}
	versions := usecase.NewVersionService(NewVersionRepository(r.db), nil, caps, nil)
	versions.SetDuplicateDependencies(NewSceneRepository(r.db), NewFolderRepository(r.db), stager, a)
	s.SetDuplicateService(versions)
	key, err := s.CreateAgentKey(context.Background(), owner, []string{domain.ScopeSceneDuplicate, domain.ScopeSceneExport}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	principal, err := s.AuthenticateAgent(context.Background(), key.Key)
	if err != nil {
		t.Fatal(err)
	}
	requestID := uuid.New()
	oldCtx, cancelOld := context.WithCancel(context.Background())
	defer cancelOld()
	type outcome struct {
		result domain.AgentDuplicateResult
		err    error
	}
	old := make(chan outcome, 1)
	go func() {
		result, err := s.DuplicateScene(oldCtx, principal, ref, requestID, "Recovered copy", nil)
		old <- outcome{result, err}
	}()
	select {
	case <-stager.entered:
	case <-time.After(5 * time.Second):
		t.Fatal("old worker did not stage")
	}
	cancelOld()
	mustExec(t, r.db, `UPDATE agent_scene_duplicate_requests SET lease_until=clock_timestamp()-interval '1 second' WHERE request_id=?`, requestID)
	copy, err := s.DuplicateScene(context.Background(), principal, ref, requestID, "Recovered copy", nil)
	if err != nil || copy.ID == uuid.Nil {
		t.Fatalf("recovery: %+v %v", copy, err)
	}
	if stager.calls.Load() != 2 || stager.cleanups.Load() != 1 {
		t.Fatalf("recovery staging/cleanup: %d/%d", stager.calls.Load(), stager.cleanups.Load())
	}
	close(stager.release)
	select {
	case prior := <-old:
		if !errors.Is(prior.err, domain.ErrAgentAuditCompletionUncertain) {
			t.Fatalf("cancelled old worker outcome: id=%s err=%v", prior.result.ID, prior.err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("old worker did not stop")
	}
	stored, found, err := r.FindDuplicateReceipt(context.Background(), ref.WorkspaceID, key.ID, requestID)
	if err != nil || !found || stored.State != "published" || stored.Response == nil || stored.Response.ID != copy.ID {
		t.Fatalf("receipt after recovery: %+v %v", stored, err)
	}
	var visible int64
	if err = r.db.Model(&domain.Scene{}).Where("workspace_id=? AND pending_duplicate=false", ref.WorkspaceID).Count(&visible).Error; err != nil || visible != 2 {
		t.Fatalf("visible scenes=%d err=%v", visible, err)
	}
}

func (s *agentBlockingDuplicateStager) StageSceneCopy(_ domain.Context, _ domain.Principal, _, _ domain.SceneRef, _ uuid.UUID, content json.RawMessage) (json.RawMessage, error) {
	close(s.entered)
	<-s.release
	return content, nil
}

func (*agentBlockingDuplicateStager) CleanupSceneCopy(domain.Context, domain.SceneRef, uuid.UUID) error {
	return nil
}

func TestAgentDuplicateSceneConcurrentSameRequest(t *testing.T) {
	r, s, a, owner, ref := agentFixture(t)
	ctx := context.Background()
	mustExec(t, r.db, `UPDATE scenes SET content='{"elements":[],"appState":{},"files":{}}'::jsonb WHERE id=?`, ref.SceneID)
	caps, err := usecase.NewCapabilityService(a, nil, nil, []byte(strings.Repeat("g", 32)))
	if err != nil {
		t.Fatal(err)
	}
	stager := &agentBlockingDuplicateStager{entered: make(chan struct{}), release: make(chan struct{})}
	versions := usecase.NewVersionService(NewVersionRepository(r.db), nil, caps, nil)
	versions.SetDuplicateDependencies(NewSceneRepository(r.db), NewFolderRepository(r.db), stager, a)
	s.SetDuplicateService(versions)
	key, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneDuplicate, domain.ScopeSceneExport}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	principal, err := s.AuthenticateAgent(ctx, key.Key)
	if err != nil {
		t.Fatal(err)
	}
	requestID := uuid.New()
	type outcome struct {
		result domain.AgentDuplicateResult
		err    error
	}
	first := make(chan outcome, 1)
	go func() {
		result, err := s.DuplicateScene(ctx, principal, ref, requestID, "One copy", nil)
		first <- outcome{result, err}
	}()
	select {
	case <-stager.entered:
	case <-time.After(5 * time.Second):
		t.Fatal("first staging did not start")
	}
	_, competing := s.DuplicateScene(ctx, principal, ref, requestID, "One copy", nil)
	if !errors.Is(competing, domain.ErrAgentDuplicateInProgress) {
		t.Fatalf("concurrent duplicate: %v", competing)
	}
	close(stager.release)
	var published outcome
	select {
	case published = <-first:
	case <-time.After(5 * time.Second):
		t.Fatal("first duplicate did not finish")
	}
	if published.err != nil || published.result.ID == uuid.Nil {
		t.Fatalf("first duplicate: %+v", published)
	}
	replay, err := s.DuplicateScene(ctx, principal, ref, requestID, "One copy", nil)
	if err != nil || replay.ID != published.result.ID {
		t.Fatalf("replay: %+v %v", replay, err)
	}
	var copies int64
	if err = r.db.Model(&domain.Scene{}).Where("workspace_id=? AND pending_duplicate=false", ref.WorkspaceID).Count(&copies).Error; err != nil || copies != 2 {
		t.Fatalf("visible scenes=%d err=%v", copies, err)
	}
}

func TestAgentDuplicateSceneCopiesImageBytesAndReferences(t *testing.T) {
	r, s, a, owner, ref := agentFixture(t)
	ctx := context.Background()
	versionMigration, err := os.ReadFile("../../../migrations/000018_scene_versions.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, r.db, string(versionMigration))
	immutableMigration, err := os.ReadFile("../../../migrations/000056_immutable_scene_assets.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, r.db, string(immutableMigration))
	mustExec(t, r.db, `CREATE TABLE library_asset_stages (
		workspace_id uuid NOT NULL, target_scene_id uuid NOT NULL, request_id uuid NOT NULL,
		source_asset_id uuid NOT NULL, source_file_id text NOT NULL, target_asset_id uuid NOT NULL UNIQUE,
		target_file_id text NOT NULL, storage_bucket text NOT NULL, storage_key text NOT NULL,
		state text NOT NULL, cleanup_after timestamptz NOT NULL,
		created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
		PRIMARY KEY(workspace_id,target_scene_id,request_id,source_file_id))`)
	assetID := uuid.New()
	image := `{"id":"image","type":"image","x":0,"y":0,"width":100,"height":100,"angle":0,"strokeColor":"#111111","backgroundColor":"transparent","fillStyle":"solid","strokeWidth":1,"strokeStyle":"solid","roughness":1,"opacity":100,"groupIds":[],"frameId":null,"roundness":null,"seed":1,"version":1,"versionNonce":1,"index":null,"isDeleted":false,"boundElements":null,"updated":1,"link":null,"locked":false,"fileId":"file","status":"saved","scale":[1,1],"crop":null}`
	content := `{"elements":[` + image + `],"appState":{},"files":{"file":{"id":"file","mimeType":"image/png","created":1,"assetId":"` + assetID.String() + `"}}}`
	mustExec(t, r.db, `UPDATE scenes SET content=?::jsonb WHERE id=?`, content, ref.SceneID)
	imageBytes := libraryPNG()
	mustExec(t, r.db, `INSERT INTO scene_assets(id,workspace_id,scene_id,uploaded_by,uploaded_principal_id,uploaded_principal_type,asset_kind,file_id,storage_bucket,storage_key,mime_type,byte_size)
		VALUES(?,?,?,?,?,'user','excalidraw_file','file','bucket','source.png','image/png',?)`, assetID, ref.WorkspaceID, ref.SceneID, owner, owner.String(), len(imageBytes))
	objects := &agentImageObjectCopier{objects: map[string][]byte{"bucket/source.png": imageBytes}}
	caps, err := usecase.NewCapabilityService(a, nil, nil, []byte(strings.Repeat("g", 32)))
	if err != nil {
		t.Fatal(err)
	}
	versions := usecase.NewVersionService(NewVersionRepository(r.db), nil, caps, nil)
	versions.SetDuplicateDependencies(NewSceneRepository(r.db), NewFolderRepository(r.db), NewLibraryAssetStager(r.db, objects, time.Hour), a)
	s.SetDuplicateService(versions)
	key, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneDuplicate, domain.ScopeSceneExport}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	principal, err := s.AuthenticateAgent(ctx, key.Key)
	if err != nil {
		t.Fatal(err)
	}
	requestID := uuid.New()
	copy, err := s.DuplicateScene(ctx, principal, ref, requestID, "Image copy", nil)
	if err != nil {
		t.Fatal(err)
	}
	var target domain.Scene
	if err = r.db.First(&target, "id=?", copy.ID).Error; err != nil {
		t.Fatal(err)
	}
	var result struct {
		Elements []struct {
			FileID string `json:"fileId"`
		} `json:"elements"`
		Files map[string]struct {
			AssetID uuid.UUID `json:"assetId"`
		} `json:"files"`
	}
	if err = json.Unmarshal(target.Content, &result); err != nil {
		t.Fatal(err)
	}
	if len(result.Elements) != 1 || result.Elements[0].FileID == "file" || result.Elements[0].FileID == "" {
		t.Fatalf("image reference not rewritten: %s", target.Content)
	}
	newFileID := result.Elements[0].FileID
	newAssetID := result.Files[newFileID].AssetID
	if newAssetID == uuid.Nil || newAssetID == assetID {
		t.Fatalf("image asset not rewritten: %s", target.Content)
	}
	var stored domain.SceneAsset
	if err = r.db.Where("workspace_id=? AND scene_id=? AND id=? AND file_id=?", ref.WorkspaceID, copy.ID, newAssetID, newFileID).First(&stored).Error; err != nil {
		t.Fatal(err)
	}
	if got := objects.objects[stored.StorageBucket+"/"+stored.StorageKey]; !bytes.Equal(got, imageBytes) || objects.copies != 1 {
		t.Fatalf("object bytes/copies: %q %d", got, objects.copies)
	}
	if stored.UploadedPrincipalType != "agent" || stored.UploadedPrincipalID != principal.ID {
		t.Fatalf("copied asset principal: %+v", stored)
	}
	if _, err = s.DuplicateScene(ctx, principal, ref, requestID, "Image copy", nil); err != nil || objects.copies != 1 {
		t.Fatalf("replay copied image again: copies=%d err=%v", objects.copies, err)
	}
}

func (s *agentDuplicateStagerStub) StageSceneCopy(_ domain.Context, principal domain.Principal, _, _ domain.SceneRef, _ uuid.UUID, content json.RawMessage) (json.RawMessage, error) {
	s.calls++
	s.principal = principal
	if s.fail != nil {
		return nil, s.fail
	}
	return content, nil
}
func (s *agentDuplicateStagerStub) CleanupSceneCopy(domain.Context, domain.SceneRef, uuid.UUID) error {
	return s.cleanupErr
}

func TestAgentDuplicateSceneExactRetry(t *testing.T) {
	r, s, a, owner, ref := agentFixture(t)
	ctx := context.Background()
	mustExec(t, r.db, `UPDATE scenes SET content='{"elements":[],"appState":{},"files":{}}'::jsonb WHERE workspace_id=? AND id=?`, ref.WorkspaceID, ref.SceneID)
	caps, err := usecase.NewCapabilityService(a, nil, nil, []byte(strings.Repeat("g", 32)))
	if err != nil {
		t.Fatal(err)
	}
	stager := &agentDuplicateStagerStub{}
	versions := usecase.NewVersionService(NewVersionRepository(r.db), nil, caps, nil)
	versions.SetDuplicateDependencies(NewSceneRepository(r.db), NewFolderRepository(r.db), stager, a)
	s.SetDuplicateService(versions)
	key, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneDuplicate, domain.ScopeSceneExport}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	p, err := s.AuthenticateAgent(ctx, key.Key)
	if err != nil {
		t.Fatal(err)
	}
	requestID := uuid.New()
	copy, err := s.DuplicateScene(ctx, p, ref, requestID, "  Agent copy  ", nil)
	if err != nil || copy.ID == uuid.Nil || copy.Title != "Agent copy" || copy.ContentVersion != 2 {
		t.Fatalf("duplicate: %+v %v", copy, err)
	}
	if stager.calls != 1 || stager.principal.Kind != domain.PrincipalAgent || stager.principal.ID != p.ID {
		t.Fatalf("principal spoofed: %+v calls %d", stager.principal, stager.calls)
	}
	var scene domain.Scene
	if err = r.db.First(&scene, "id=?", copy.ID).Error; err != nil || scene.PendingDuplicate || scene.CreatedBy != nil || scene.UpdatedBy != nil || string(scene.Content) == "" {
		t.Fatalf("visible copy: %+v %v", scene, err)
	}
	replayed, err := s.DuplicateScene(ctx, p, ref, requestID, "Agent copy", nil)
	if err != nil || replayed.ID != copy.ID || replayed.Title != copy.Title || stager.calls != 1 {
		t.Fatalf("exact retry: %+v calls %d %v", replayed, stager.calls, err)
	}
	if _, err = s.DuplicateScene(ctx, p, ref, requestID, "Changed", nil); err != domain.ErrRequestIDReused {
		t.Fatalf("request ID collision: %v", err)
	}
	var copies int64
	if err = r.db.Model(&domain.Scene{}).Where("workspace_id=?", ref.WorkspaceID).Count(&copies).Error; err != nil || copies != 2 {
		t.Fatalf("duplicate scene count: %d %v", copies, err)
	}
	var audits int64
	if err = r.db.Table("agent_operation_audit").Where("tool='duplicate_scene' AND key_id=?", key.ID).Count(&audits).Error; err != nil || audits != 3 {
		t.Fatalf("duplicate audit count: %d %v", audits, err)
	}
	missing, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneDuplicate}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	mp, _ := s.AuthenticateAgent(ctx, missing.Key)
	if _, err = s.DuplicateScene(ctx, mp, ref, uuid.New(), "Denied", nil); err == nil {
		t.Fatal("duplicate without export scope")
	}
	if _, err = s.DuplicateScene(ctx, p, domain.SceneRef{WorkspaceID: ref.WorkspaceID, SceneID: copy.ID}, uuid.New(), "Denied", nil); err == nil {
		t.Fatal("targeted key duplicated foreign scene")
	}
	if err = s.RevokeKey(ctx, owner, ref.WorkspaceID, key.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = s.DuplicateScene(ctx, p, ref, requestID, "Agent copy", nil); err == nil {
		t.Fatal("revoked key replayed receipt")
	}
}

func TestAgentDuplicateSceneResumesAfterStagingFailure(t *testing.T) {
	r, s, a, owner, ref := agentFixture(t)
	ctx := context.Background()
	mustExec(t, r.db, `UPDATE scenes SET content='{"elements":[],"appState":{},"files":{}}'::jsonb WHERE workspace_id=? AND id=?`, ref.WorkspaceID, ref.SceneID)
	caps, err := usecase.NewCapabilityService(a, nil, nil, []byte(strings.Repeat("g", 32)))
	if err != nil {
		t.Fatal(err)
	}
	stager := &agentDuplicateStagerStub{fail: errors.New("copy interrupted")}
	versions := usecase.NewVersionService(NewVersionRepository(r.db), nil, caps, nil)
	versions.SetDuplicateDependencies(NewSceneRepository(r.db), NewFolderRepository(r.db), stager, a)
	s.SetDuplicateService(versions)
	key, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneDuplicate, domain.ScopeSceneExport}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	p, _ := s.AuthenticateAgent(ctx, key.Key)
	requestID := uuid.New()
	if _, err = s.DuplicateScene(ctx, p, ref, requestID, "Retry copy", nil); err == nil {
		t.Fatal("staging failure accepted")
	}
	receipt, found, err := r.FindDuplicateReceipt(ctx, ref.WorkspaceID, key.ID, requestID)
	if err != nil || !found || receipt.State != "retryable" {
		t.Fatalf("retry receipt: %+v %t %v", receipt, found, err)
	}
	var hidden int64
	if err = r.db.Unscoped().Model(&domain.Scene{}).Where("id=?", receipt.TargetSceneID).Count(&hidden).Error; err != nil || hidden != 0 {
		t.Fatalf("hidden scene remained after cleanup: %d %v", hidden, err)
	}
	stager.fail = nil
	copy, err := s.DuplicateScene(ctx, p, ref, requestID, "Retry copy", nil)
	if err != nil || copy.ID != receipt.TargetSceneID || stager.calls != 2 {
		t.Fatalf("resume: %+v calls %d %v", copy, stager.calls, err)
	}
	receipt, found, err = r.FindDuplicateReceipt(ctx, ref.WorkspaceID, key.ID, requestID)
	if err != nil || !found || receipt.State != "published" {
		t.Fatalf("published retry: %+v %t %v", receipt, found, err)
	}
}

func TestAgentDuplicateSceneCleanupFailureStaysInRepair(t *testing.T) {
	r, s, a, owner, ref := agentFixture(t)
	ctx := context.Background()
	mustExec(t, r.db, `UPDATE scenes SET content='{"elements":[],"appState":{},"files":{}}'::jsonb WHERE id=?`, ref.SceneID)
	caps, err := usecase.NewCapabilityService(a, nil, nil, []byte(strings.Repeat("g", 32)))
	if err != nil {
		t.Fatal(err)
	}
	stager := &agentDuplicateStagerStub{fail: errors.New("copy failed"), cleanupErr: errors.New("object delete failed")}
	versions := usecase.NewVersionService(NewVersionRepository(r.db), nil, caps, nil)
	versions.SetDuplicateDependencies(NewSceneRepository(r.db), NewFolderRepository(r.db), stager, a)
	s.SetDuplicateService(versions)
	key, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneDuplicate, domain.ScopeSceneExport}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	p, err := s.AuthenticateAgent(ctx, key.Key)
	if err != nil {
		t.Fatal(err)
	}
	requestID := uuid.New()
	if _, err = s.DuplicateScene(ctx, p, ref, requestID, "Repair copy", nil); err == nil {
		t.Fatal("failed cleanup reported success")
	}
	receipt, found, err := r.FindDuplicateReceipt(ctx, ref.WorkspaceID, key.ID, requestID)
	if err != nil || !found || receipt.State != "repair" {
		t.Fatalf("repair receipt: %+v %v", receipt, err)
	}
	state, err := NewSceneRepository(r.db).FindDuplicateState(ctx, ref.WorkspaceID, receipt.TargetSceneID)
	if err != nil || state == nil || !state.PendingDuplicate || !state.DuplicateCleanupStarted {
		t.Fatalf("hidden copy: %+v %v", state, err)
	}
	if _, err = s.DuplicateScene(ctx, p, ref, requestID, "Repair copy", nil); !errors.Is(err, domain.ErrAgentDuplicateRepair) {
		t.Fatalf("unsafe automatic retry: %v", err)
	}
	if stager.calls != 1 {
		t.Fatalf("staged during repair: %d", stager.calls)
	}
	stager.cleanupErr = nil
	stager.fail = nil
	mustExec(t, r.db, `UPDATE agent_scene_duplicate_requests SET updated_at=clock_timestamp()-interval '3 minutes' WHERE request_id=?`, requestID)
	copy, err := s.DuplicateScene(ctx, p, ref, requestID, "Repair copy", nil)
	if err != nil || copy.ID != receipt.TargetSceneID || stager.calls != 2 {
		t.Fatalf("stale repair did not resume safely: %+v calls=%d err=%v", copy, stager.calls, err)
	}
	receipt, found, err = r.FindDuplicateReceipt(ctx, ref.WorkspaceID, key.ID, requestID)
	if err != nil || !found || receipt.State != "published" {
		t.Fatalf("published after stale repair: %+v %v", receipt, err)
	}
}

func TestAgentDuplicateMaintenanceCleansAbandonedPendingWithoutPublishing(t *testing.T) {
	r, s, a, owner, ref := agentFixture(t)
	ctx := context.Background()
	mustExec(t, r.db, `UPDATE scenes SET content='{"elements":[],"appState":{},"files":{}}'::jsonb WHERE id=?`, ref.SceneID)
	caps, err := usecase.NewCapabilityService(a, nil, nil, []byte(strings.Repeat("g", 32)))
	if err != nil {
		t.Fatal(err)
	}
	stager := &agentLeaseRecoveryStager{entered: make(chan struct{}), release: make(chan struct{})}
	versions := usecase.NewVersionService(NewVersionRepository(r.db), nil, caps, nil)
	versions.SetDuplicateDependencies(NewSceneRepository(r.db), NewFolderRepository(r.db), stager, a)
	s.SetDuplicateService(versions)
	key, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneDuplicate, domain.ScopeSceneExport}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	principal, err := s.AuthenticateAgent(ctx, key.Key)
	if err != nil {
		t.Fatal(err)
	}
	requestID := uuid.New()
	oldCtx, cancelOld := context.WithCancel(ctx)
	defer cancelOld()
	old := make(chan error, 1)
	go func() {
		_, err := s.DuplicateScene(oldCtx, principal, ref, requestID, "Abandoned copy", nil)
		old <- err
	}()
	select {
	case <-stager.entered:
	case <-time.After(5 * time.Second):
		t.Fatal("copy did not begin staging")
	}
	cancelOld()
	mustExec(t, r.db, `UPDATE agent_scene_duplicate_requests SET lease_until=clock_timestamp()-interval '1 second' WHERE request_id=?`, requestID)
	result, err := s.SweepDuplicateReceipts(ctx, 10)
	if err != nil || result.Scanned != 1 || result.Cleaned != 1 || result.Failed != 0 {
		t.Fatalf("sweep: %+v %v", result, err)
	}
	stored, found, err := r.FindDuplicateReceipt(ctx, ref.WorkspaceID, key.ID, requestID)
	if err != nil || !found || stored.State != "retryable" || len(stored.SourceContent) == 0 {
		t.Fatalf("receipt after sweep: %+v %v", stored, err)
	}
	var hidden, visible int64
	if err := r.db.Unscoped().Model(&domain.Scene{}).Where("id=?", stored.TargetSceneID).Count(&hidden).Error; err != nil || hidden != 0 {
		t.Fatalf("hidden scene remained: %d %v", hidden, err)
	}
	if err := r.db.Model(&domain.Scene{}).Where("workspace_id=? AND pending_duplicate=false", ref.WorkspaceID).Count(&visible).Error; err != nil || visible != 1 {
		t.Fatalf("unexpected published scene: %d %v", visible, err)
	}
	close(stager.release)
	select {
	case <-old:
	case <-time.After(5 * time.Second):
		t.Fatal("cancelled worker did not stop")
	}
	copy, err := s.DuplicateScene(ctx, principal, ref, requestID, "Abandoned copy", nil)
	if err != nil || copy.ID != stored.TargetSceneID {
		t.Fatalf("exact retry: %+v %v", copy, err)
	}
}

func TestAgentDuplicateMaintenanceRetriesStaleRepair(t *testing.T) {
	r, s, a, owner, ref := agentFixture(t)
	ctx := context.Background()
	mustExec(t, r.db, `UPDATE scenes SET content='{"elements":[],"appState":{},"files":{}}'::jsonb WHERE id=?`, ref.SceneID)
	caps, err := usecase.NewCapabilityService(a, nil, nil, []byte(strings.Repeat("g", 32)))
	if err != nil {
		t.Fatal(err)
	}
	stager := &agentDuplicateStagerStub{fail: errors.New("copy failed"), cleanupErr: errors.New("object delete failed")}
	versions := usecase.NewVersionService(NewVersionRepository(r.db), nil, caps, nil)
	versions.SetDuplicateDependencies(NewSceneRepository(r.db), NewFolderRepository(r.db), stager, a)
	s.SetDuplicateService(versions)
	key, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneDuplicate, domain.ScopeSceneExport}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	principal, err := s.AuthenticateAgent(ctx, key.Key)
	if err != nil {
		t.Fatal(err)
	}
	requestID := uuid.New()
	if _, err := s.DuplicateScene(ctx, principal, ref, requestID, "Repair copy", nil); err == nil {
		t.Fatal("expected failed asset cleanup")
	}
	stager.cleanupErr = nil
	stager.fail = nil
	mustExec(t, r.db, `UPDATE agent_scene_duplicate_requests SET updated_at=clock_timestamp()-interval '3 minutes' WHERE request_id=?`, requestID)
	result, err := s.SweepDuplicateReceipts(ctx, 10)
	if err != nil || result.Scanned != 1 || result.Cleaned != 1 || result.Failed != 0 {
		t.Fatalf("sweep: %+v %v", result, err)
	}
	stored, found, err := r.FindDuplicateReceipt(ctx, ref.WorkspaceID, key.ID, requestID)
	if err != nil || !found || stored.State != "retryable" {
		t.Fatalf("receipt after sweep: %+v %v", stored, err)
	}
	copy, err := s.DuplicateScene(ctx, principal, ref, requestID, "Repair copy", nil)
	if err != nil || copy.ID != stored.TargetSceneID {
		t.Fatalf("exact retry: %+v %v", copy, err)
	}
}

func TestAgentDuplicateMaintenanceScanIsBoundedAndExcludesPublished(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	key, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneDuplicate}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 12; i++ {
		lease := uuid.New()
		receipt := domain.AgentDuplicateReceipt{
			WorkspaceID: ref.WorkspaceID, KeyID: key.ID, RequestID: uuid.New(),
			SourceSceneID: ref.SceneID, TargetSceneID: uuid.New(), Title: "Copy",
			PayloadHash: strings.Repeat("a", 64), SourceWriterMode: "v1",
			SourceContent: json.RawMessage(`{"elements":[],"appState":{},"files":{}}`), LeaseToken: &lease,
		}
		created, err := r.ReserveDuplicateReceipt(ctx, receipt)
		if err != nil || !created {
			t.Fatalf("reserve %d: %t %v", i, created, err)
		}
		if i == 11 {
			response := domain.AgentDuplicateResult{ID: receipt.TargetSceneID, WorkspaceID: ref.WorkspaceID, Title: "Copy", ContentVersion: 2}
			if err := r.MarkDuplicatePublished(ctx, ref.WorkspaceID, key.ID, receipt.RequestID, lease, response); err != nil {
				t.Fatal(err)
			}
		} else {
			mustExec(t, r.db, `UPDATE agent_scene_duplicate_requests SET lease_until=clock_timestamp()-interval '1 second' WHERE request_id=?`, receipt.RequestID)
		}
	}
	if _, err := r.ListStaleDuplicateReceipts(ctx, 11); !errors.Is(err, domain.ErrAgentInput) {
		t.Fatalf("unbounded scan accepted: %v", err)
	}
	rows, err := r.ListStaleDuplicateReceipts(ctx, 10)
	if err != nil || len(rows) != 10 {
		t.Fatalf("bounded scan: %d %v", len(rows), err)
	}
	for _, row := range rows {
		if row.State != "pending" || row.LeaseToken == nil || len(row.SourceContent) != 0 || row.Response != nil {
			t.Fatalf("unexpected scan row: %+v", row)
		}
	}
}

func TestAgentCollectionReadKeepsPrivateDataOut(t *testing.T) {
	r, agents, access, owner, ref := agentFixture(t)
	ctx := context.Background()
	mustExec(t, r.db, "UPDATE workspace_feature_policies SET collections_enabled=true WHERE workspace_id=?", ref.WorkspaceID)
	collections := usecase.NewCollectionService(NewCollectionRepository(r.db), usecase.NewFeatureService(NewFeatureRepository(r.db), access), access)
	private, err := collections.Create(ctx, domain.UserPrincipal(owner), ref.WorkspaceID, domain.CollectionCreateInput{RequestID: uuid.New(), Name: "Owner secret", Visibility: domain.CollectionPrivate})
	if err != nil {
		t.Fatal(err)
	}
	first, err := collections.Create(ctx, domain.UserPrincipal(owner), ref.WorkspaceID, domain.CollectionCreateInput{RequestID: uuid.New(), Name: "Shared A", Visibility: domain.CollectionWorkspace})
	if err != nil {
		t.Fatal(err)
	}
	first, err = collections.AddScene(ctx, domain.UserPrincipal(owner), ref.WorkspaceID, first.ID, domain.CollectionSceneInput{RequestID: uuid.New(), ExpectedRevision: first.Revision, SceneID: ref.SceneID})
	if err != nil {
		t.Fatal(err)
	}
	second, err := collections.Create(ctx, domain.UserPrincipal(owner), ref.WorkspaceID, domain.CollectionCreateInput{RequestID: uuid.New(), Name: "Shared B", Visibility: domain.CollectionWorkspace})
	if err != nil {
		t.Fatal(err)
	}
	makePrincipal := func(scopes []string) (domain.AgentKey, domain.Principal) {
		key, err := agents.CreateAgentKey(ctx, owner, scopes, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
		if err != nil {
			t.Fatal(err)
		}
		principal, err := agents.AuthenticateAgent(ctx, key.Key)
		if err != nil {
			t.Fatal(err)
		}
		return key.AgentKey, principal
	}
	keyA, pA := makePrincipal([]string{domain.ScopeCollectionRead})
	_, pB := makePrincipal([]string{domain.ScopeCollectionRead})
	_, noScope := makePrincipal([]string{domain.ScopeWorkspaceRead})
	if _, err := agents.CreateAgentKey(ctx, owner, []string{domain.ScopeCollectionRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}}); !errors.Is(err, domain.ErrAgentInput) {
		t.Fatalf("scene-targeted collection key accepted: %v", err)
	}
	for _, p := range []domain.Principal{pA, pB} {
		page, err := agents.ListCollections(ctx, p, ref.WorkspaceID, "", 1)
		if err != nil || len(page.Items) != 1 || page.NextCursor == "" {
			t.Fatalf("first page: %+v %v", page, err)
		}
		end, err := agents.ListCollections(ctx, p, ref.WorkspaceID, page.NextCursor, 1)
		if err != nil || len(end.Items) != 1 || end.NextCursor != "" {
			t.Fatalf("second page: %+v %v", end, err)
		}
		ids := map[uuid.UUID]bool{page.Items[0].ID: true, end.Items[0].ID: true}
		if !ids[first.ID] || !ids[second.ID] || ids[private.ID] {
			t.Fatalf("collection visibility: %+v %+v", page, end)
		}
		if _, err := agents.GetCollection(ctx, p, ref.WorkspaceID, private.ID); !errors.Is(err, domain.ErrInaccessible) {
			t.Fatalf("private get: %v", err)
		}
		detail, err := agents.GetCollection(ctx, p, ref.WorkspaceID, first.ID)
		if err != nil || detail.SceneCount != 1 || len(detail.Scenes) != 1 || detail.Scenes[0].ID != ref.SceneID {
			t.Fatalf("shared detail: %+v %v", detail, err)
		}
	}
	mustExec(t, r.db, `INSERT INTO scenes(id,workspace_id,title) SELECT gen_random_uuid(),?,'Bulk '||n FROM generate_series(1,100) n`, ref.WorkspaceID)
	mustExec(t, r.db, `INSERT INTO collection_scenes(workspace_id,collection_id,scene_id,position)
		SELECT ?,?,id,row_number() OVER (ORDER BY id) FROM scenes WHERE workspace_id=? AND title LIKE 'Bulk %'`, ref.WorkspaceID, first.ID, ref.WorkspaceID)
	if _, err := agents.GetCollection(ctx, pB, ref.WorkspaceID, first.ID); !errors.Is(err, domain.ErrAgentProjection) {
		t.Fatalf("unbounded detail accepted: %v", err)
	}
	if _, err := agents.ListCollections(ctx, noScope, ref.WorkspaceID, "", 50); !errors.Is(err, domain.ErrAccessDenied) {
		t.Fatalf("missing scope: %v", err)
	}
	if _, err := agents.ListCollections(ctx, pA, uuid.New(), "", 50); !errors.Is(err, domain.ErrInaccessible) && !errors.Is(err, domain.ErrAccessDenied) {
		t.Fatalf("foreign workspace: %v", err)
	}
	if _, err := agents.ListCollections(ctx, pA, ref.WorkspaceID, "not-a-uuid", 50); !errors.Is(err, domain.ErrAgentInput) {
		t.Fatalf("invalid cursor: %v", err)
	}
	mustExec(t, r.db, "UPDATE workspace_feature_policies SET collections_enabled=false WHERE workspace_id=?", ref.WorkspaceID)
	if _, err := agents.ListCollections(ctx, pA, ref.WorkspaceID, "", 50); !errors.Is(err, domain.ErrFeatureDisabled) {
		t.Fatalf("disabled policy: %v", err)
	}
	mustExec(t, r.db, "UPDATE workspace_feature_policies SET collections_enabled=true WHERE workspace_id=?", ref.WorkspaceID)
	mustExec(t, r.db, "UPDATE workspace_members SET role='editor' WHERE workspace_id=? AND user_id=?", ref.WorkspaceID, owner)
	if _, err := agents.ListCollections(ctx, pB, ref.WorkspaceID, "", 50); !errors.Is(err, domain.ErrAccessDenied) {
		t.Fatalf("owner-role loss: %v", err)
	}
	mustExec(t, r.db, "UPDATE workspace_members SET role='owner' WHERE workspace_id=? AND user_id=?", ref.WorkspaceID, owner)
	if err := agents.RevokeKey(ctx, owner, ref.WorkspaceID, keyA.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := agents.GetCollection(ctx, pA, ref.WorkspaceID, first.ID); !errors.Is(err, domain.ErrAgentCredential) {
		t.Fatalf("revoked key: %v", err)
	}
	var audited int64
	if err := r.db.Table("agent_operation_audit").Where("workspace_id=? AND tool IN ('list_collections','get_collection') AND scope=?", ref.WorkspaceID, domain.ScopeCollectionRead).Count(&audited).Error; err != nil || audited < 8 {
		t.Fatalf("audit count=%d err=%v", audited, err)
	}
	down, err := os.ReadFile("../../../migrations/000043_agent_collection_read.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := r.db.Exec(string(down)).Error; err == nil {
		t.Fatal("downgrade erased collection read audit values")
	}
}

func TestAgentCollectionManagementReceiptsAndPrivacy(t *testing.T) {
	r, agents, access, owner, ref := agentFixture(t)
	ctx := context.Background()
	mustExec(t, r.db, "UPDATE workspace_feature_policies SET collections_enabled=true WHERE workspace_id=?", ref.WorkspaceID)
	human := usecase.NewCollectionService(NewCollectionRepository(r.db), usecase.NewFeatureService(NewFeatureRepository(r.db), access), access)
	private, err := human.Create(ctx, domain.UserPrincipal(owner), ref.WorkspaceID, domain.CollectionCreateInput{RequestID: uuid.New(), Name: "Private plans", Visibility: domain.CollectionPrivate})
	if err != nil {
		t.Fatal(err)
	}
	makePrincipal := func(scopes []string) (domain.AgentKey, domain.Principal) {
		key, err := agents.CreateAgentKey(ctx, owner, scopes, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
		if err != nil {
			t.Fatal(err)
		}
		principal, err := agents.AuthenticateAgent(ctx, key.Key)
		if err != nil {
			t.Fatal(err)
		}
		return key.AgentKey, principal
	}
	keyA, pA := makePrincipal([]string{domain.ScopeCollectionManage, domain.ScopeSceneRead})
	_, pB := makePrincipal([]string{domain.ScopeCollectionManage, domain.ScopeSceneRead})
	_, readOnly := makePrincipal([]string{domain.ScopeCollectionRead})
	if _, err := agents.CreateAgentKey(ctx, owner, []string{domain.ScopeCollectionManage}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}}); !errors.Is(err, domain.ErrAgentInput) {
		t.Fatalf("targeted management key: %v", err)
	}
	if _, err := agents.UpdateCollection(ctx, pA, ref.WorkspaceID, private.ID, uuid.New(), private.Revision, "Exposed"); !errors.Is(err, domain.ErrInaccessible) {
		t.Fatalf("private update: %v", err)
	}
	if _, err := agents.DeleteCollection(ctx, pA, ref.WorkspaceID, private.ID, uuid.New(), private.Revision); !errors.Is(err, domain.ErrInaccessible) {
		t.Fatalf("private delete: %v", err)
	}
	requestID := uuid.New()
	created, err := agents.CreateCollection(ctx, pA, ref.WorkspaceID, requestID, "Shared plans")
	if err != nil || created.ID == uuid.Nil || created.Revision != 1 {
		t.Fatalf("create: %+v %v", created, err)
	}
	retry, err := agents.CreateCollection(ctx, pA, ref.WorkspaceID, requestID, "Shared plans")
	if err != nil || retry.ID != created.ID {
		t.Fatalf("create retry: %+v %v", retry, err)
	}
	if _, err := agents.CreateCollection(ctx, pA, ref.WorkspaceID, requestID, "Different"); !errors.Is(err, domain.ErrRequestIDReused) {
		t.Fatalf("changed create: %v", err)
	}
	if _, err := agents.CreateCollection(ctx, pB, ref.WorkspaceID, requestID, "Shared plans"); !errors.Is(err, domain.ErrRequestIDReused) {
		t.Fatalf("cross-key receipt reuse: %v", err)
	}
	if _, err := agents.CreateCollection(ctx, readOnly, ref.WorkspaceID, uuid.New(), "Denied"); !errors.Is(err, domain.ErrAccessDenied) {
		t.Fatalf("missing scope: %v", err)
	}
	if _, err := agents.CreateCollection(ctx, pA, uuid.New(), uuid.New(), "Foreign"); !errors.Is(err, domain.ErrAccessDenied) && !errors.Is(err, domain.ErrInaccessible) {
		t.Fatalf("foreign workspace: %v", err)
	}
	mustExec(t, r.db, "UPDATE workspace_feature_policies SET collections_enabled=false WHERE workspace_id=?", ref.WorkspaceID)
	if _, err := agents.CreateCollection(ctx, pA, ref.WorkspaceID, uuid.New(), "Disabled"); !errors.Is(err, domain.ErrFeatureDisabled) {
		t.Fatalf("disabled policy: %v", err)
	}
	mustExec(t, r.db, "UPDATE workspace_feature_policies SET collections_enabled=true WHERE workspace_id=?", ref.WorkspaceID)
	mustExec(t, r.db, "UPDATE workspace_members SET role='editor' WHERE workspace_id=? AND user_id=?", ref.WorkspaceID, owner)
	if _, err := agents.CreateCollection(ctx, pA, ref.WorkspaceID, uuid.New(), "No owner"); !errors.Is(err, domain.ErrAccessDenied) {
		t.Fatalf("lost owner role: %v", err)
	}
	mustExec(t, r.db, "UPDATE workspace_members SET role='owner' WHERE workspace_id=? AND user_id=?", ref.WorkspaceID, owner)
	updated, err := agents.UpdateCollection(ctx, pB, ref.WorkspaceID, created.ID, uuid.New(), created.Revision, "Renamed plans")
	if err != nil || updated.Revision != 2 || updated.Name != "Renamed plans" {
		t.Fatalf("update: %+v %v", updated, err)
	}
	if _, err := agents.UpdateCollection(ctx, pA, ref.WorkspaceID, created.ID, uuid.New(), created.Revision, "Stale"); !errors.Is(err, domain.ErrRevisionConflict) {
		t.Fatalf("stale update: %v", err)
	}
	_, noSceneRead := makePrincipal([]string{domain.ScopeCollectionManage})
	if _, err := agents.AddSceneToCollection(ctx, noSceneRead, ref.WorkspaceID, created.ID, ref.SceneID, uuid.New(), updated.Revision); !errors.Is(err, domain.ErrAccessDenied) {
		t.Fatalf("missing scene scope: %v", err)
	}
	hiddenID := uuid.New()
	mustExec(t, r.db, "INSERT INTO scenes(id,workspace_id,title,pending_duplicate) VALUES (?,?,?,true)", hiddenID, ref.WorkspaceID, "Hidden")
	if _, err := agents.AddSceneToCollection(ctx, pA, ref.WorkspaceID, created.ID, hiddenID, uuid.New(), updated.Revision); !errors.Is(err, domain.ErrInaccessible) {
		t.Fatalf("hidden scene accepted: %v", err)
	}
	added, err := agents.AddSceneToCollection(ctx, pA, ref.WorkspaceID, created.ID, ref.SceneID, uuid.New(), updated.Revision)
	if err != nil || added.Revision != 3 || added.SceneCount != 1 {
		t.Fatalf("add scene: %+v %v", added, err)
	}
	if _, err := agents.ReorderCollectionScenes(ctx, pA, ref.WorkspaceID, created.ID, uuid.New(), added.Revision, make([]uuid.UUID, 501)); !errors.Is(err, domain.ErrAgentInput) {
		t.Fatalf("unbounded order accepted: %v", err)
	}
	reordered, err := agents.ReorderCollectionScenes(ctx, pB, ref.WorkspaceID, created.ID, uuid.New(), added.Revision, []uuid.UUID{ref.SceneID})
	if err != nil || reordered.Revision != 4 {
		t.Fatalf("reorder: %+v %v", reordered, err)
	}
	removed, err := agents.RemoveSceneFromCollection(ctx, pB, ref.WorkspaceID, created.ID, ref.SceneID, uuid.New(), reordered.Revision)
	if err != nil || removed.Revision != 5 || removed.SceneCount != 0 {
		t.Fatalf("remove scene: %+v %v", removed, err)
	}
	deleteRequest := uuid.New()
	deleted, err := agents.DeleteCollection(ctx, pA, ref.WorkspaceID, created.ID, deleteRequest, removed.Revision)
	if err != nil || !deleted["deleted"] {
		t.Fatalf("delete: %+v %v", deleted, err)
	}
	deleted, err = agents.DeleteCollection(ctx, pA, ref.WorkspaceID, created.ID, deleteRequest, removed.Revision)
	if err != nil || !deleted["deleted"] {
		t.Fatalf("delete retry: %+v %v", deleted, err)
	}
	if _, err := agents.GetCollection(ctx, pA, ref.WorkspaceID, private.ID); !errors.Is(err, domain.ErrAccessDenied) {
		t.Fatalf("manage-only key gained read scope: %v", err)
	}
	var agentEvents int64
	if err := r.db.Table("workspace_events").Where("workspace_id=? AND actor_kind='agent' AND actor_id=? AND kind LIKE 'collection.%'", ref.WorkspaceID, pA.ID).Count(&agentEvents).Error; err != nil || agentEvents < 3 {
		t.Fatalf("agent events=%d err=%v", agentEvents, err)
	}
	var audits int64
	if err := r.db.Table("agent_operation_audit").Where("workspace_id=? AND scope=?", ref.WorkspaceID, domain.ScopeCollectionManage).Count(&audits).Error; err != nil || audits < 10 {
		t.Fatalf("management audits=%d err=%v", audits, err)
	}
	if err := agents.RevokeKey(ctx, owner, ref.WorkspaceID, keyA.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := agents.CreateCollection(ctx, pA, ref.WorkspaceID, uuid.New(), "Revoked"); !errors.Is(err, domain.ErrAgentCredential) {
		t.Fatalf("revoked create: %v", err)
	}
	down, err := os.ReadFile("../../../migrations/000044_agent_collection_manage.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := r.db.Exec(string(down)).Error; err == nil {
		t.Fatal("downgrade erased management audit values")
	}
}

func TestAgentWorkspaceRead(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	wide, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	p, err := s.AuthenticateAgent(ctx, wide.Key)
	if err != nil {
		t.Fatal(err)
	}
	w, err := s.GetWorkspace(ctx, p, ref.WorkspaceID)
	if err != nil || w.ID != ref.WorkspaceID || w.Name == "" {
		t.Fatalf("workspace detail: %+v %v", w, err)
	}
	policy, err := s.GetWorkspacePolicy(ctx, p, ref.WorkspaceID)
	if err != nil || policy.Revision < 1 {
		t.Fatalf("policy: %+v %v", policy, err)
	}
	mustExec(t, r.db, "UPDATE workspace_feature_policies SET presentation_enabled=true WHERE workspace_id=?", ref.WorkspaceID)
	next, err := s.GetWorkspacePolicy(ctx, p, ref.WorkspaceID)
	if err != nil || next.Revision != policy.Revision+1 || !next.PresentationEnabled {
		t.Fatalf("stale policy: %+v %v", next, err)
	}
	target, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	tp, _ := s.AuthenticateAgent(ctx, target.Key)
	if _, err = s.GetWorkspace(ctx, tp, ref.WorkspaceID); err == nil {
		t.Fatal("targeted key read workspace")
	}
	if _, err = s.GetWorkspacePolicy(ctx, tp, ref.WorkspaceID); err == nil {
		t.Fatal("targeted key read policy")
	}
	noScope, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	np, _ := s.AuthenticateAgent(ctx, noScope.Key)
	if _, err = s.GetWorkspace(ctx, np, ref.WorkspaceID); err == nil {
		t.Fatal("missing scope read workspace")
	}
	if _, err = s.GetWorkspacePolicy(ctx, np, ref.WorkspaceID); err == nil {
		t.Fatal("missing scope read policy")
	}
	if _, err = s.GetWorkspace(ctx, p, uuid.New()); err == nil {
		t.Fatal("foreign workspace read")
	}
	if err = s.RevokeKey(ctx, owner, ref.WorkspaceID, wide.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = s.GetWorkspace(ctx, p, ref.WorkspaceID); err == nil {
		t.Fatal("revoked key read workspace")
	}
	if _, err = s.GetWorkspacePolicy(ctx, p, ref.WorkspaceID); err == nil {
		t.Fatal("revoked key read policy")
	}
	down, err := os.ReadFile("../../../migrations/000041_agent_workspace_read.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err = r.db.Exec(string(down)).Error; err == nil {
		t.Fatal("downgrade discarded workspace read audit")
	}
}

func TestAgentWorkspaceMemberRoster(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	for _, role := range []string{"editor", "viewer"} {
		id := uuid.New()
		mustExec(t, r.db, "INSERT INTO users(id,email,name) VALUES (?,?,?)", id, id.String()+"@example.test", role)
		mustExec(t, r.db, "INSERT INTO workspace_members(workspace_id,user_id,role) VALUES (?,?,?)", ref.WorkspaceID, id, role)
	}
	key, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	p, err := s.AuthenticateAgent(ctx, key.Key)
	if err != nil {
		t.Fatal(err)
	}
	first, err := s.ListWorkspaceMembers(ctx, p, ref.WorkspaceID, "", 2)
	if err != nil || len(first.Items) != 2 || first.NextCursor == "" {
		t.Fatalf("first page: %+v %v", first, err)
	}
	second, err := s.ListWorkspaceMembers(ctx, p, ref.WorkspaceID, first.NextCursor, 2)
	if err != nil || len(second.Items) == 0 || second.NextCursor != "" {
		t.Fatalf("second page: %+v %v", second, err)
	}
	if first.Items[0].UserID.String() >= first.Items[1].UserID.String() || first.Items[1].UserID.String() >= second.Items[0].UserID.String() {
		t.Fatal("unstable member cursor order")
	}
	if _, err := s.ListWorkspaceMembers(ctx, p, ref.WorkspaceID, "", 51); !errors.Is(err, domain.ErrAgentInput) {
		t.Fatalf("unbounded page: %v", err)
	}
	target, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	tp, _ := s.AuthenticateAgent(ctx, target.Key)
	if _, err := s.ListWorkspaceMembers(ctx, tp, ref.WorkspaceID, "", 2); err == nil {
		t.Fatal("scene-targeted key read roster")
	}
	noScope, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	np, _ := s.AuthenticateAgent(ctx, noScope.Key)
	if _, err := s.ListWorkspaceMembers(ctx, np, ref.WorkspaceID, "", 2); err == nil {
		t.Fatal("missing scope read roster")
	}
	if _, err := s.ListWorkspaceMembers(ctx, p, uuid.New(), "", 2); err == nil {
		t.Fatal("foreign workspace read roster")
	}
	if err := s.RevokeKey(ctx, owner, ref.WorkspaceID, key.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.ListWorkspaceMembers(ctx, p, ref.WorkspaceID, "", 2); err == nil {
		t.Fatal("revoked key read roster")
	}
	down, err := os.ReadFile("../../../migrations/000049_agent_member_read.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := r.db.Exec(string(down)).Error; err == nil {
		t.Fatal("downgrade discarded member-read audit")
	}
}

func TestAgentWorkspaceMemberManagement(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	member := uuid.New()
	mustExec(t, r.db, "INSERT INTO users(id,email,name) VALUES (?,?,?)", member, member.String()+"@example.test", "Member")
	mustExec(t, r.db, "INSERT INTO workspace_members(workspace_id,user_id,role) VALUES (?,?,'viewer')", ref.WorkspaceID, member)
	key, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceMembersManage}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	p, err := s.AuthenticateAgent(ctx, key.Key)
	if err != nil {
		t.Fatal(err)
	}
	result, err := s.SetWorkspaceMemberRole(ctx, p, ref.WorkspaceID, member, domain.WorkspaceRoleEditor)
	if err != nil || result.Role != domain.WorkspaceRoleEditor {
		t.Fatalf("set member: %+v %v", result, err)
	}
	repeat, err := s.SetWorkspaceMemberRole(ctx, p, ref.WorkspaceID, member, domain.WorkspaceRoleEditor)
	if err != nil || repeat != result {
		t.Fatalf("repeat member role: %+v %v", repeat, err)
	}
	var role string
	if err := r.db.Raw("SELECT role FROM workspace_members WHERE workspace_id=? AND user_id=?", ref.WorkspaceID, member).Scan(&role).Error; err != nil || role != "editor" {
		t.Fatalf("role not persisted: %s %v", role, err)
	}
	if _, err := s.SetWorkspaceMemberRole(ctx, p, ref.WorkspaceID, owner, domain.WorkspaceRoleViewer); !errors.Is(err, domain.ErrOwnerProtected) {
		t.Fatalf("owner demotion: %v", err)
	}
	if _, err := s.RemoveWorkspaceMember(ctx, p, ref.WorkspaceID, owner); !errors.Is(err, domain.ErrOwnerProtected) {
		t.Fatalf("owner removal: %v", err)
	}
	if _, err := s.SetWorkspaceMemberRole(ctx, p, ref.WorkspaceID, member, domain.WorkspaceRoleOwner); !errors.Is(err, domain.ErrAgentInput) {
		t.Fatalf("invalid role: %v", err)
	}
	if _, err := s.SetWorkspaceMemberRole(ctx, p, uuid.New(), member, domain.WorkspaceRoleViewer); err == nil {
		t.Fatal("foreign workspace mutation")
	}
	if _, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceMembersManage}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}}); !errors.Is(err, domain.ErrAgentInput) {
		t.Fatalf("targeted manage key: %v", err)
	}
	read, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	rp, _ := s.AuthenticateAgent(ctx, read.Key)
	if _, err := s.RemoveWorkspaceMember(ctx, rp, ref.WorkspaceID, member); err == nil {
		t.Fatal("read key removed member")
	}
	removed, err := s.RemoveWorkspaceMember(ctx, p, ref.WorkspaceID, member)
	if err != nil || !removed.Removed {
		t.Fatalf("remove member: %+v %v", removed, err)
	}
	if _, err := s.RemoveWorkspaceMember(ctx, p, ref.WorkspaceID, member); err == nil {
		t.Fatal("repeat remove should report missing member")
	}
	if err := s.RevokeKey(ctx, owner, ref.WorkspaceID, key.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SetWorkspaceMemberRole(ctx, p, ref.WorkspaceID, member, domain.WorkspaceRoleViewer); err == nil {
		t.Fatal("revoked key changed member")
	}
	down, err := os.ReadFile("../../../migrations/000050_agent_member_manage.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := r.db.Exec(string(down)).Error; err == nil {
		t.Fatal("downgrade discarded member-management audit")
	}
}

func TestAgentInvitationLifecycle(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	a, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceInvitesManage}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	b, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceInvitesManage}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	pa, _ := s.AuthenticateAgent(ctx, a.Key)
	pb, _ := s.AuthenticateAgent(ctx, b.Key)
	first, err := s.CreateEmailInvite(ctx, pa, ref.WorkspaceID, " Invitee@Example.Test ", domain.WorkspaceRoleEditor)
	if err != nil || first.Invitation.Email != "invitee@example.test" || !strings.HasPrefix(first.InviteURL, "https://whiteboard.example.test/invite/") {
		t.Fatalf("create: %+v %v", first, err)
	}
	second, err := s.CreateEmailInvite(ctx, pb, ref.WorkspaceID, "second@example.test", domain.WorkspaceRoleViewer)
	if err != nil {
		t.Fatal(err)
	}
	if second.InviteURL == first.InviteURL {
		t.Fatal("invite secret reused")
	}
	page, err := s.ListInvites(ctx, pb, ref.WorkspaceID, "", 1)
	if err != nil || len(page.Items) != 1 || page.NextCursor == "" {
		t.Fatalf("page: %+v %v", page, err)
	}
	next, err := s.ListInvites(ctx, pb, ref.WorkspaceID, page.NextCursor, 1)
	if err != nil || len(next.Items) != 1 || next.NextCursor != "" {
		t.Fatalf("next: %+v %v", next, err)
	}
	for _, item := range append(page.Items, next.Items...) {
		if item.TokenHash != "" {
			t.Fatal("list leaked hash")
		}
	}
	if _, err := s.CreateEmailInvite(ctx, pb, ref.WorkspaceID, "bad", domain.WorkspaceRoleEditor); !errors.Is(err, domain.ErrAgentInput) {
		t.Fatalf("bad email: %v", err)
	}
	if _, err := s.CreateEmailInvite(ctx, pb, ref.WorkspaceID, "new@example.test", domain.WorkspaceRoleOwner); !errors.Is(err, domain.ErrAgentInput) {
		t.Fatalf("owner invite: %v", err)
	}
	if _, err := s.ListInvites(ctx, pa, uuid.New(), "", 10); err == nil {
		t.Fatal("foreign workspace read")
	}
	if _, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceInvitesManage}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}}); !errors.Is(err, domain.ErrAgentInput) {
		t.Fatalf("targeted key: %v", err)
	}
	read, err := s.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	pr, _ := s.AuthenticateAgent(ctx, read.Key)
	if _, err := s.ListInvites(ctx, pr, ref.WorkspaceID, "", 10); err == nil {
		t.Fatal("read key listed invites")
	}
	if _, err := s.RevokeInvite(ctx, pr, ref.WorkspaceID, first.Invitation.ID); err == nil {
		t.Fatal("read key revoked invite")
	}
	revoked, err := s.RevokeInvite(ctx, pa, ref.WorkspaceID, first.Invitation.ID)
	if err != nil || !revoked.Revoked {
		t.Fatalf("revoke: %+v %v", revoked, err)
	}
	if _, err := s.RevokeInvite(ctx, pb, ref.WorkspaceID, first.Invitation.ID); !errors.Is(err, domain.ErrInaccessible) {
		t.Fatalf("repeat revoke: %v", err)
	}
	page, err = s.ListInvites(ctx, pb, ref.WorkspaceID, "", 50)
	if err != nil || len(page.Items) != 1 || page.Items[0].ID != second.Invitation.ID {
		t.Fatalf("pending after revoke: %+v %v", page, err)
	}
	if err := s.RevokeKey(ctx, owner, ref.WorkspaceID, a.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.CreateEmailInvite(ctx, pa, ref.WorkspaceID, "third@example.test", domain.WorkspaceRoleViewer); err == nil {
		t.Fatal("revoked key created invite")
	}
	if err := r.db.Model(&domain.User{}).Where("id=?", owner).Update("deleted_at", time.Now()).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := s.ListInvites(ctx, pb, ref.WorkspaceID, "", 50); err == nil {
		t.Fatal("deactivated owner key listed invitations")
	}
	var audits []domain.AgentOperationAudit
	if err := r.db.Where("tool IN ?", []string{"list_invites", "create_email_invite", "revoke_invite"}).Find(&audits).Error; err != nil || len(audits) < 7 {
		t.Fatalf("audits: %d %v", len(audits), err)
	}
	down, err := os.ReadFile("../../../migrations/000051_agent_invitations.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := r.db.Exec(string(down)).Error; err == nil {
		t.Fatal("downgrade discarded invite audit")
	}
}

func TestAgentSceneOverrideLifecycle(t *testing.T) {
	r, agents, access, owner, ref := agentFixture(t)
	ctx := context.Background()
	members := []uuid.UUID{uuid.New(), uuid.New()}
	for _, member := range members {
		mustExec(t, r.db, "INSERT INTO users(id,email,name) VALUES (?,?,?)", member, member.String()+"@example.test", "Member")
		mustExec(t, r.db, "INSERT INTO workspace_members(workspace_id,user_id,role) VALUES (?,?,'viewer')", ref.WorkspaceID, member)
	}
	a, err := agents.CreateAgentKey(ctx, owner, []string{domain.ScopeScenePermissionsManage}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	b, err := agents.CreateAgentKey(ctx, owner, []string{domain.ScopeScenePermissionsManage}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	pa, _ := agents.AuthenticateAgent(ctx, a.Key)
	pb, _ := agents.AuthenticateAgent(ctx, b.Key)
	editor := domain.WorkspaceRoleEditor
	viewer := domain.WorkspaceRoleViewer
	if _, err := agents.SetSceneOverride(ctx, pa, ref, members[0], &editor); err != nil {
		t.Fatalf("set first: %v", err)
	}
	if _, err := agents.SetSceneOverride(ctx, pb, ref, members[1], &viewer); err != nil {
		t.Fatalf("set second: %v", err)
	}
	decision, err := access.Resolve(ctx, domain.UserPrincipal(members[0]), ref)
	if err != nil || decision.Access != domain.AccessEdit {
		t.Fatalf("effective editor: %+v %v", decision, err)
	}
	page, err := agents.ListSceneOverrides(ctx, pb, ref, "", 1)
	if err != nil || len(page.Items) != 1 || page.NextCursor == "" {
		t.Fatalf("first page: %+v %v", page, err)
	}
	next, err := agents.ListSceneOverrides(ctx, pa, ref, page.NextCursor, 1)
	if err != nil || len(next.Items) != 1 || next.NextCursor != "" || next.Items[0].UserID == page.Items[0].UserID {
		t.Fatalf("next page: %+v %v", next, err)
	}
	for _, item := range append(page.Items, next.Items...) {
		if item.WorkspaceID != ref.WorkspaceID || item.SceneID != ref.SceneID || item.UserID == owner {
			t.Fatalf("unexpected projection: %+v", item)
		}
	}
	if _, err := agents.SetSceneOverride(ctx, pb, ref, members[0], nil); err != nil {
		t.Fatalf("clear: %v", err)
	}
	decision, err = access.Resolve(ctx, domain.UserPrincipal(members[0]), ref)
	if err != nil || decision.Access != domain.AccessView {
		t.Fatalf("inherited viewer: %+v %v", decision, err)
	}
	page, err = agents.ListSceneOverrides(ctx, pa, ref, "", 50)
	if err != nil || len(page.Items) != 1 || page.Items[0].UserID != members[1] {
		t.Fatalf("after clear: %+v %v", page, err)
	}
	if _, err := agents.SetSceneOverride(ctx, pa, ref, owner, &viewer); !errors.Is(err, domain.ErrOwnerProtected) {
		t.Fatalf("owner: %v", err)
	}
	if _, err := agents.SetSceneOverride(ctx, pa, ref, uuid.New(), &editor); err == nil {
		t.Fatal("absent member accepted")
	}
	foreign := domain.SceneRef{WorkspaceID: ref.WorkspaceID, SceneID: uuid.New()}
	if _, err := agents.ListSceneOverrides(ctx, pa, foreign, "", 50); err == nil {
		t.Fatal("foreign scene read")
	}
	if _, err := agents.SetSceneOverride(ctx, pa, foreign, members[0], &editor); err == nil {
		t.Fatal("foreign scene mutation")
	}
	read, err := agents.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	pr, _ := agents.AuthenticateAgent(ctx, read.Key)
	if _, err := agents.ListSceneOverrides(ctx, pr, ref, "", 50); err == nil {
		t.Fatal("scene read key listed overrides")
	}
	if _, err := agents.SetSceneOverride(ctx, pr, ref, members[0], &editor); err == nil {
		t.Fatal("scene read key changed override")
	}
	if err := agents.RevokeKey(ctx, owner, ref.WorkspaceID, a.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := agents.ListSceneOverrides(ctx, pa, ref, "", 50); err == nil {
		t.Fatal("revoked key listed overrides")
	}
	var audits []domain.AgentOperationAudit
	if err := r.db.Where("tool IN ?", []string{"list_scene_overrides", "set_scene_override"}).Find(&audits).Error; err != nil || len(audits) < 6 {
		t.Fatalf("audit: %d %v", len(audits), err)
	}
	down, err := os.ReadFile("../../../migrations/000052_agent_scene_permissions.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := r.db.Exec(string(down)).Error; err == nil {
		t.Fatal("downgrade discarded scene permission audit")
	}
}

func TestAgentWorkspaceSettingsLifecycle(t *testing.T) {
	r, agents, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	keyA, err := agents.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceSettingsManage, domain.ScopeWorkspaceRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	keyB, err := agents.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceSettingsManage}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	pa, _ := agents.AuthenticateAgent(ctx, keyA.Key)
	pb, _ := agents.AuthenticateAgent(ctx, keyB.Key)
	name, err := agents.RenameWorkspace(ctx, pa, ref.WorkspaceID, "  Agent Lab  ")
	if err != nil || name.Name != "Agent Lab" || name.ID != ref.WorkspaceID {
		t.Fatalf("rename: %+v %v", name, err)
	}
	visible, err := agents.GetWorkspace(ctx, pa, ref.WorkspaceID)
	if err != nil || visible.Name != name.Name {
		t.Fatalf("read renamed: %+v %v", visible, err)
	}
	policy, err := agents.GetWorkspacePolicy(ctx, pa, ref.WorkspaceID)
	if err != nil {
		t.Fatal(err)
	}
	requestID := uuid.New()
	enabled := true
	patch := domain.WorkspaceFeaturePolicyPatch{CommentsEnabled: &enabled}
	updated, err := agents.UpdateWorkspacePolicy(ctx, pa, ref.WorkspaceID, requestID, policy.Revision, patch)
	if err != nil || !updated.CommentsEnabled || updated.Revision != policy.Revision+1 {
		t.Fatalf("policy: %+v %v", updated, err)
	}
	repeat, err := agents.UpdateWorkspacePolicy(ctx, pa, ref.WorkspaceID, requestID, policy.Revision, patch)
	if err != nil || repeat.Revision != updated.Revision {
		t.Fatalf("retry: %+v %v", repeat, err)
	}
	disabled := false
	if _, err := agents.UpdateWorkspacePolicy(ctx, pa, ref.WorkspaceID, requestID, policy.Revision, domain.WorkspaceFeaturePolicyPatch{CommentsEnabled: &disabled}); !errors.Is(err, domain.ErrRequestIDReused) {
		t.Fatalf("changed request ID: %v", err)
	}
	if _, err := agents.UpdateWorkspacePolicy(ctx, pb, ref.WorkspaceID, uuid.New(), policy.Revision, domain.WorkspaceFeaturePolicyPatch{CommentsEnabled: &disabled}); !errors.Is(err, domain.ErrRevisionConflict) {
		t.Fatalf("stale revision: %v", err)
	}
	updated, err = agents.UpdateWorkspacePolicy(ctx, pb, ref.WorkspaceID, uuid.New(), repeat.Revision, domain.WorkspaceFeaturePolicyPatch{CommentsEnabled: &disabled})
	if err != nil || updated.CommentsEnabled || updated.Revision != repeat.Revision+1 {
		t.Fatalf("second key policy: %+v %v", updated, err)
	}
	var receipt struct {
		PrincipalKind string
		PrincipalID   string
	}
	if err := r.db.Raw("SELECT principal_kind,principal_id FROM feature_mutation_receipts WHERE workspace_id=? AND request_id=?", ref.WorkspaceID, requestID).Scan(&receipt).Error; err != nil || receipt.PrincipalKind != "agent" || receipt.PrincipalID != pa.ID {
		t.Fatalf("receipt principal: %+v %v", receipt, err)
	}
	if _, err := agents.RenameWorkspace(ctx, pa, ref.WorkspaceID, "x"); !errors.Is(err, domain.ErrInvalidWorkspaceName) {
		t.Fatalf("short name: %v", err)
	}
	if _, err := agents.RenameWorkspace(ctx, pa, uuid.New(), "Foreign Lab"); err == nil {
		t.Fatal("foreign workspace rename")
	}
	if _, err := agents.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceSettingsManage}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}}); !errors.Is(err, domain.ErrAgentInput) {
		t.Fatalf("targeted settings key: %v", err)
	}
	read, err := agents.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	pr, _ := agents.AuthenticateAgent(ctx, read.Key)
	if _, err := agents.RenameWorkspace(ctx, pr, ref.WorkspaceID, "Denied Lab"); err == nil {
		t.Fatal("read key renamed workspace")
	}
	if _, err := agents.UpdateWorkspacePolicy(ctx, pr, ref.WorkspaceID, uuid.New(), updated.Revision, patch); err == nil {
		t.Fatal("read key changed policy")
	}
	if err := agents.RevokeKey(ctx, owner, ref.WorkspaceID, keyA.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := agents.RenameWorkspace(ctx, pa, ref.WorkspaceID, "After Revoke"); err == nil {
		t.Fatal("revoked key renamed")
	}
	if err := r.db.Model(&domain.User{}).Where("id=?", owner).Update("deleted_at", time.Now()).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := agents.UpdateWorkspacePolicy(ctx, pb, ref.WorkspaceID, uuid.New(), updated.Revision, patch); err == nil {
		t.Fatal("deactivated owner key changed policy")
	}
	var audits []domain.AgentOperationAudit
	if err := r.db.Where("tool IN ?", []string{"rename_workspace", "update_workspace_policy"}).Find(&audits).Error; err != nil || len(audits) < 9 {
		t.Fatalf("audits: %d %v", len(audits), err)
	}
	down, err := os.ReadFile("../../../migrations/000053_agent_workspace_settings.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := r.db.Exec(string(down)).Error; err == nil {
		t.Fatal("downgrade discarded workspace settings audit")
	}
}

func TestAgentDiscoveryCreateProjection(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	k, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeWorkspaceRead, domain.ScopeSceneRead, domain.ScopeSceneCreate}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if e != nil {
		t.Fatal(e)
	}
	p, _ := s.AuthenticateAgent(ctx, k.Key)
	other := uuid.New()
	mustExec(t, r.db, "INSERT INTO workspaces(id,name,owner_id) VALUES (?,'Hidden',?)", other, owner)
	ws, e := s.ListWorkspaces(ctx, p, "", 50)
	if e != nil || len(ws.Items) != 1 || ws.Items[0].ID != ref.WorkspaceID {
		t.Fatalf("workspace leak: %+v %v", ws, e)
	}
	if _, e = s.ListScenes(ctx, p, other, "", 50); e == nil {
		t.Fatal("enumerated other workspace")
	}
	created, e := s.CreateScene(ctx, p, ref.WorkspaceID, "Created")
	if e != nil {
		t.Fatal(e)
	}
	if !strings.Contains(string(created.Content), `"elements":[]`) {
		t.Fatal("invalid empty content")
	}
	page, e := s.ListScenes(ctx, p, ref.WorkspaceID, "", 1)
	if e != nil || len(page.Items) != 1 || page.NextCursor == "" {
		t.Fatalf("pagination: %+v %v", page, e)
	}
	next, e := s.ListScenes(ctx, p, ref.WorkspaceID, page.NextCursor, 1)
	if e != nil || len(next.Items) != 1 || next.Items[0].ID == page.Items[0].ID || next.NextCursor != "" {
		t.Fatalf("cursor failed: %+v %v", next, e)
	}
	if _, e = s.ListScenes(ctx, p, ref.WorkspaceID, "", 51); e == nil {
		t.Fatal("unbounded page accepted")
	}
	elements := make([]map[string]string, 501)
	for i := range elements {
		elements[i] = map[string]string{"id": uuid.NewString()}
	}
	b, _ := json.Marshal(map[string]any{"elements": elements})
	mustExec(t, r.db, "UPDATE scenes SET content=? WHERE id=?", string(b), ref.SceneID)
	if _, e = s.GetScene(ctx, p, ref); e != domain.ErrAgentProjection {
		t.Fatalf("unbounded projection: %v", e)
	}
}

func TestAgentAuthorityScopes(t *testing.T) {
	r, s, a, owner, ref := agentFixture(t)
	ctx := context.Background()
	caps, _ := usecase.NewCapabilityService(a, nil, nil, []byte(strings.Repeat("m", 32)))
	rooms, _ := usecase.NewRoomService(NewShareLinkRepository(r.db), a, []byte(strings.Repeat("r", 32)))
	for _, scope := range []string{domain.ScopeSceneRead, domain.ScopeSceneWrite} {
		k, e := s.CreateAgentKey(ctx, owner, []string{scope}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
		if e != nil {
			t.Fatal(e)
		}
		p, _ := s.AuthenticateAgent(ctx, k.Key)
		room, e := rooms.MintRoomToken(ctx, p, ref)
		if e != nil {
			t.Fatal(e)
		}
		identity, e := rooms.VerifyRoomToken(room.Token)
		if e != nil {
			t.Fatal(e)
		}
		for _, action := range []string{domain.ActionSceneRead, domain.ActionSceneUpdate, domain.ActionSceneCommand} {
			hash := strings.Repeat("a", 64)
			if action == domain.ActionSceneRead {
				hash = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
			}
			m := domain.SceneMutation{WorkspaceID: ref.WorkspaceID.String(), SceneID: ref.SceneID.String(), Action: action, RequestID: "agent-proof", PayloadHash: hash}
			grant, e := caps.AuthorizeCommand(ctx, identity.Principal, m)
			allowed := (scope == domain.ScopeSceneRead) == (action == domain.ActionSceneRead)
			if allowed && (e != nil || grant.Token == "") {
				t.Fatalf("allowed %s %s denied: %v", scope, action, e)
			}
			if !allowed && (e == nil || grant.Token != "") {
				t.Fatalf("scope escalation %s %s", scope, action)
			}
		}
		if e = s.RevokeKey(ctx, owner, ref.WorkspaceID, k.ID); e != nil {
			t.Fatal(e)
		}
		m := domain.SceneMutation{WorkspaceID: ref.WorkspaceID.String(), SceneID: ref.SceneID.String(), Action: domain.ActionSceneCommand, RequestID: "revoked", PayloadHash: strings.Repeat("a", 64)}
		if grant, e := caps.AuthorizeCommand(ctx, identity.Principal, m); e == nil || grant.Token != "" {
			t.Fatal("revoked key got authority grant")
		}
	}
}
func TestAgentHTTP(t *testing.T) {
	r, s, a, owner, ref := agentFixture(t)
	rooms, _ := usecase.NewRoomService(NewShareLinkRepository(r.db), a, []byte(strings.Repeat("r", 32)))
	h := handler.NewAgentHandler(s, rooms, a)
	auth := middleware.AuthMiddleware([]byte("login"))
	router := delivery.NewRouterWithAgents(nil, nil, nil, nil, handler.NewAssetHandler(nil), auth, a, nil, nil, nil, nil, nil, nil, nil, h)
	login, _ := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"sub": owner.String(), "exp": time.Now().Add(time.Hour).Unix()}).SignedString([]byte("login"))
	request := func(method, path, body, token string, want int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		rr := httptest.NewRecorder()
		router.ServeHTTP(accessMemoryResponse{rr}, req)
		if rr.Code != want {
			t.Fatalf("%s %s: %d want %d %s", method, path, rr.Code, want, rr.Body.String())
		}
		return rr
	}
	base := "/api/v1/workspaces/" + ref.WorkspaceID.String() + "/agent-keys"
	created := request("POST", base, `{"scopes":["workspace:read","scene:read"]}`, login, 201)
	var k domain.KeyOnce
	if e := json.Unmarshal(created.Body.Bytes(), &k); e != nil {
		t.Fatal(e)
	}
	request("GET", base, "", k.Key, 401)
	request("GET", "/api/v1/users/me", "", k.Key, 401)
	request("GET", "/api/v1/agent/auth", "", login, 401)
	request("GET", "/api/v1/agent/workspaces", "", k.Key, 200)
	correlation := uuid.New()
	req := httptest.NewRequest("GET", "/api/v1/agent/workspaces", nil)
	req.Header.Set("Authorization", "Bearer "+k.Key)
	req.Header.Set("X-Agent-Call-ID", correlation.String())
	req.Header.Set("X-Agent-Key-ID", uuid.NewString()) // Untrusted metadata cannot forge identity.
	rr := httptest.NewRecorder()
	router.ServeHTTP(accessMemoryResponse{rr}, req)
	if rr.Code != 200 || rr.Header().Get("X-Agent-Call-ID") != correlation.String() {
		t.Fatalf("correlation response: %d %s", rr.Code, rr.Header())
	}
	var event domain.AgentOperationAudit
	if e := r.db.Where("correlation_id=?", correlation).First(&event).Error; e != nil || event.KeyID != k.ID || event.PrincipalID != "agent:"+k.ID.String() {
		t.Fatalf("correlation/key binding: %+v %v", event, e)
	}
	req.Header.Set("X-Agent-Call-ID", "invalid-private-correlation")
	rr = httptest.NewRecorder()
	router.ServeHTTP(accessMemoryResponse{rr}, req)
	if rr.Code != 400 {
		t.Fatal("invalid correlation accepted")
	}

	request("POST", "/api/v1/agent/workspaces/"+ref.WorkspaceID.String()+"/scenes", `{"title":"Denied"}`, k.Key, 403)
	moveKey, e := s.CreateAgentKey(context.Background(), owner, []string{domain.ScopeSceneMove}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if e != nil {
		t.Fatal(e)
	}
	movePath := "/api/v1/agent/workspaces/" + ref.WorkspaceID.String() + "/scenes/" + ref.SceneID.String() + "/folder"
	request("PUT", movePath, `{"folderId":null}`, moveKey.Key, 200)
	request("PUT", movePath, `{}`, moveKey.Key, 400)
	request("PUT", movePath, `{"folderId":null}`, k.Key, 403)
	request("GET", base, "", login, 200)
	request("DELETE", base+"/"+k.ID.String(), "", login, 204)
	request("GET", "/api/v1/agent/auth", "", k.Key, 401)
}

func TestAgentLayoutAuditScope(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	key, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneExport}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if e != nil {
		t.Fatal(e)
	}
	p, e := s.AuthenticateAgent(ctx, key.Key)
	if e != nil {
		t.Fatal(e)
	}
	_, e = s.RunAuditedRemoteOperation(ctx, p, "check_layout", ref, func(ctx domain.Context) (any, error) {
		return map[string]bool{"projected": true}, s.RequireScope(ctx, p, ref, domain.ScopeSceneExport)
	})
	if e != nil {
		t.Fatal(e)
	}
	var event domain.AgentOperationAudit
	if e = r.db.Where("key_id=? AND tool='check_layout'", key.ID).First(&event).Error; e != nil || event.Scope != domain.ScopeSceneExport || event.Outcome != "success" {
		t.Fatalf("layout audit: %+v %v", event, e)
	}
	if e = s.RevokeKey(ctx, owner, ref.WorkspaceID, key.ID); e != nil {
		t.Fatal(e)
	}
	if _, e = s.RunAuditedRemoteOperation(ctx, p, "check_layout", ref, func(ctx domain.Context) (any, error) {
		return nil, s.RequireScope(ctx, p, ref, domain.ScopeSceneExport)
	}); e == nil {
		t.Fatal("revoked layout key accepted")
	}
}

func TestAgentManagementAndAudit(t *testing.T) {
	r, s, a, owner, ref := agentFixture(t)
	ctx := context.Background()
	outsider := uuid.New()
	if _, e := s.CreateAgentKey(ctx, outsider, []string{domain.ScopeSceneRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID}); e == nil {
		t.Fatal("nonowner created key")
	}
	for _, scopes := range [][]string{{}, {"manage"}, {domain.ScopeSceneRead, domain.ScopeSceneRead}} {
		if _, e := s.CreateAgentKey(ctx, owner, scopes, domain.AgentTargets{WorkspaceID: ref.WorkspaceID}); e == nil {
			t.Fatal("invalid scopes accepted")
		}
	}
	if _, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneCreate}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}}); e == nil {
		t.Fatal("targeted create key accepted")
	}
	k, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if e != nil {
		t.Fatal(e)
	}
	if _, e = s.ListKeys(ctx, outsider, ref.WorkspaceID); e == nil {
		t.Fatal("nonowner listed keys")
	}
	var before int64
	r.db.Table("workspaces").Select("acl_version").Where("id=?", ref.WorkspaceID).Scan(&before)
	abort := context.Canceled
	e = a.WithWorkspaceLock(ctx, ref.WorkspaceID, owner, func(ctx domain.Context) error {
		if e := s.RevokeKey(ctx, owner, ref.WorkspaceID, k.ID); e != nil {
			return e
		}
		return abort
	})
	if e != abort {
		t.Fatal(e)
	}
	if _, e = s.AuthenticateAgent(ctx, k.Key); e != nil {
		t.Fatal("rollback lost key")
	}
	if e = s.RevokeKey(ctx, owner, ref.WorkspaceID, k.ID); e != nil {
		t.Fatal(e)
	}
	var after int64
	r.db.Table("workspaces").Select("acl_version").Where("id=?", ref.WorkspaceID).Scan(&after)
	if after != before+1 {
		t.Fatalf("key revoke ACL bump %d -> %d", before, after)
	}
	var count int64
	r.db.Table("acl_audit_events").Where("subject_id=? AND actor_id=? AND event_type='agent_key_update'", k.ID, owner).Count(&count)
	if count != 1 {
		t.Fatal("missing key-ID-only audit")
	}
	var logs bytes.Buffer
	db := r.db.Session(&gorm.Session{Logger: logger.New(log.New(&logs, "", 0), logger.Config{LogLevel: logger.Info})})
	logged := NewAgentRepository(db)
	_, _ = logged.FindHash(ctx, "private-credential-hash")
	k.TokenHash = "private-credential-hash"
	k.ID = uuid.New()
	_ = logged.Create(ctx, &k.AgentKey)
	if strings.Contains(logs.String(), "private-credential-hash") {
		t.Fatal("credential SQL logged")
	}
}

func TestAgentListHonorsOwnerRevocationLock(t *testing.T) {
	r, s, a, owner, ref := agentFixture(t)
	ctx := context.Background()
	if _, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID}); e != nil {
		t.Fatal(e)
	}
	other := secondCapabilityDB(t, r.db)
	otherAccess, _ := usecase.NewAccessService(NewAccessRepository(other))
	second := usecase.NewAgentService(NewAgentRepository(other), otherAccess)
	result := make(chan error, 1)
	e := a.WithWorkspaceLock(ctx, ref.WorkspaceID, owner, func(ctx domain.Context) error {
		if e := accessDB(ctx, r.db).Exec("UPDATE users SET deleted_at=now() WHERE id=?", owner).Error; e != nil {
			return e
		}
		go func() { _, e := second.ListKeys(context.Background(), owner, ref.WorkspaceID); result <- e }()
		select {
		case e := <-result:
			t.Fatalf("key list bypassed authority transaction: %v", e)
		case <-time.After(50 * time.Millisecond):
		}
		return nil
	})
	if e != nil {
		t.Fatal(e)
	}
	select {
	case e := <-result:
		if e == nil {
			t.Fatal("revoked owner listed keys")
		}
	case <-time.After(time.Second):
		t.Fatal("list blocked after commit")
	}
}

func TestAgentOperationAudit(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.WithValue(context.Background(), domain.AgentAuditCorrelationKey{}, uuid.New())
	k, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneRead, domain.ScopeSceneCreate}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if e != nil {
		t.Fatal(e)
	}
	p, _ := s.AuthenticateAgent(ctx, k.Key)
	created, e := s.CreateScene(ctx, p, ref.WorkspaceID, "private-title-not-for-audit")
	if e != nil {
		t.Fatal(e)
	}
	_, _ = s.ListWorkspaces(ctx, p, "", 50)
	_, _ = s.ListScenes(ctx, p, ref.WorkspaceID, "", 51)
	_, _ = s.GetScene(ctx, p, ref)
	var events []domain.AgentOperationAudit
	if e = r.db.Order("created_at").Find(&events).Error; e != nil {
		t.Fatal(e)
	}
	if len(events) != 4 {
		t.Fatalf("expected four operation audits, got %d", len(events))
	}
	for i, event := range events {
		if event.KeyID != k.ID || event.PrincipalID != p.ID || event.WorkspaceID != ref.WorkspaceID || event.CorrelationID != ctx.Value(domain.AgentAuditCorrelationKey{}).(uuid.UUID) || event.Provenance != "go_operation" || event.LatencyMs < 0 {
			t.Fatalf("bad binding: %+v", event)
		}
		want := []string{"success", "denied", "invalid", "success"}[i]
		if event.Outcome != want {
			t.Fatalf("audit outcome %s want %s", event.Outcome, want)
		}
	}
	if events[0].SceneID == nil || *events[0].SceneID != created.ID || events[0].Tool != "create_scene" {
		t.Fatal("created scene absent from audit")
	}
	encoded, _ := json.Marshal(events)
	for _, secret := range []string{k.Key, k.TokenHash, "private-title-not-for-audit", "elements"} {
		if strings.Contains(string(encoded), secret) {
			t.Fatalf("audit leaked %q", secret)
		}
	}
}
func TestAgentCreateAuditAtomic(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	k, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneCreate}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if e != nil {
		t.Fatal(e)
	}
	p, _ := s.AuthenticateAgent(ctx, k.Key)
	mustExec(t, r.db, "CREATE FUNCTION fail_agent_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'audit unavailable'; END $$; CREATE TRIGGER fail_agent_audit BEFORE INSERT ON agent_operation_audit FOR EACH ROW EXECUTE FUNCTION fail_agent_audit()")
	if _, e = s.CreateScene(ctx, p, ref.WorkspaceID, "Must roll back"); e == nil {
		t.Fatal("unaudited create succeeded")
	}
	var count int64
	r.db.Table("scenes").Where("title='Must roll back'").Count(&count)
	if count != 0 {
		t.Fatal("create escaped failed audit transaction")
	}
}

func TestAgentFailureAuditPreservesError(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	key, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneCreate}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if e != nil {
		t.Fatal(e)
	}
	principal, e := s.AuthenticateAgent(ctx, key.Key)
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, r.db, "CREATE FUNCTION fail_agent_create() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'private database failure'; END $$; CREATE TRIGGER fail_agent_create BEFORE INSERT ON scenes FOR EACH ROW EXECUTE FUNCTION fail_agent_create()")
	_, e = s.CreateScene(ctx, principal, ref.WorkspaceID, "private title")
	if e == nil || !strings.Contains(e.Error(), "private database failure") {
		t.Fatalf("operation error was lost: %v", e)
	}
	var event domain.AgentOperationAudit
	if e = r.db.First(&event).Error; e != nil {
		t.Fatal(e)
	}
	if event.Outcome != "failure" || event.FailureClass != "OPERATION_UNAVAILABLE" || event.KeyID != key.ID || event.Tool != "create_scene" {
		t.Fatalf("bad failure audit: %+v", event)
	}
	encoded, _ := json.Marshal(event)
	if strings.Contains(string(encoded), "private") {
		t.Fatal("raw error leaked into audit")
	}
}
