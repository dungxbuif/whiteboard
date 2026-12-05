package postgres

import (
	"devtool/internal/domain"
	"encoding/json"
	"time"

	"github.com/google/uuid"
)

func (r *AgentRepository) FindDuplicateReceipt(ctx domain.Context, workspaceID, keyID, requestID uuid.UUID) (domain.AgentDuplicateReceipt, bool, error) {
	var row struct {
		WorkspaceID      uuid.UUID
		KeyID            uuid.UUID
		RequestID        uuid.UUID
		SourceSceneID    uuid.UUID
		TargetSceneID    uuid.UUID
		FolderID         *uuid.UUID
		Title            string
		PayloadHash      string
		SourceWriterMode string
		SourceContent    json.RawMessage
		State            string
		LeaseUntil       *time.Time
		Response         json.RawMessage
	}
	result := r.dbFor(ctx).Raw(`SELECT workspace_id,key_id,request_id,source_scene_id,target_scene_id,folder_id,title,payload_hash,
		source_writer_mode,source_content,state,lease_until,response FROM agent_scene_duplicate_requests
		WHERE workspace_id=? AND key_id=? AND request_id=?`, workspaceID, keyID, requestID).Scan(&row)
	if result.Error != nil || result.RowsAffected == 0 {
		return domain.AgentDuplicateReceipt{}, false, result.Error
	}
	out := domain.AgentDuplicateReceipt{
		WorkspaceID: row.WorkspaceID, KeyID: row.KeyID, RequestID: row.RequestID,
		SourceSceneID: row.SourceSceneID, TargetSceneID: row.TargetSceneID,
		FolderID: row.FolderID, Title: row.Title, PayloadHash: row.PayloadHash,
		SourceWriterMode: row.SourceWriterMode, SourceContent: row.SourceContent,
		State: row.State, LeaseUntil: row.LeaseUntil,
	}
	if len(row.Response) > 0 {
		var response domain.AgentDuplicateResult
		if err := json.Unmarshal(row.Response, &response); err != nil {
			return domain.AgentDuplicateReceipt{}, false, err
		}
		out.Response = &response
	}
	return out, true, nil
}

func (r *AgentRepository) ReserveDuplicateReceipt(ctx domain.Context, receipt domain.AgentDuplicateReceipt) (bool, error) {
	result := r.dbFor(ctx).Exec(`INSERT INTO agent_scene_duplicate_requests
		(workspace_id,key_id,request_id,source_scene_id,target_scene_id,folder_id,title,payload_hash,source_writer_mode,source_content,state,lease_until)
		VALUES (?,?,?,?,?,?,?,?,?,?::jsonb,'pending',clock_timestamp()+interval '2 minutes')
		ON CONFLICT(workspace_id,key_id,request_id) DO NOTHING`,
		receipt.WorkspaceID, receipt.KeyID, receipt.RequestID, receipt.SourceSceneID, receipt.TargetSceneID,
		receipt.FolderID, receipt.Title, receipt.PayloadHash, receipt.SourceWriterMode, string(receipt.SourceContent))
	return result.RowsAffected == 1, result.Error
}

func (r *AgentRepository) ClaimDuplicateReceipt(ctx domain.Context, workspaceID, keyID, requestID uuid.UUID) (bool, error) {
	result := r.dbFor(ctx).Exec(`UPDATE agent_scene_duplicate_requests SET state='pending',
		lease_until=clock_timestamp()+interval '2 minutes',updated_at=clock_timestamp()
		WHERE workspace_id=? AND key_id=? AND request_id=?
		AND (state='retryable' OR (state='pending' AND lease_until<clock_timestamp()))`, workspaceID, keyID, requestID)
	return result.RowsAffected == 1, result.Error
}

func (r *AgentRepository) MarkDuplicateRetryable(ctx domain.Context, workspaceID, keyID, requestID uuid.UUID) error {
	result := r.dbFor(ctx).Exec(`UPDATE agent_scene_duplicate_requests SET state='retryable',lease_until=NULL,
		updated_at=clock_timestamp() WHERE workspace_id=? AND key_id=? AND request_id=? AND state='pending'`, workspaceID, keyID, requestID)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return domain.ErrInaccessible
	}
	return nil
}

func (r *AgentRepository) MarkDuplicateRepair(ctx domain.Context, workspaceID, keyID, requestID uuid.UUID) error {
	result := r.dbFor(ctx).Exec(`UPDATE agent_scene_duplicate_requests SET state='repair',lease_until=NULL,
		updated_at=clock_timestamp() WHERE workspace_id=? AND key_id=? AND request_id=? AND state IN ('pending','retryable')`, workspaceID, keyID, requestID)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return domain.ErrInaccessible
	}
	return nil
}

func (r *AgentRepository) MarkDuplicatePublished(ctx domain.Context, workspaceID, keyID, requestID uuid.UUID, response domain.AgentDuplicateResult) error {
	encoded, err := json.Marshal(response)
	if err != nil {
		return err
	}
	result := r.dbFor(ctx).Exec(`UPDATE agent_scene_duplicate_requests SET state='published',lease_until=NULL,
		source_content=NULL,response=?::jsonb,updated_at=clock_timestamp()
		WHERE workspace_id=? AND key_id=? AND request_id=? AND target_scene_id=? AND state='pending'`,
		string(encoded), workspaceID, keyID, requestID, response.ID)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return domain.ErrInaccessible
	}
	return nil
}
