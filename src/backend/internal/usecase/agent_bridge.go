package usecase

import (
	"bytes"
	"crypto/sha256"
	"devtool/internal/domain"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"github.com/go-playground/validator/v10"
	"github.com/google/uuid"
	"io"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"
)

const agentCommandBytes = 1024 * 1024
const agentProjectionBytes = 256 * 1024
const agentExportBytes = 26 * 1024 * 1024

// AgentBridge signs local capability decisions, then releases their transactions
// before invoking the single durable Node writer.
type AgentBridge struct {
	agents *AgentService
	rooms  *RoomService
	caps   domain.CapabilityService
	remote domain.AgentCollabRepository
}

func NewAgentBridge(a *AgentService, r *RoomService, c domain.CapabilityService, remote domain.AgentCollabRepository) *AgentBridge {
	return &AgentBridge{a, r, c, remote}
}
func (b *AgentBridge) grant(ctx domain.Context, p domain.Principal, ref domain.SceneRef, action, id, hash, sequence string) (domain.SignedGrant, error) {
	room, e := b.rooms.MintRoomToken(ctx, p, ref)
	if e != nil {
		return domain.SignedGrant{}, e
	}
	identity, e := b.rooms.VerifyRoomToken(room.Token)
	if e != nil {
		return domain.SignedGrant{}, e
	}
	return b.caps.AuthorizeCommand(ctx, identity.Principal, domain.SceneMutation{WorkspaceID: ref.WorkspaceID.String(), SceneID: ref.SceneID.String(), Action: action, RequestID: id, PayloadHash: hash, ExpectedSequence: sequence})
}

type AgentCommandInput struct {
	MutationBase64 string `json:"mutationBase64" validate:"required"`
	Tool           string `json:"tool" validate:"required,oneof=generate_diagram add_elements patch_elements delete_elements create_chart create_table reorder_presentation set_canvas_settings reorder_elements move_element"`
}

