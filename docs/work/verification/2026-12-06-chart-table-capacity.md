# Generated chart/table local capacity sample — 2026-12-06

Purpose: measure representative synchronous compiler cost before deciding whether the local MCP candidate needs a bounded worker. This is a Mac checkout sample, not a worst-case guarantee or production benchmark. Both inputs are valid and remain below the existing 1 MiB command cap and the new 900 KiB source-plus-elements compiler guard.

| Case | Native elements | Serialized sample bytes | Ten-run mean | Min–max | Heap difference after ten runs |
| --- | ---: | ---: | ---: | ---: | ---: |
| Column chart, 200 categories, one series, short labels | 412 | 324,669 | 9.45 ms | 7.59–17.77 ms | +10.5 MB |
| Table, 200 rows × two columns, short cells | 804 | 581,584 | 15.08 ms | 13.46–20.11 ms | +34.7 MB |

Measurement used `performance.now()` around `compileChart`/`compileTable` in Node 24.22.1 and `process.memoryUsage().heapUsed` before/after ten calls. Heap difference is not peak RSS and is affected by garbage collection. Chart/table schema guards also cap input items/cells/text, and compilation validates the native scene. The current MCP path compiles synchronously; a worker deadline, pathological long-label stress, concurrent-agent throughput and Linux production memory proof remain open before a production release.
