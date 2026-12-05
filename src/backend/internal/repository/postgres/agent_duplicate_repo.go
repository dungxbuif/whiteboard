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
		LeaseToken       *uuid.UUID
		UpdatedAt        time.Time
		Response         json.RawMessage
	}
	result := r.dbFor(ctx).Raw(`SELECT workspace_id,key_id,request_id,source_scene_id,target_scene_id,folder_id,title,payload_hash,
		source_writer_mode,source_content,state,lease_until,lease_token,updated_at,response FROM agent_scene_duplicate_requests
		WHERE workspace_id=? AND key_id=? AND request_id=?`, workspaceID, keyID, requestID).Scan(&row)
	if result.Error != nil || result.RowsAffected == 0 {
		return domain.AgentDuplicateReceipt{}, false, result.Error
	}
	out := domain.AgentDuplicateReceipt{
		WorkspaceID: row.WorkspaceID, KeyID: row.KeyID, RequestID: row.RequestID,
		SourceSceneID: row.SourceSceneID, TargetSceneID: row.TargetSceneID,
		FolderID: row.FolderID, Title: row.Title, PayloadHash: row.PayloadHash,
		SourceWriterMode: row.SourceWriterMode, SourceContent: row.SourceContent,
		State: row.State, LeaseUntil: row.LeaseUntil, LeaseToken: row.LeaseToken, UpdatedAt: row.UpdatedAt,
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

func (r *AgentRepository) ListStaleDuplicateReceipts(ctx domain.Context, limit int) ([]domain.AgentDuplicateReceipt, error) {
	if limit < 1 || limit > 10 {
		return nil, domain.ErrAgentInput
	}
	var rows []struct {
		WorkspaceID   uuid.UUID
		KeyID         uuid.UUID
		RequestID     uuid.UUID
		TargetSceneID uuid.UUID
		State         string
		LeaseToken    *uuid.UUID
		UpdatedAt     time.Time
	}
	err := r.dbFor(ctx).Raw(`SELECT workspace_id,key_id,request_id,target_scene_id,state,lease_token,updated_at
		FROM agent_scene_duplicate_requests
		WHERE (state='pending' AND lease_until<clock_timestamp())
		   OR (state='repair' AND updated_at<clock_timestamp()-interval '2 minutes')
		ORDER BY updated_at ASC LIMIT ?`, limit).Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	receipts := make([]domain.AgentDuplicateReceipt, 0, len(rows))
	for _, row := range rows {
		receipts = append(receipts, domain.AgentDuplicateReceipt{
			WorkspaceID: row.WorkspaceID, KeyID: row.KeyID, RequestID: row.RequestID,
			TargetSceneID: row.TargetSceneID, State: row.State, LeaseToken: row.LeaseToken, UpdatedAt: row.UpdatedAt,
		})
	}
	return receipts, nil
}

func (r *AgentRepository) ReserveDuplicateReceipt(ctx domain.Context, receipt domain.AgentDuplicateReceipt) (bool, error) {
	result := r.dbFor(ctx).Exec(`INSERT INTO agent_scene_duplicate_requests
		(workspace_id,key_id,request_id,source_scene_id,target_scene_id,folder_id,title,payload_hash,source_writer_mode,source_content,state,lease_until,lease_token)
		VALUES (?,?,?,?,?,?,?,?,?,?::jsonb,'pending',clock_timestamp()+interval '2 minutes',?)
		ON CONFLICT(workspace_id,key_id,request_id) DO NOTHING`,
		receipt.WorkspaceID, receipt.KeyID, receipt.RequestID, receipt.SourceSceneID, receipt.TargetSceneID,
		receipt.FolderID, receipt.Title, receipt.PayloadHash, receipt.SourceWriterMode, string(receipt.SourceContent), receipt.LeaseToken)
	return result.RowsAffected == 1, result.Error
}

func (r *AgentRepository) ClaimDuplicateReceipt(ctx domain.Context, workspaceID, keyID, requestID, leaseToken uuid.UUID) (bool, error) {
	result := r.dbFor(ctx).Exec(`UPDATE agent_scene_duplicate_requests SET state='pending',
		lease_until=clock_timestamp()+interval '2 minutes',lease_token=?,updated_at=clock_timestamp()
		WHERE workspace_id=? AND key_id=? AND request_id=?
		AND state='retryable'`, leaseToken, workspaceID, keyID, requestID)
	return result.RowsAffected == 1, result.Error
}

func (r *AgentRepository) MarkDuplicateRetryable(ctx domain.Context, workspaceID, keyID, requestID uuid.UUID) error {
	result := r.dbFor(ctx).Exec(`UPDATE agent_scene_duplicate_requests SET state='retryable',lease_until=NULL,lease_token=NULL,
		updated_at=clock_timestamp() WHERE workspace_id=? AND key_id=? AND request_id=? AND state='repair'`, workspaceID, keyID, requestID)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return domain.ErrInaccessible
	}
	return nil
}

func (r *AgentRepository) BeginDuplicateCleanup(ctx domain.Context, workspaceID, keyID, requestID, leaseToken uuid.UUID) (bool, error) {
	result := r.dbFor(ctx).Exec(`UPDATE agent_scene_duplicate_requests SET state='repair',lease_until=NULL,lease_token=NULL,
		updated_at=clock_timestamp() WHERE workspace_id=? AND key_id=? AND request_id=? AND state='pending' AND lease_token=?`, workspaceID, keyID, requestID, leaseToken)
	return result.RowsAffected == 1, result.Error
}

func (r *AgentRepository) BeginExpiredDuplicateCleanup(ctx domain.Context, workspaceID, keyID, requestID, leaseToken uuid.UUID) (bool, error) {
	result := r.dbFor(ctx).Exec(`UPDATE agent_scene_duplicate_requests SET state='repair',lease_until=NULL,lease_token=NULL,
		updated_at=clock_timestamp() WHERE workspace_id=? AND key_id=? AND request_id=?
		AND state='pending' AND lease_token=? AND lease_until<clock_timestamp()`, workspaceID, keyID, requestID, leaseToken)
	return result.RowsAffected == 1, result.Error
}

func (r *AgentRepository) ClaimStaleDuplicateRepair(ctx domain.Context, workspaceID, keyID, requestID uuid.UUID) (bool, error) {
	result := r.dbFor(ctx).Exec(`UPDATE agent_scene_duplicate_requests SET updated_at=clock_timestamp()
		WHERE workspace_id=? AND key_id=? AND request_id=? AND state='repair'
		AND updated_at<clock_timestamp()-interval '2 minutes'`, workspaceID, keyID, requestID)
	return result.RowsAffected == 1, result.Error
}

func (r *AgentRepository) MarkDuplicatePublished(ctx domain.Context, workspaceID, keyID, requestID, leaseToken uuid.UUID, response domain.AgentDuplicateResult) error {
	encoded, err := json.Marshal(response)
	if err != nil {
		return err
	}
	result := r.dbFor(ctx).Exec(`UPDATE agent_scene_duplicate_requests SET state='published',lease_until=NULL,lease_token=NULL,
		source_content=NULL,response=?::jsonb,updated_at=clock_timestamp()
		WHERE workspace_id=? AND key_id=? AND request_id=? AND target_scene_id=? AND state='pending' AND lease_token=?`,
		string(encoded), workspaceID, keyID, requestID, response.ID, leaseToken)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return domain.ErrInaccessible
	}
	return nil
}
