# Feature job claim test clock correction

The disposable PostgreSQL suite repeatedly returned no claim in `TestTwoWorkersClaimOnce`: its fixture inserts `available_at=now()` on the database server, while the claim compares a separately sampled Go `time.Now()`. The test is intended to prove that two workers cannot claim the **same already-due job**. Clock skew between the host and container makes the original fixture fail before it exercises that race.

Change only the fixture to insert a Go timestamp one minute before the sampled claim time. Keep the two concurrent claims and exact-once assertion. Verify five focused runs and the full Go suite with disposable PostgreSQL and S3. No runtime API, schema or public behavior changes.
