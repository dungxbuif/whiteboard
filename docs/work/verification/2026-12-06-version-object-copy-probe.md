# Disposable SeaweedFS object overwrite/copy probe

Status: verified local storage behavior only. [Historical asset design](../tickets/WB-MCP-VERSION-ASSETS/DETAIL_DESIGN.md) · [image identity bug](../bugs/WB-VERSION-ASSET-MISMATCH/DETAIL_DESIGN.md) · [backlog](../BACKLOG.md) · [validation matrix](../VALIDATION_MATRIX.md).

## Question and setup

Does the repository-pinned `chrislusf/seaweedfs:3.97` S3 test store allow a second PUT to replace bytes at the same key, and does a copy to a distinct server-owned key retain the earlier bytes after the source changes? The first result determines whether `version_assets` can be treated as a byte pin. The second checks the primitive proposed for final object promotion. This is a storage primitive test, not an authorized upload, checkpoint or rollback test.

Started only the `objectstore` service from `docker-compose.collab-test.yml` under the disposable `wb-version-object-probe` Compose project, with throwaway QA credentials, ephemeral loopback port and tmpfs data. The Compose file required a throwaway `E1_DB_PASSWORD` for interpolation even though the database profile was not started. The store took several seconds to become ready; an initial `curl` returned an empty reply, and a later unauthenticated health request returned 403 as expected. The locally installed `aws` CLI could not start (`No module named 'cryptography'`), so the probe used `curl --aws-sigv4` against `127.0.0.1:50752` instead.

## Procedure and result

1. Create bucket with signed `PUT /wb-version-probe`: HTTP 200.
2. Upload `first-checkpoint-bytes` to `current-key`: HTTP 200.
3. Send signed `PUT /immutable-version-key` with `x-amz-copy-source: /wb-version-probe/current-key`: HTTP 200.
4. Upload `changed-current-bytes` to the **same** `current-key`: HTTP 200.
5. GET both keys: HTTP 200. Exact byte comparison returned `{source_overwritten: true, copied_bytes_preserved: true, source_equals_copy: false}`.

This proves the current metadata pin cannot guarantee historical bytes if a signed PUT can still target its key. It also proves a separate key can retain the earlier bytes on this tested store. It does **not** prove that copying after checkpoint commit captures the bytes visible at checkpoint time; the source may change before copy. The promotion design therefore requires verified copy to a private final key **before** the asset becomes eligible for a checkpoint, and a late-PUT/transaction-failure acceptance case remains mandatory.

The Compose project was taken down with volumes and its temporary files removed. No production bucket, asset, database or running service was touched. The conclusion is limited to this SeaweedFS 3.97 disposable instance; production object-store image/configuration and rollout behavior still require verification.
