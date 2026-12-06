import 'fake-indexeddb/auto';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { uploadBlob, type UploadRequest } from './assets';
import { OfflineStore } from './offline-store';
beforeEach(async () => {
  const { Blob } = await vi.importActual<{ Blob: typeof globalThis.Blob }>('node:buffer');
  const { webcrypto } = await vi.importActual<{ webcrypto: Crypto }>('node:crypto');
  vi.stubGlobal('Blob', Blob); vi.stubGlobal('crypto', webcrypto);
});
afterEach(() => vi.unstubAllGlobals());
const scope = { principalId: 'alice', workspaceId: 'w', sceneId: 's', documentId: 'd' };
const sha256 = '9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a';
const item = () => ({ scope, id: 'file', blob: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' }), mimeType: 'image/png', created: 1 });
const grant = { assetId: 'stored', attemptId: 'attempt', uploadUrl: 'https://storage/staging', headers: { 'Content-Type': 'image/png', 'Content-Length': '4' } };
const capability = () => vi.fn(async (_assets: UploadRequest[]) => ({ urls: { file: grant } }));
const receipt = { assetId: 'stored', sha256 };
const reference = { id: 'file', assetId: 'stored', mimeType: 'image/png', created: 1 };

it('hashes exact bytes and waits for finalize before exposing an asset reference', async () => {
  const queued = item(), presign = capability();
  let finish!: (value: typeof receipt) => void;
  const finalize = vi.fn(() => new Promise<typeof receipt>(resolve => { finish = resolve; }));
  const put = vi.fn(async (_url, init) => {
    expect(init.body).toBe(queued.blob);
    expect(init.headers).toEqual({ 'Content-Type': 'image/png' });
    return new Response(null, { status: 200 });
  });
  let resolved = false;
  const upload = uploadBlob(queued, presign, finalize, put as typeof fetch).then(value => { resolved = true; return value; });
  await vi.waitFor(() => expect(finalize).toHaveBeenCalledWith({ fileId: 'file', assetId: 'stored', attemptId: 'attempt' }));
  expect(presign).toHaveBeenCalledWith([{ fileId: 'file', mimeType: 'image/png', byteSize: 4, sha256 }]);
  expect(resolved).toBe(false);
  finish(receipt);
  expect(await upload).toEqual(reference);
});

it('failed finalize retains queued bytes and draft; retry finalizes the same attempt without another PUT', async () => {
  const store = new OfflineStore(crypto.randomUUID()), queued = item();
  const base = { elements: [], files: {}, appState: {}, presentationOrder: [] };
  const draft = { base, desired: base };
  const revision = await store.reserveImageDraft(scope, draft);
  await store.putImageBlob({ ...queued, draft }, revision);
  const retry = {}, presign = capability(), put = vi.fn(async () => new Response());
  const finalize = vi.fn().mockRejectedValueOnce(new Error('finalize unavailable')).mockResolvedValue(receipt);
  await expect(uploadBlob(queued, presign, finalize, put, () => true, retry)).rejects.toThrow('finalize unavailable');
  const retained = (await store.blobs(scope))[0];
  expect(Array.from(new Uint8Array(await retained.blob.arrayBuffer()))).toEqual([1, 2, 3, 4]);
  expect(retained.draft?.desired).toEqual(base);
  expect(await uploadBlob(retained, presign, finalize, put, () => true, retry)).toEqual(reference);
  expect(presign).toHaveBeenCalledTimes(1);
  expect(put).toHaveBeenCalledTimes(1);
  expect(finalize.mock.calls[1]).toEqual(finalize.mock.calls[0]);
  expect(await store.blobs(scope)).toHaveLength(1);
});

it('ready reuse is requested with the digest and skips PUT and finalize', async () => {
  const presign = vi.fn(async (_assets: UploadRequest[]) => ({ urls: { file: { assetId: 'stored', ready: true } } }));
  const put = vi.fn(), finalize = vi.fn();
  expect(await uploadBlob(item(), presign, finalize, put)).toEqual(reference);
  expect(presign.mock.calls[0][0][0].sha256).toBe(sha256);
  expect(put).not.toHaveBeenCalled(); expect(finalize).not.toHaveBeenCalled();
});

it('recovers a losing concurrent finalize through digest-bound ready reuse', async () => {
  const retry = {};
  const presign = vi.fn().mockResolvedValueOnce({ urls: { file: grant } }).mockResolvedValue({ urls: { file: { assetId: 'stored', ready: true } } });
  const finalize = vi.fn().mockRejectedValue({ response: { status: 409, data: { code: 'ASSET_CONFLICT' } } });
  const put = vi.fn(async () => new Response());
  expect(await uploadBlob(item(), presign, finalize, put, () => true, retry)).toEqual(reference);
  expect(presign).toHaveBeenCalledTimes(2);
  expect(presign.mock.calls[1]).toEqual(presign.mock.calls[0]);
  expect(put).toHaveBeenCalledTimes(1);
  expect(finalize).toHaveBeenCalledTimes(1);
});

it.each(['assetId', 'sha256'])('rejects a finalize receipt with mismatched %s', async field => {
  await expect(uploadBlob(item(), capability(), async () => ({ ...receipt, [field]: 'wrong' }), async () => new Response())).rejects.toThrow(/receipt/i);
});

it.each(['hash', 'capability', 'put', 'finalize'])('stops after the %s boundary if the canvas is no longer current', async boundary => {
  let current = true;
  const queued = item();
  if (boundary === 'hash') { const read = queued.blob.arrayBuffer.bind(queued.blob); queued.blob.arrayBuffer = async () => { current = false; return read(); }; }
  const presign = vi.fn(async () => { if (boundary === 'capability') current = false; return { urls: { file: grant } }; });
  const put = vi.fn(async () => { if (boundary === 'put') current = false; return new Response(); });
  const finalize = vi.fn(async () => { if (boundary === 'finalize') current = false; return receipt; });
  await expect(uploadBlob(queued, presign, finalize, put, () => current)).rejects.toThrow('recovery retained');
  if (boundary === 'hash') expect(presign).not.toHaveBeenCalled();
  if (['hash', 'capability'].includes(boundary)) expect(put).not.toHaveBeenCalled();
  if (boundary !== 'finalize') expect(finalize).not.toHaveBeenCalled();
});

it('failed PUT never finalizes and retries the staging attempt', async () => {
  const presign = capability(), finalize = vi.fn(async () => receipt), retry = {};
  const put = vi.fn().mockResolvedValueOnce(new Response(null, { status: 500 })).mockResolvedValue(new Response());
  await expect(uploadBlob(item(), presign, finalize, put, () => true, retry)).rejects.toThrow(/bytes retained/i);
  expect(finalize).not.toHaveBeenCalled();
  expect(await uploadBlob(item(), presign, finalize, put, () => true, retry)).toEqual(reference);
  expect(presign).toHaveBeenCalledTimes(1);
});


it.each(['bytes', 'principal', 'scene'])('reauthorizes rather than reusing an attempt when %s changes', async change => {
  const queued = item(), retry = {};
  const presign = vi.fn(async (_assets: UploadRequest[]) => ({ urls: { file: { assetId: 'stored', ready: true } } }));
  await uploadBlob(queued, presign, vi.fn(), vi.fn(), () => true, retry);
  const next = { ...queued, scope: { ...scope } };
  if (change === 'bytes') next.blob = new Blob(['different'], { type: 'image/png' });
  if (change === 'principal') next.scope.principalId = 'bob';
  if (change === 'scene') next.scope.sceneId = 'another-scene';
  await uploadBlob(next, presign, vi.fn(), vi.fn(), () => true, retry);
  expect(presign).toHaveBeenCalledTimes(2);
  if (change === 'bytes') expect(presign.mock.calls[1][0][0].sha256).not.toBe(sha256);
});

it('refreshes an expired staging grant while retaining the exact digest', async () => {
  const queued = item(), retry = {};
  const presign = vi.fn().mockResolvedValueOnce({ urls: { file: grant } }).mockResolvedValue({ urls: { file: { assetId: 'stored', ready: true } } });
  const finalize = vi.fn(), put = vi.fn(async () => new Response(null, { status: 403 }));
  await expect(uploadBlob(queued, presign, finalize, put, () => true, retry)).rejects.toThrow(/bytes retained/i);
  expect(await uploadBlob(queued, presign, finalize, put, () => true, retry)).toEqual(reference);
  expect(presign.mock.calls[1]).toEqual(presign.mock.calls[0]);
  expect(finalize).not.toHaveBeenCalled();
});
