package usecase

import (
	"context"
	"devtool/internal/domain"
	"encoding/json"
	"testing"

	"github.com/google/uuid"
)

func TestVersionMetadataActorAndBoundedReceipt(t *testing.T) {
	for _, kind := range []domain.PrincipalKind{domain.PrincipalUser, domain.PrincipalAgent} {
		t.Run(string(kind), func(t *testing.T) {
			id := uuid.New()
			principal := domain.UserPrincipal(id)
			expectedActor := domain.EventActorUser
			if kind == domain.PrincipalAgent {
				principal = domain.Principal{Kind: kind, ID: "agent:" + id.String(), GrantID: id.String()}
				expectedActor = domain.EventActorAgent
			}
			repo := &versionRepoStub{version: domain.SceneVersion{ID: uuid.New(), MetadataRevision: 2, Content: json.RawMessage(`{"elements":[]}`)}}
			events := &eventRepositoryStub{}
			service := NewVersionService(repo, &versionFeatureStub{}, nil, nil)
			service.SetEventService(NewEventService(events, eventAccessStub{}))
			label := "checkpoint α"
			result, err := service.SetMetadata(context.Background(), principal, domain.SceneRef{WorkspaceID: uuid.New(), SceneID: uuid.New()}, repo.version.ID, domain.VersionMetadataInput{RequestID: uuid.New(), ExpectedRevision: 1, Label: &label})
			if err != nil {
				t.Fatal(err)
			}
			if len(events.events) != 1 || events.events[0].ActorKind != expectedActor || events.events[0].ActorID != principal.ID {
				t.Fatalf("event: %+v", events.events)
			}
			if kind == domain.PrincipalAgent && len(result.Content) != 0 {
				t.Fatal("agent receipt contains checkpoint content")
			}
			if kind == domain.PrincipalUser && len(result.Content) == 0 {
				t.Fatal("human metadata response lost content")
			}
		})
	}
}

func TestVersionMetadataEventRejectsUnsafeTypes(t *testing.T) {
	for _, metadata := range []map[string]any{{"metadataRevision": map[string]any{"secret": "value"}}, {"labelChanged": "private label"}, {"pinnedChanged": "private value"}} {
		if safeEventMetadata(metadata) {
			t.Fatalf("unsafe metadata: %#v", metadata)
		}
	}
}
