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

func TestAgentVersionRestoreScopeIssuance(t *testing.T) {
	_, agents, _, owner, ref := agentFixture(t)
	if _, err := agents.CreateAgentKey(context.Background(), owner, []string{"version:restore"}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}}); err != nil {
		t.Fatal(err)
	}
	if _, err := agents.CreateAgentKey(context.Background(), uuid.New(), []string{"version:restore"}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID}); err == nil {
		t.Fatal("non-owner issued restore key")
	}
}

type versionRestoreRemote struct {
	t         *testing.T
	principal string
	calls     int
	recovery  uuid.UUID
}

func (r *versionRestoreRemote) Call(_ domain.Context, op string, ref domain.SceneRef, envelope map[string]any, _ int64) (json.RawMessage, error) {
	r.calls++
	input := envelope["input"].(domain.RestoreVersionInput)
	claims := &domain.MutationClaims{}
	_, err := jwt.ParseWithClaims(envelope["grant"].(string), claims, func(*jwt.Token) (any, error) { return []byte(strings.Repeat("v", 32)), nil }, jwt.WithValidMethods([]string{"HS256"}))
	if err != nil {
		r.t.Fatal(err)
	}
	payload := `{"workspaceId":"` + ref.WorkspaceID.String() + `","sceneId":"` + ref.SceneID.String() + `","versionId":"` + input.VersionID.String() + `","requestId":"` + input.RequestID.String() + `","expectedSequence":"` + input.ExpectedSequence + `"}`
	digest := sha256.Sum256([]byte(payload))
	if op != "version-restore" || claims.Action != "version:restore" || claims.WorkspaceID != ref.WorkspaceID.String() || claims.SceneID != ref.SceneID.String() || claims.ExpectedSequence != input.ExpectedSequence || claims.RequestID != input.RequestID.String() || claims.PayloadHash != hex.EncodeToString(digest[:]) || claims.PrincipalType != domain.PrincipalAgent || claims.PrincipalID != r.principal || claims.GrantID != strings.TrimPrefix(r.principal, "agent:") || claims.Access != domain.AccessEdit || claims.ExpiresAt.Time.After(time.Now().Add(domain.MutationLifetime)) {
		r.t.Fatalf("unbound restore grant: %+v", claims)
	}
	if input.ExpectedSequence != "7" {
		return nil, &domain.AgentCollabError{Status: 409, Code: "CONFLICT"}
	}
	return json.Marshal(domain.RestoreVersionResult{RequestID: input.RequestID, Sequence: "8", StateVector: "AA==", PreRestoreVersionID: r.recovery})
}

