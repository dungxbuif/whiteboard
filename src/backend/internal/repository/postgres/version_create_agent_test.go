package postgres

import (
	"context"
	"crypto/sha256"
	"devtool/internal/delivery/http/handler"
	"devtool/internal/domain"
	"devtool/internal/usecase"
	"encoding/hex"
	"encoding/json"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

func TestAgentVersionManageScopeIssuance(t *testing.T) {
	_, agents, _, owner, ref := agentFixture(t)
	if _, err := agents.CreateAgentKey(context.Background(), owner, []string{"version:manage"}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}}); err != nil {
		t.Fatal(err)
	}
	if _, err := agents.CreateAgentKey(context.Background(), uuid.New(), []string{"version:manage"}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID}); err == nil {
		t.Fatal("non-owner issued key")
	}
}

type versionCreateRemote struct {
	t         *testing.T
	principal string
	calls     int
}

func (r *versionCreateRemote) Call(_ domain.Context, op string, ref domain.SceneRef, envelope map[string]any, _ int64) (json.RawMessage, error) {
	r.calls++
	input := envelope["input"].(domain.CreateVersionInput)
	claims := &domain.MutationClaims{}
	_, err := jwt.ParseWithClaims(envelope["grant"].(string), claims, func(*jwt.Token) (any, error) { return []byte(strings.Repeat("v", 32)), nil }, jwt.WithValidMethods([]string{"HS256"}))
	if err != nil {
		r.t.Fatal(err)
	}
	payload, _ := json.Marshal(input)
	digest := sha256.Sum256(payload)
	if op != "versions" || claims.Action != domain.ActionVersionCreate || claims.ExpectedSequence != input.ExpectedSequence || claims.RequestID != input.RequestID.String() || claims.PayloadHash != hex.EncodeToString(digest[:]) || claims.PrincipalType != domain.PrincipalAgent || claims.PrincipalID != r.principal || claims.ExpiresAt.Time.After(time.Now().Add(domain.MutationLifetime)) {
		r.t.Fatalf("unbound grant: %+v", claims)
	}
	if input.ExpectedSequence != "7" {
		return nil, &domain.AgentCollabError{Status: 409, Code: "CONFLICT"}
	}
	return json.Marshal(domain.SceneVersion{ID: uuid.New(), DocumentID: uuid.New(), SceneID: ref.SceneID, Sequence: input.ExpectedSequence, Creator: domain.VersionCreator{Kind: domain.PrincipalAgent, ID: claims.PrincipalID}, Content: json.RawMessage(`{"files":{}}`), Assets: map[string]domain.AssetViewResponse{"secret": {}}})
}

