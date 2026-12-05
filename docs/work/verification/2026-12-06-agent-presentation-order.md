# Agent saved slide order — local verification, 2026-12-06

The feature/wb-app-wide-mcp candidate adds reorder_presentation as tool 55. It accepts the exact permutation of all currently live native frame IDs and commits one presentation-order command under the scene's durable sequence and request receipt. It does not act on live host/audience controls, notes, reveals or slide exports.

Evidence from disposable loopback PostgreSQL 16 and the existing real-stack browser harness:

| Check | Result |
| --- | --- |
| Writer unit | 6/6 focused cases pass: exact order, source document unchanged before applying, duplicate/missing/deleted/unknown/non-frame denial, empty deck. |
| Go authority | Focused repository test passes: tool/op pin, malformed input and read-only denial, write scope, audit and guarded migration downgrade. |
| Real MCP→Go→collab | Focused scene-tools suite 5/5 passes. Two keys add a frame and reorder three slides; exact retry returns one receipt, changed payload/sequence fail, incomplete/duplicate orders fail, revoked key is denied, Go and adapter audits record the tool. |
| Two fresh browser principals | Focused Playwright real-stack case 1/1 passes: owner/editor open the scene after agent calls and both slide navigators show the saved three-frame order. |
| Full suites | Go usecase/repository suites pass; collab 243/243 and MCP 92/92 pass after the new tool and presentation-guide version-2 assertion. |

Remaining before production: owner-supplied agent canary, protected source-tag promotion and production-origin verification. This proof covers saved order only; app-wide sharing, settings and other presentation actions remain separate work.
