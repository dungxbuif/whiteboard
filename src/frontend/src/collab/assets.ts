import type { AssetReference } from '@collab/contracts';
import { scopeKey, type PendingBlob } from './offline-store';
export type UploadGrant = { assetId: string; attemptId?: string; uploadUrl?: string; headers?: Record<string, string>; ready?: boolean };
export type UploadRequest = { fileId: string; mimeType: string; byteSize: number; sha256: string };
export type FinalizeRequest = { fileId: string; assetId: string; attemptId: string };
export type UploadReceipt = { assetId: string; sha256: string };
export type UploadRetry = { attempt?: { identity: string; grant: UploadGrant; uploaded: boolean } };
export async function uploadBlob(
  item: PendingBlob,
  capability: (assets: UploadRequest[]) => Promise<{ urls: Record<string, UploadGrant> }>,
  finalize: (request: FinalizeRequest) => Promise<UploadReceipt>,
  put: typeof fetch = fetch,
  isCurrent: () => boolean = () => true,
  retry: UploadRetry = {},
): Promise<AssetReference> {
  const check = () => { if (!isCurrent()) throw new Error('Upload paused; recovery retained'); };
  check();
  const bytes = await item.blob.arrayBuffer();
  check();
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  check();
  const sha256 = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const identity = JSON.stringify([scopeKey(item.scope), item.id, item.mimeType, sha256]);
  if (retry.attempt?.identity !== identity) delete retry.attempt;
  if (!retry.attempt) {
    const grant = (await capability([{ fileId: item.id, mimeType: item.mimeType, byteSize: item.blob.size, sha256 }])).urls[item.id];
    check();
    if (!grant?.assetId) throw new Error('Upload capability missing');
    retry.attempt = { identity, grant, uploaded: false };
  }
  const attempt = retry.attempt, grant = attempt.grant;
  if (grant.ready === true) return { id: item.id, assetId: grant.assetId, mimeType: item.mimeType, created: item.created };
  if (!grant.uploadUrl || !grant.attemptId) throw new Error('Upload attempt capability missing');
  const headers = Object.fromEntries(Object.entries(grant.headers ?? {}).filter(([name]) => name.toLowerCase() !== 'content-length'));
  const contentType = Object.entries(headers).find(([name]) => name.toLowerCase() === 'content-type')?.[1];
  if (!contentType || contentType !== item.mimeType) throw new Error('Upload Content-Type mismatch or missing');
  if (!attempt.uploaded) {
    const result = await put(grant.uploadUrl, { method: 'PUT', body: item.blob, headers });
    check();
    if (!result.ok) {
      // Expired staging grants need fresh authorization; successful PUTs never repeat.
      if (result.status === 403) delete retry.attempt;
      throw new Error(`Asset upload failed (${result.status}); bytes retained for retry`);
    }
    attempt.uploaded = true;
  }
  let receipt: UploadReceipt;
  try {
    receipt = await finalize({ fileId: item.id, assetId: grant.assetId, attemptId: grant.attemptId });
  } catch (error) {
    const response = (error as { response?: { status?: number; data?: { code?: string } } })?.response;
    if (response?.status !== 409 || response.data?.code !== 'ASSET_CONFLICT') throw error;
    // Another attempt may already have promoted these exact bytes. Recheck
    // under current authority instead of retrying a terminal losing attempt.
    delete retry.attempt;
    const winner = (await capability([{ fileId: item.id, mimeType: item.mimeType, byteSize: item.blob.size, sha256 }])).urls[item.id];
    check();
    if (winner?.ready === true && winner.assetId === grant.assetId) return { id: item.id, assetId: winner.assetId, mimeType: item.mimeType, created: item.created };
    throw error;
  }
  check();
  if (receipt.assetId !== grant.assetId || receipt.sha256 !== sha256) throw new Error('Asset finalize receipt mismatch; bytes retained for retry');
  return { id: item.id, assetId: receipt.assetId, mimeType: contentType, created: item.created };
}
