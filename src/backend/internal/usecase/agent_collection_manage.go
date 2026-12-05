package usecase

import (
	"devtool/internal/domain"
	"encoding/json"
	"strings"

	"github.com/google/uuid"
)

func agentCollectionMetadata(value domain.Collection) domain.AgentCollection {
	return domain.AgentCollection{ID: value.ID, WorkspaceID: value.WorkspaceID, Name: value.Name,
		Revision: value.Revision, SceneCount: value.SceneCount, CreatedAt: value.CreatedAt, UpdatedAt: value.UpdatedAt}
}

func (s *AgentService) collectionManageAuthority(ctx domain.Context, p domain.Principal, workspaceID uuid.UUID) (domain.AgentKey, error) {
	if workspaceID == uuid.Nil || s.collections == nil || s.collectionEvents == nil {
		return domain.AgentKey{}, domain.ErrInaccessible
	}
	key, err := s.key(ctx, p, workspaceID, domain.ScopeCollectionManage)
	if err != nil {
		return domain.AgentKey{}, err
	}
	if len(key.SceneIDs) != 0 {
		return domain.AgentKey{}, domain.ErrAccessDenied
	}
	if err := s.access.RequireOwner(ctx, key.OwnerID, workspaceID); err != nil {
		return domain.AgentKey{}, err
	}
	policyRepo, ok := s.repo.(domain.AgentWorkspacePolicyRepository)
	if !ok {
		return domain.AgentKey{}, domain.ErrInaccessible
	}
	policy, err := policyRepo.WorkspacePolicy(ctx, workspaceID)
	if err != nil {
		return domain.AgentKey{}, err
	}
	if !policy.CollectionsEnabled {
		return domain.AgentKey{}, domain.ErrFeatureDisabled
	}
	return key, nil
}

func (s *AgentService) sharedCollection(ctx domain.Context, workspaceID, collectionID, ownerID uuid.UUID) (domain.Collection, error) {
	if collectionID == uuid.Nil {
		return domain.Collection{}, domain.ErrAgentInput
	}
	value, err := s.collections.Get(ctx, workspaceID, collectionID, ownerID, false)
	if err != nil {
		return domain.Collection{}, err
	}
	if value.Visibility != domain.CollectionWorkspace {
		return domain.Collection{}, domain.ErrInaccessible
	}
	return value, nil
}

func (s *AgentService) collectionSceneAuthority(ctx domain.Context, p domain.Principal, ref domain.SceneRef) error {
	if ref.SceneID == uuid.Nil {
		return domain.ErrAgentInput
	}
	if err := s.RequireScope(ctx, p, ref, domain.ScopeSceneRead); err != nil {
		return err
	}
	repo, ok := s.repo.(domain.AgentCollectionSceneRepository)
	if !ok {
		return domain.ErrInaccessible
	}
	return repo.AvailableCollectionScene(ctx, ref)
}

func (s *AgentService) collectionMutation(ctx domain.Context, p domain.Principal, workspaceID, requestID uuid.UUID, operation domain.CollectionOperation, payload any, targetID *uuid.UUID, fn func(domain.Context, domain.AgentKey) (any, error)) (json.RawMessage, error) {
	if requestID == uuid.Nil {
		return nil, domain.ErrAgentInput
	}
	key, err := s.collectionManageAuthority(ctx, p, workspaceID)
	if err != nil {
		return nil, err
	}
	encoded, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	stored, err := s.collections.WithMutation(ctx, p, workspaceID, requestID, operation, encoded, func(txCtx domain.Context) (domain.StoredFeatureResponse, error) {
		if targetID != nil {
			if _, err := s.sharedCollection(txCtx, workspaceID, *targetID, key.OwnerID); err != nil {
				return domain.StoredFeatureResponse{}, err
			}
		}
		value, err := fn(txCtx, key)
		if err != nil {
			return domain.StoredFeatureResponse{}, err
		}
		body, err := json.Marshal(value)
		if err != nil {
			return domain.StoredFeatureResponse{}, err
		}
		kind := map[domain.CollectionOperation]string{
			domain.CollectionCreate: "collection.created", domain.CollectionUpdate: "collection.updated", domain.CollectionDelete: "collection.deleted",
			domain.CollectionAddScene: "collection.scene_added", domain.CollectionRemoveScene: "collection.scene_removed", domain.CollectionReorder: "collection.reordered",
		}[operation]
		id := uuid.Nil
		if targetID != nil {
			id = *targetID
		} else if metadata, ok := value.(domain.AgentCollection); ok {
			id = metadata.ID
		}
		_, err = s.collectionEvents.AppendEvent(txCtx, domain.EventInput{
			WorkspaceID: workspaceID, ActorKind: domain.EventActorAgent, ActorID: p.ID, Kind: kind,
			SubjectID: id.String(), SafeMetadata: map[string]any{"collectionId": id.String(), "requestId": requestID.String()},
			Source: "agent_collection", SourceKey: key.ID.String() + ":" + requestID.String(),
		})
		if err != nil {
			return domain.StoredFeatureResponse{}, err
		}
		return domain.StoredFeatureResponse{Status: 200, Body: body}, nil
	})
	if err != nil {
		return nil, err
	}
	if operation != domain.CollectionDelete {
		var metadata domain.AgentCollection
		if err := json.Unmarshal(stored.Body, &metadata); err != nil || metadata.ID == uuid.Nil {
			return nil, domain.ErrAgentAuditUnavailable
		}
		if _, err := s.sharedCollection(ctx, workspaceID, metadata.ID, key.OwnerID); err != nil {
			return nil, err
		}
	}
	return stored.Body, nil
}