func TestAgentVersionRestoreRouteAuthorityAndAudit(t *testing.T) {
	repo, agents, access, owner, ref := agentFixture(t)
	data, err := os.ReadFile("../../../migrations/000068_agent_version_restore.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, repo.db, string(data))
	mustExec(t, repo.db, "UPDATE workspace_feature_policies SET versions_enabled=true WHERE workspace_id=?", ref.WorkspaceID)
	caps, err := usecase.NewCapabilityService(access, nil, nil, []byte(strings.Repeat("v", 32)))
	if err != nil {
		t.Fatal(err)
	}
	remote := &versionRestoreRemote{t: t, recovery: uuid.New()}
	agents.SetDuplicateService(usecase.NewVersionService(nil, usecase.NewFeatureService(NewFeatureRepository(repo.db), access), caps, remote))
	routes := handler.NewAgentHandler(agents, nil, access).Routes()
	keyFor := func(scopes []string, target uuid.UUID) domain.KeyOnce {
		k, e := agents.CreateAgentKey(context.Background(), owner, scopes, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{target}})
		if e != nil {
			t.Fatal(e)
		}
		return k
	}
	key := keyFor([]string{"version:restore"}, ref.SceneID)
	remote.principal = "agent:" + key.ID.String()
	versionID, requestID := uuid.NewString(), uuid.NewString()
	path := "/workspaces/" + ref.WorkspaceID.String() + "/scenes/" + ref.SceneID.String() + "/versions/" + versionID + "/restore"
	body := `{"requestId":"` + requestID + `","expectedSequence":"7"}`
	request := func(token, url, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", url, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		out := httptest.NewRecorder()
		routes.ServeHTTP(out, req)
		return out
	}
	out := request(key.Key, path, body)
	if out.Code != 200 {
		t.Fatalf("restore %d %s", out.Code, out.Body.String())
	}
	var result domain.RestoreVersionResult
	if json.Unmarshal(out.Body.Bytes(), &result) != nil || result.PreRestoreVersionID != remote.recovery || result.RequestID.String() != requestID || result.Sequence != "8" || result.StateVector != "AA==" || out.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("receipt %s", out.Body.String())
	}
	for _, scopes := range [][]string{{"version:read"}, {"version:manage"}, {"scene:write"}, {"version:manage", "scene:write"}} {
		k := keyFor(scopes, ref.SceneID)
		if out := request(k.Key, path, body); out.Code != 403 {
			t.Fatalf("scopes %v: %d %s", scopes, out.Code, out.Body.String())
		}
	}
	calls := remote.calls
	for _, bad := range []string{
		strings.Replace(body, `"7"`, `"01"`, 1), strings.Replace(body, `"7"`, `"-1"`, 1), strings.Replace(body, `"7"`, `"9223372036854775808"`, 1), strings.Replace(body, `"7"`, `7`, 1), strings.Replace(body, requestID, "00000000-0000-0000-0000-000000000000", 1), strings.Replace(body, requestID, "11111111-1111-1111-8111-111111111111", 1), strings.TrimSuffix(body, "}") + `,"extra":true}`, body + `{}`, `{"expectedSequence":"7"}`, `{"requestId":"` + requestID + `"}`,
	} {
		if out := request(key.Key, path, bad); out.Code != 400 {
			t.Fatalf("bad body %s: %d %s", bad, out.Code, out.Body.String())
		}
	}
	for _, badPath := range []string{path + "?extra=1", strings.Replace(path, versionID, "11111111-1111-1111-8111-111111111111", 1)} {
		if out := request(key.Key, badPath, body); out.Code != 400 {
			t.Fatalf("bad path %d %s", out.Code, out.Body.String())
		}
	}
	other := uuid.New()
	mustExec(t, repo.db, "INSERT INTO scenes(id,workspace_id,title) VALUES (?,?,'Other')", other, ref.WorkspaceID)
	foreign := keyFor([]string{"version:restore"}, other)
	if out := request(foreign.Key, path, body); out.Code < 400 {
		t.Fatal("target mismatch allowed")
	}
	if out := request(key.Key, strings.Replace(path, ref.WorkspaceID.String(), uuid.NewString(), 1), body); out.Code < 400 {
		t.Fatal("workspace mismatch allowed")
	}
	if remote.calls != calls {
		t.Fatal("denied request reached writer")
	}
	if out := request(key.Key, path, strings.Replace(body, `"7"`, `"6"`, 1)); out.Code != 409 {
		t.Fatalf("stale %d %s", out.Code, out.Body.String())
	}
	calls = remote.calls
	mustExec(t, repo.db, "UPDATE workspace_feature_policies SET versions_enabled=false WHERE workspace_id=?", ref.WorkspaceID)
	if out := request(key.Key, path, body); out.Code != 403 {
		t.Fatalf("policy %d %s", out.Code, out.Body.String())
	}
	mustExec(t, repo.db, "UPDATE workspace_feature_policies SET versions_enabled=true WHERE workspace_id=?", ref.WorkspaceID)
	mustExec(t, repo.db, "UPDATE workspace_members SET role='editor' WHERE workspace_id=? AND user_id=?", ref.WorkspaceID, owner)
	if out := request(key.Key, path, body); out.Code != 403 {
		t.Fatalf("lost owner %d %s", out.Code, out.Body.String())
	}
	mustExec(t, repo.db, "UPDATE workspace_members SET role='owner' WHERE workspace_id=? AND user_id=?", ref.WorkspaceID, owner)
	mustExec(t, repo.db, `UPDATE agent_keys SET scopes='["version:manage"]'::jsonb WHERE id=?`, key.ID)
	if out := request(key.Key, path, body); out.Code != 403 {
		t.Fatalf("lost scope %d %s", out.Code, out.Body.String())
	}
	mustExec(t, repo.db, `UPDATE agent_keys SET scopes='["version:restore"]'::jsonb,revoked_at=clock_timestamp() WHERE id=?`, key.ID)
	if out := request(key.Key, path, body); out.Code != 401 {
		t.Fatalf("revoked %d %s", out.Code, out.Body.String())
	}
	if remote.calls != calls {
		t.Fatal("lost current authority reached writer")
	}
	var audits []domain.AgentOperationAudit
	if err := repo.db.Where("tool=? AND scope=?", "restore_scene_version", "version:restore").Find(&audits).Error; err != nil {
		t.Fatal(err)
	}
	success, denied, conflict := 0, 0, 0
	for _, a := range audits {
		if a.Outcome == "success" {
			success++
			if a.PrincipalID != remote.principal || a.KeyID != key.ID || a.SceneID == nil || *a.SceneID != ref.SceneID {
				t.Fatalf("misattributed audit %+v", a)
			}
		}
		if a.Outcome == "denied" {
			denied++
		}
		if a.FailureClass == "CONFLICT" {
			conflict++
		}
	}
	if success != 1 || denied < 7 || conflict != 1 {
		t.Fatalf("audits success=%d denied=%d conflict=%d", success, denied, conflict)
	}
	down, err := os.ReadFile("../../../migrations/000068_agent_version_restore.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if repo.db.Exec(string(down)).Error == nil {
		t.Fatal("rollback allowed restore audit loss")
	}
}