func TestAgentVersionCreateRouteAuthorityAndAudit(t *testing.T) {
	repo, agents, access, owner, ref := agentFixture(t)
	for _, name := range []string{"000018_scene_versions.up.sql", "000063_agent_version_create.up.sql"} {
		data, err := os.ReadFile("../../../migrations/" + name)
		if err != nil {
			t.Fatal(err)
		}
		mustExec(t, repo.db, string(data))
	}
	mustExec(t, repo.db, "UPDATE workspace_feature_policies SET versions_enabled=true WHERE workspace_id=?", ref.WorkspaceID)
	caps, err := usecase.NewCapabilityService(access, nil, nil, []byte(strings.Repeat("v", 32)))
	if err != nil {
		t.Fatal(err)
	}
	remote := &versionCreateRemote{t: t}
	agents.SetDuplicateService(usecase.NewVersionService(NewVersionRepository(repo.db), usecase.NewFeatureService(NewFeatureRepository(repo.db), access), caps, remote))
	routes := handler.NewAgentHandler(agents, nil, access).Routes()
	createKey := func(scope string, target uuid.UUID) domain.KeyOnce {
		k, e := agents.CreateAgentKey(context.Background(), owner, []string{scope}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{target}})
		if e != nil {
			t.Fatal(e)
		}
		return k
	}
	key := createKey("version:manage", ref.SceneID)
	remote.principal = "agent:" + key.ID.String()
	path := "/workspaces/" + ref.WorkspaceID.String() + "/scenes/" + ref.SceneID.String() + "/versions"
	body := `{"requestId":"` + uuid.NewString() + `","expectedSequence":"7","label":"checkpoint α","pinned":true}`
	request := func(token, method, url, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, url, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		out := httptest.NewRecorder()
		routes.ServeHTTP(out, req)
		return out
	}
	out := request(key.Key, "POST", path, body)
	if out.Code != 201 {
		t.Fatalf("create %d %s", out.Code, out.Body.String())
	}
	if strings.Contains(out.Body.String(), "content") || strings.Contains(out.Body.String(), "assets") {
		t.Fatal("leaked content/assets")
	}
	var result domain.SceneVersion
	if json.Unmarshal(out.Body.Bytes(), &result) != nil || result.Creator.ID != remote.principal || result.Creator.Kind != domain.PrincipalAgent {
		t.Fatalf("creator: %s", out.Body.String())
	}
	if out := request(key.Key, "GET", path, ""); out.Code != 403 {
		t.Fatalf("manage implied read: %d", out.Code)
	}
	calls := remote.calls
	for _, scope := range []string{domain.ScopeVersionRead, domain.ScopeSceneWrite} {
		k := createKey(scope, ref.SceneID)
		if out := request(k.Key, "POST", path, body); out.Code != 403 {
			t.Fatalf("scope %s: %d %s", scope, out.Code, out.Body.String())
		}
	}
	other := uuid.New()
	mustExec(t, repo.db, "INSERT INTO scenes(id,workspace_id,title) VALUES (?,?,'Other')", other, ref.WorkspaceID)
	foreign := createKey("version:manage", other)
	if out := request(foreign.Key, "POST", path, body); out.Code < 400 {
		t.Fatal("foreign target accepted")
	}
	for _, bad := range []string{strings.Replace(body, `"7"`, `"01"`, 1), strings.Replace(body, `"checkpoint α"`, `" "`, 1), strings.TrimSuffix(body, "}") + `,"extra":true}`, body + `{}`, strings.Replace(body, `"pinned":true`, `"pinned":null`, 1)} {
		if out := request(key.Key, "POST", path, bad); out.Code != 400 {
			t.Fatalf("invalid body %d %s", out.Code, out.Body.String())
		}
	}
	if remote.calls != calls {
		t.Fatal("denied request reached writer")
	}
	if out := request(key.Key, "POST", path, strings.Replace(body, `"7"`, `"6"`, 1)); out.Code != 409 {
		t.Fatalf("stale: %d", out.Code)
	}
	mustExec(t, repo.db, "UPDATE workspace_feature_policies SET versions_enabled=false WHERE workspace_id=?", ref.WorkspaceID)
	if out := request(key.Key, "POST", path, body); out.Code != 403 {
		t.Fatalf("disabled: %d", out.Code)
	}
	mustExec(t, repo.db, "UPDATE workspace_feature_policies SET versions_enabled=true WHERE workspace_id=?", ref.WorkspaceID)
	p := domain.Principal{Kind: domain.PrincipalAgent, ID: remote.principal, GrantID: key.ID.String(), CredentialExpiresAt: time.Now().Add(time.Minute)}
	mutation := domain.SceneMutation{WorkspaceID: ref.WorkspaceID.String(), SceneID: ref.SceneID.String(), Action: domain.ActionVersionRestore, RequestID: uuid.NewString(), PayloadHash: strings.Repeat("a", 64), ExpectedSequence: "7"}
	if _, err := caps.AuthorizeCommand(context.Background(), p, mutation); err == nil {
		t.Fatal("agent restore authorized")
	}
	mustExec(t, repo.db, "UPDATE workspace_members SET role='editor' WHERE workspace_id=? AND user_id=?", ref.WorkspaceID, owner)
	if out := request(key.Key, "POST", path, body); out.Code != 403 {
		t.Fatalf("owner role lost: %d %s", out.Code, out.Body.String())
	}
	mustExec(t, repo.db, "UPDATE workspace_members SET role='owner' WHERE workspace_id=? AND user_id=?", ref.WorkspaceID, owner)
	mustExec(t, repo.db, "UPDATE agent_keys SET revoked_at=clock_timestamp() WHERE id=?", key.ID)
	if out := request(key.Key, "POST", path, body); out.Code != 401 {
		t.Fatalf("revoked: %d", out.Code)
	}
	var count int64
	if err := repo.db.Table("agent_operation_audit").Where("tool=? AND scope=? AND outcome=? AND principal_id=?", "create_scene_version", "version:manage", "success", p.ID).Count(&count).Error; err != nil || count != 1 {
		t.Fatalf("success audit count=%d err=%v", count, err)
	}
	down, err := os.ReadFile("../../../migrations/000063_agent_version_create.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if repo.db.Exec(string(down)).Error == nil {
		t.Fatal("down allowed audit loss")
	}
}

func TestAgentVersionCreateMigrationGuard(t *testing.T) {
	repo, _, _, _, ref := agentFixture(t)
	for _, name := range []string{"000018_scene_versions.up.sql", "000063_agent_version_create.up.sql"} {
		data, err := os.ReadFile("../../../migrations/" + name)
		if err != nil {
			t.Fatal(err)
		}
		mustExec(t, repo.db, string(data))
	}
	down, err := os.ReadFile("../../../migrations/000063_agent_version_create.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, repo.db, string(down))
	up, err := os.ReadFile("../../../migrations/000063_agent_version_create.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, repo.db, string(up))
	content := `{"elements":[],"appState":{},"files":{}}`
	mustExec(t, repo.db, "INSERT INTO scene_versions(workspace_id,scene_id,document_id,source_sequence,content,content_bytes,content_hash,byte_size,kind,creator_kind,creator_id,request_id,payload_hash) VALUES (?,?,?,7,?::jsonb,?,repeat('a',64),?,'manual','agent',?,?,repeat('b',64))", ref.WorkspaceID, ref.SceneID, uuid.New(), content, []byte(content), len(content), "agent:"+uuid.NewString(), uuid.NewString())
	if repo.db.Exec(string(down)).Error == nil {
		t.Fatal("down allowed agent version loss")
	}
}