func decodeAgentCollectionMutation(raw json.RawMessage, err error) (domain.AgentCollection, error) {
	if err != nil {
		return domain.AgentCollection{}, err
	}
	var out domain.AgentCollection
	if json.Unmarshal(raw, &out) != nil || out.ID == uuid.Nil {
		return domain.AgentCollection{}, domain.ErrAgentAuditUnavailable
	}
	return out, nil
}

func (s *AgentService) CreateCollection(ctx domain.Context, p domain.Principal, workspaceID, requestID uuid.UUID, name string) (domain.AgentCollection, error) {
	name = strings.TrimSpace(name)
	return auditedAgentResult(s, ctx, p, "create_collection", domain.SceneRef{WorkspaceID: workspaceID}, func(ctx domain.Context) (domain.AgentCollection, error) {
		if !validCollectionName(name) {
			return domain.AgentCollection{}, domain.ErrAgentInput
		}
		raw, err := s.collectionMutation(ctx, p, workspaceID, requestID, domain.CollectionCreate, struct{ Name string }{name}, nil, func(ctx domain.Context, key domain.AgentKey) (any, error) {
			value, err := s.collections.Create(ctx, domain.Collection{ID: uuid.New(), WorkspaceID: workspaceID, CreatorID: key.OwnerID, Name: name, Visibility: domain.CollectionWorkspace, Revision: 1})
			return agentCollectionMetadata(value), err
		})
		return decodeAgentCollectionMutation(raw, err)
	})
}

func (s *AgentService) UpdateCollection(ctx domain.Context, p domain.Principal, workspaceID, collectionID, requestID uuid.UUID, expected int64, name string) (domain.AgentCollection, error) {
	name = strings.TrimSpace(name)
	return auditedAgentResult(s, ctx, p, "update_collection", domain.SceneRef{WorkspaceID: workspaceID}, func(ctx domain.Context) (domain.AgentCollection, error) {
		if expected < 1 || !validCollectionName(name) {
			return domain.AgentCollection{}, domain.ErrAgentInput
		}
		raw, err := s.collectionMutation(ctx, p, workspaceID, requestID, domain.CollectionUpdate, struct {
			ID       uuid.UUID
			Expected int64
			Name     string
		}{collectionID, expected, name}, &collectionID, func(ctx domain.Context, key domain.AgentKey) (any, error) {
			value, err := s.collections.Update(ctx, workspaceID, collectionID, key.OwnerID, expected, name, domain.CollectionWorkspace)
			return agentCollectionMetadata(value), err
		})
		return decodeAgentCollectionMutation(raw, err)
	})
}

func (s *AgentService) DeleteCollection(ctx domain.Context, p domain.Principal, workspaceID, collectionID, requestID uuid.UUID, expected int64) (map[string]bool, error) {
	return auditedAgentResult(s, ctx, p, "delete_collection", domain.SceneRef{WorkspaceID: workspaceID}, func(ctx domain.Context) (map[string]bool, error) {
		if expected < 1 {
			return nil, domain.ErrAgentInput
		}
		raw, err := s.collectionMutation(ctx, p, workspaceID, requestID, domain.CollectionDelete, struct {
			ID       uuid.UUID
			Expected int64
		}{collectionID, expected}, &collectionID, func(ctx domain.Context, key domain.AgentKey) (any, error) {
			if err := s.collections.Delete(ctx, workspaceID, collectionID, key.OwnerID, expected, false); err != nil {
				return nil, err
			}
			return map[string]bool{"deleted": true}, nil
		})
		if err != nil {
			return nil, err
		}
		var out map[string]bool
		if json.Unmarshal(raw, &out) != nil || !out["deleted"] {
			return nil, domain.ErrAgentAuditUnavailable
		}
		return out, nil
	})
}