func TestAgentVersionRestoreMigrationRoundTrip(t *testing.T) {
	repo, _, _, _, _ := agentFixture(t)
	for _, suffix := range []string{"up", "down", "up"} {
		data, err := os.ReadFile("../../../migrations/000068_agent_version_restore." + suffix + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		mustExec(t, repo.db, string(data))
	}
}

func TestAgentVersionRestoreCapabilityRechecksCurrentAuthority(t *testing.T) {
	repo, agents, access, owner, ref := agentFixture(t)
	mustExec(t, repo.db, "UPDATE workspace_feature_policies SET versions_enabled=true WHERE workspace_id=?", ref.WorkspaceID)
	key, err := agents.CreateAgentKey(context.Background(), owner, []string{"version:restore"}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	caps, err := usecase.NewCapabilityService(access, nil, nil, []byte(strings.Repeat("v", 32)))
	if err != nil {
		t.Fatal(err)
	}
	p := domain.Principal{Kind: domain.PrincipalAgent, ID: "agent:" + key.ID.String(), GrantID: key.ID.String(), CredentialExpiresAt: time.Now().Add(time.Minute)}
	mutation := domain.SceneMutation{WorkspaceID: ref.WorkspaceID.String(), SceneID: ref.SceneID.String(), Action: "version:restore", RequestID: uuid.NewString(), PayloadHash: strings.Repeat("a", 64), ExpectedSequence: "7"}
	if grant, err := caps.AuthorizeCommand(context.Background(), p, mutation); err != nil || grant.Token == "" {
		t.Fatalf("restore authority %v", err)
	}
	for _, action := range []string{domain.ActionVersionCreate, domain.ActionSceneCommand, domain.ActionSceneRead, domain.ActionSceneExport, domain.ActionLibraryInsert} {
		m := mutation
		m.Action = action
		if action == domain.ActionSceneRead || action == domain.ActionSceneExport {
			digest := sha256.Sum256(nil)
			m.PayloadHash = hex.EncodeToString(digest[:])
		}
		if grant, err := caps.AuthorizeCommand(context.Background(), p, m); err == nil || grant.Token != "" {
			t.Fatalf("restore implied %s", action)
		}
	}
	for _, sequence := range []string{"", "01", "-1", "9223372036854775808"} {
		m := mutation
		m.ExpectedSequence = sequence
		if grant, err := caps.AuthorizeCommand(context.Background(), p, m); err == nil || grant.Token != "" {
			t.Fatalf("invalid sequence %q signed", sequence)
		}
	}
	for _, tc := range []struct{ name, sql, reset string }{
		{"disabled policy", `UPDATE workspace_feature_policies SET versions_enabled=false WHERE workspace_id=?`, `UPDATE workspace_feature_policies SET versions_enabled=true WHERE workspace_id=?`},
		{"owner demoted", `UPDATE workspace_members SET role='editor' WHERE workspace_id=?`, `UPDATE workspace_members SET role='owner' WHERE workspace_id=?`},
		{"scope removed", `UPDATE agent_keys SET scopes='["version:manage","scene:write"]'::jsonb WHERE workspace_id=?`, `UPDATE agent_keys SET scopes='["version:restore"]'::jsonb WHERE workspace_id=?`},
		{"target removed", `UPDATE agent_keys SET scene_ids='["11111111-1111-4111-8111-111111111111"]'::jsonb WHERE workspace_id=?`, `UPDATE agent_keys SET scene_ids='[]'::jsonb WHERE workspace_id=?`},
		{"revoked key", `UPDATE agent_keys SET revoked_at=clock_timestamp() WHERE workspace_id=?`, `UPDATE agent_keys SET revoked_at=NULL WHERE workspace_id=?`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			mustExec(t, repo.db, tc.sql, ref.WorkspaceID)
			grant, err := caps.AuthorizeCommand(context.Background(), p, mutation)
			mustExec(t, repo.db, tc.reset, ref.WorkspaceID)
			if err == nil || grant.Token != "" {
				t.Fatal("stale authority signed restore")
			}
		})
	}
	mustExec(t, repo.db, "DELETE FROM workspace_feature_policies WHERE workspace_id=?", ref.WorkspaceID)
	if grant, err := caps.AuthorizeCommand(context.Background(), p, mutation); err == nil || grant.Token != "" {
		t.Fatal("missing policy signed restore")
	}
}