func (b *AgentBridge) Commands(ctx domain.Context, p domain.Principal, ref domain.SceneRef, in AgentCommandInput) (json.RawMessage, error) {
	result, e := b.agents.RunAuditedRemoteOperation(ctx, p, in.Tool, ref, func(ctx domain.Context) (any, error) {
		if validator.New().Struct(in) != nil || len(in.MutationBase64) > base64.StdEncoding.EncodedLen(agentCommandBytes) {
			return nil, domain.ErrAgentInput
		}
		raw, e := base64.StdEncoding.Strict().DecodeString(in.MutationBase64)
		if e != nil || base64.StdEncoding.EncodeToString(raw) != in.MutationBase64 || len(raw) > agentCommandBytes || !utf8.Valid(raw) {
			return nil, domain.ErrAgentInput
		}
		var command struct {
			WorkspaceID      string `json:"workspaceId"`
			SceneID          string `json:"sceneId"`
			RequestID        string `json:"requestId"`
			ExpectedSequence string `json:"expectedSequence"`
			Commands         []struct {
				Op              string          `json:"op"`
				Elements        json.RawMessage `json:"elements,omitempty"`
				Files           json.RawMessage `json:"files,omitempty"`
				Patches         json.RawMessage `json:"patches,omitempty"`
				IDs             json.RawMessage `json:"ids,omitempty"`
				ObjectID        string          `json:"objectId,omitempty"`
				Kind            string          `json:"kind,omitempty"`
				Source          json.RawMessage `json:"source,omitempty"`
				FrameID         *string         `json:"frameId,omitempty"`
				ReplaceModified *bool           `json:"replaceModified,omitempty"`
				ElementID       string          `json:"elementId,omitempty"`
				Position        string          `json:"position,omitempty"`
				AnchorID        string          `json:"anchorId,omitempty"`
				ElementIDs      json.RawMessage `json:"elementIds,omitempty"`
				FrameIDs        json.RawMessage `json:"frameIds,omitempty"`
				Settings        json.RawMessage `json:"settings,omitempty"`
			} `json:"commands"`
		}
		decoder := json.NewDecoder(bytes.NewReader(raw))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&command) != nil || decoder.Decode(new(any)) != io.EOF || command.WorkspaceID != ref.WorkspaceID.String() || command.SceneID != ref.SceneID.String() || len(command.Commands) != 1 || command.ExpectedSequence == "" {
			return nil, domain.ErrAgentInput
		}
		op := map[string]string{"generate_diagram": "add", "add_elements": "add", "patch_elements": "patch", "delete_elements": "delete", "create_chart": "generated", "create_table": "generated", "reorder_presentation": "presentation-order", "set_canvas_settings": "canvas-settings", "reorder_elements": "element-order", "move_element": "element-move"}[in.Tool]
		if command.Commands[0].Op != op {
			return nil, domain.ErrAgentInput
		}
		if len(command.Commands[0].Files) != 0 {
			var files map[string]json.RawMessage
			if in.Tool != "add_elements" || json.Unmarshal(command.Commands[0].Files, &files) != nil || len(files) == 0 || len(files) > 10 {
				return nil, domain.ErrAgentInput
			}
		}
		if (in.Tool == "create_chart" || in.Tool == "create_table") && (command.Commands[0].Kind != strings.TrimPrefix(in.Tool, "create_") || command.Commands[0].ObjectID == "" || len(command.Commands[0].Source) == 0 || len(command.Commands[0].Elements) == 0 || command.Commands[0].ReplaceModified == nil) {
			return nil, domain.ErrAgentInput
		}
		if in.Tool == "reorder_presentation" {
			var ids []string
			if len(command.Commands[0].FrameIDs) == 0 || command.Commands[0].FrameIDs[0] != '[' || json.Unmarshal(command.Commands[0].FrameIDs, &ids) != nil || len(ids) > 1000 {
				return nil, domain.ErrAgentInput
			}
		}
		if in.Tool == "set_canvas_settings" {
			var settings map[string]json.RawMessage
			if len(command.Commands[0].Settings) == 0 || json.Unmarshal(command.Commands[0].Settings, &settings) != nil || len(settings) == 0 || len(settings) > 5 {
				return nil, domain.ErrAgentInput
			}
		}
		digest := sha256.Sum256(raw)
		grant, e := b.grant(ctx, p, ref, domain.ActionSceneCommand, command.RequestID, hex.EncodeToString(digest[:]), command.ExpectedSequence)
		if e != nil {
			return nil, e
		}
		return b.remote.Call(ctx, "commands", ref, map[string]any{"grant": grant.Token, "mutationBase64": in.MutationBase64}, agentProjectionBytes)
	})
	if e != nil {
		return nil, e
	}
	return result.(json.RawMessage), nil
}
func (b *AgentBridge) Projection(ctx domain.Context, p domain.Principal, ref domain.SceneRef, exporting bool) (json.RawMessage, error) {
	tool, action, operation, limit := "get_scene", domain.ActionSceneRead, "projection", int64(agentProjectionBytes)
	if exporting {
		tool, action, operation, limit = "export_scene", domain.ActionSceneExport, "export-projection", agentExportBytes
	}
	return b.read(ctx, p, ref, tool, action, operation, map[string]any{}, limit)
}
func (b *AgentBridge) LayoutProjection(ctx domain.Context, p domain.Principal, ref domain.SceneRef) (json.RawMessage, error) {
	return b.read(ctx, p, ref, "check_layout", domain.ActionSceneExport, "export-projection", map[string]any{}, agentExportBytes)
}

type AgentSearchContentInput struct {
	Query   string   `json:"query,omitempty"`
	Types   []string `json:"types,omitempty"`
	FrameID string   `json:"frameId,omitempty"`
	Cursor  string   `json:"cursor,omitempty"`
	Limit   int      `json:"limit,omitempty"`
}