func (s *AgentService) AddSceneToCollection(ctx domain.Context, p domain.Principal, workspaceID, collectionID, sceneID, requestID uuid.UUID, expected int64) (domain.AgentCollection, error) {
	return s.collectionSceneMutation(ctx, p, workspaceID, collectionID, sceneID, requestID, expected, domain.CollectionAddScene)
}
func (s *AgentService) RemoveSceneFromCollection(ctx domain.Context, p domain.Principal, workspaceID, collectionID, sceneID, requestID uuid.UUID, expected int64) (domain.AgentCollection, error) {
	return s.collectionSceneMutation(ctx, p, workspaceID, collectionID, sceneID, requestID, expected, domain.CollectionRemoveScene)
}
func (s *AgentService) collectionSceneMutation(ctx domain.Context, p domain.Principal, workspaceID, collectionID, sceneID, requestID uuid.UUID, expected int64, operation domain.CollectionOperation) (domain.AgentCollection, error) {
	tool := "add_scene_to_collection"
	if operation == domain.CollectionRemoveScene {
		tool = "remove_scene_from_collection"
	}
	return auditedAgentResult(s, ctx, p, tool, domain.SceneRef{WorkspaceID: workspaceID, SceneID: sceneID}, func(ctx domain.Context) (domain.AgentCollection, error) {
		if expected < 1 || sceneID == uuid.Nil {
			return domain.AgentCollection{}, domain.ErrAgentInput
		}
		if err := s.collectionSceneAuthority(ctx, p, domain.SceneRef{WorkspaceID: workspaceID, SceneID: sceneID}); err != nil {
			return domain.AgentCollection{}, err
		}
		raw, err := s.collectionMutation(ctx, p, workspaceID, requestID, operation, struct {
			ID       uuid.UUID
			SceneID  uuid.UUID
			Expected int64
		}{collectionID, sceneID, expected}, &collectionID, func(ctx domain.Context, key domain.AgentKey) (any, error) {
			var value domain.Collection
			var err error
			if operation == domain.CollectionAddScene {
				value, err = s.collections.AddScene(ctx, workspaceID, collectionID, key.OwnerID, sceneID, expected)
			} else {
				value, err = s.collections.RemoveScene(ctx, workspaceID, collectionID, key.OwnerID, sceneID, expected)
			}
			return agentCollectionMetadata(value), err
		})
		return decodeAgentCollectionMutation(raw, err)
	})
}

func (s *AgentService) ReorderCollectionScenes(ctx domain.Context, p domain.Principal, workspaceID, collectionID, requestID uuid.UUID, expected int64, sceneIDs []uuid.UUID) (domain.AgentCollection, error) {
	return auditedAgentResult(s, ctx, p, "reorder_collection_scenes", domain.SceneRef{WorkspaceID: workspaceID}, func(ctx domain.Context) (domain.AgentCollection, error) {
		if expected < 1 || len(sceneIDs) > 500 {
			return domain.AgentCollection{}, domain.ErrAgentInput
		}
		seen := map[uuid.UUID]bool{}
		for _, id := range sceneIDs {
			if id == uuid.Nil || seen[id] {
				return domain.AgentCollection{}, domain.ErrAgentInput
			}
			seen[id] = true
		}
		for _, id := range sceneIDs {
			if err := s.collectionSceneAuthority(ctx, p, domain.SceneRef{WorkspaceID: workspaceID, SceneID: id}); err != nil {
				return domain.AgentCollection{}, err
			}
		}
		raw, err := s.collectionMutation(ctx, p, workspaceID, requestID, domain.CollectionReorder, struct {
			ID       uuid.UUID
			Expected int64
			SceneIDs []uuid.UUID
		}{collectionID, expected, sceneIDs}, &collectionID, func(ctx domain.Context, key domain.AgentKey) (any, error) {
			value, err := s.collections.Reorder(ctx, workspaceID, collectionID, key.OwnerID, expected, sceneIDs)
			return agentCollectionMetadata(value), err
		})
		return decodeAgentCollectionMutation(raw, err)
	})
}
