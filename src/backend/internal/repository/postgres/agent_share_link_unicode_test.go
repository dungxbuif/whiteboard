package postgres

import (
	"context"
	"devtool/internal/delivery/http/handler"
	"devtool/internal/domain"
	"devtool/internal/usecase"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestAgentShareLinkUnicodeByteBoundariesHTTP(t *testing.T) {
	repo, agents, access, owner, ref := agentFixture(t)
	key, err := agents.CreateAgentKey(context.Background(), owner, []string{"scene:share"}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	h := handler.NewAgentHandler(agents, nil, access).Routes()
	rooms, err := usecase.NewRoomService(NewShareLinkRepository(repo.db), access, []byte(strings.Repeat("r", 32)))
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name, password string
		status         int
	}{
		{"six bytes three code points", "ééé", http.StatusCreated},
		{"six bytes two code points", "界界", http.StatusCreated},
		{"combining unchanged", "e\u0301e\u0301", http.StatusCreated},
		{"72 Unicode bytes", strings.Repeat("界", 24), http.StatusCreated},
		{"72 astral bytes", strings.Repeat("😀", 18), http.StatusCreated},
		{"five Unicode bytes", "éabc", http.StatusBadRequest},
		{"73 Unicode bytes", strings.Repeat("界", 24) + "a", http.StatusBadRequest},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var before int64
			if err := repo.db.Table("share_links").Count(&before).Error; err != nil {
				t.Fatal(err)
			}
			body, err := json.Marshal(map[string]any{"requestId": uuid.New(), "access": "view", "allowComments": false, "password": tc.password})
			if err != nil {
				t.Fatal(err)
			}
			request := httptest.NewRequest(http.MethodPost, "/workspaces/"+ref.WorkspaceID.String()+"/scenes/"+ref.SceneID.String()+"/share-links", strings.NewReader(string(body)))
			request.Header.Set("Authorization", "Bearer "+key.Key)
			request.Header.Set("Content-Type", "application/json")
			response := httptest.NewRecorder()
			h.ServeHTTP(response, request)
			if response.Code != tc.status {
				t.Fatalf("status=%d, want %d", response.Code, tc.status)
			}
			var after int64
			if err := repo.db.Table("share_links").Count(&after).Error; err != nil {
				t.Fatal(err)
			}
			if tc.status != http.StatusCreated {
				if after != before {
					t.Fatal("invalid byte length persisted a link")
				}
				return
			}
			if after != before+1 {
				t.Fatal("expected exactly one created link")
			}
			var created domain.CreatedShareLink
			if err := json.Unmarshal(response.Body.Bytes(), &created); err != nil || created.Token == "" {
				t.Fatal("missing created share credential")
			}
			if _, err := rooms.ExchangePublicSession(context.Background(), created.Token, tc.password, "Guest"); err != nil {
				t.Fatalf("exact Unicode password exchange failed: %v", err)
			}
			if _, err := rooms.ExchangePublicSession(context.Background(), created.Token, "wrong-password", "Guest"); !errors.Is(err, domain.ErrSharePassword) {
				t.Fatalf("wrong password not challenged: %v", err)
			}
		})
	}
}