var agentNativeID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,256}$`)
var agentSearchCursor = regexp.MustCompile(`^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$`)

func validAgentSearchContent(in AgentSearchContentInput) bool {
	query := strings.TrimSpace(in.Query)
	if utf8.RuneCountInString(query) > 200 || (in.Query != "" && query == "") || (query == "" && len(in.Types) == 0 && in.FrameID == "") || in.Limit < 1 || in.Limit > 50 || len(in.Types) > 10 {
		return false
	}
	if in.FrameID != "" && !agentNativeID.MatchString(in.FrameID) || in.Cursor != "" && (len(in.Cursor) > 2048 || !agentSearchCursor.MatchString(in.Cursor)) {
		return false
	}
	allowed := []string{"rectangle", "diamond", "ellipse", "text", "line", "arrow", "freedraw", "image", "frame", "magicframe"}
	seen := map[string]bool{}
	for _, kind := range in.Types {
		if !slices.Contains(allowed, kind) || seen[kind] {
			return false
		}
		seen[kind] = true
	}
	return true
}

func (b *AgentBridge) SearchContent(ctx domain.Context, p domain.Principal, ref domain.SceneRef, in AgentSearchContentInput) (json.RawMessage, error) {
	result, err := b.agents.RunAuditedRemoteOperation(ctx, p, "search_scene_content", ref, func(ctx domain.Context) (any, error) {
		if ref.WorkspaceID == uuid.Nil || ref.SceneID == uuid.Nil || !validAgentSearchContent(in) {
			return nil, domain.ErrAgentInput
		}
		digest := sha256.Sum256(nil)
		grant, err := b.grant(ctx, p, ref, domain.ActionSceneRead, uuid.NewString(), hex.EncodeToString(digest[:]), "")
		if err != nil {
			return nil, err
		}
		envelope := map[string]any{"grant": grant.Token, "workspaceId": ref.WorkspaceID.String(), "sceneId": ref.SceneID.String(), "limit": in.Limit}
		if in.Query != "" {
			envelope["query"] = strings.TrimSpace(in.Query)
		}
		if len(in.Types) > 0 {
			envelope["types"] = in.Types
		}
		if in.FrameID != "" {
			envelope["frameId"] = in.FrameID
		}
		if in.Cursor != "" {
			envelope["cursor"] = in.Cursor
		}
		return b.remote.Call(ctx, "search-content", ref, envelope, agentProjectionBytes)
	})
	if err != nil {
		return nil, err
	}
	return result.(json.RawMessage), nil
}
func (b *AgentBridge) Activity(ctx domain.Context, p domain.Principal, ref domain.SceneRef, cursor string, limit int) (json.RawMessage, error) {
	if cursor == "" {
		cursor = "0"
	}
	n, e := strconv.ParseInt(cursor, 10, 64)
	if e != nil || n < 0 || strconv.FormatInt(n, 10) != cursor || limit < 1 || limit > 50 {
		return nil, domain.ErrAgentInput
	}
	return b.read(ctx, p, ref, "get_scene_activity", domain.ActionSceneRead, "activity", map[string]any{"cursor": cursor, "limit": limit}, agentProjectionBytes)
}
func (b *AgentBridge) read(ctx domain.Context, p domain.Principal, ref domain.SceneRef, tool, action, operation string, envelope map[string]any, limit int64) (json.RawMessage, error) {
	result, e := b.agents.RunAuditedRemoteOperation(ctx, p, tool, ref, func(ctx domain.Context) (any, error) {
		digest := sha256.Sum256(nil)
		grant, e := b.grant(ctx, p, ref, action, uuid.NewString(), hex.EncodeToString(digest[:]), "")
		if e != nil {
			return nil, e
		}
		envelope["grant"], envelope["workspaceId"], envelope["sceneId"] = grant.Token, ref.WorkspaceID.String(), ref.SceneID.String()
		return b.remote.Call(ctx, operation, ref, envelope, limit)
	})
	if e != nil {
		return nil, e
	}
	return result.(json.RawMessage), nil
}
