# Frame renderer comparison — 2026-12-05

Purpose: test one image-and-text frame against the current Whiteboard renderer and the pinned official Excalidraw CLI before choosing the slide-export rendering path. This is a disposable Mac probe, not a PDF/PPTX implementation or a production fidelity claim. The [draft export design](../tickets/WB-PLUS-SLIDE-EXPORT/DETAIL_DESIGN.md) tracks the unresolved job, storage and capacity contract.

## Fixture and commands

`ffmpeg -hide_banner -loglevel error -f lavfi -i testsrc=size=512x512:rate=1 -frames:v 1 -y /tmp/whiteboard-render-compare-source.png` generated a synthetic 3,840-byte PNG. A 640×360 native frame contained a 250×250 image element pointing to that PNG and a native Virgil-family text element with `Tiếng Việt` and `日本語` on two lines. [The saved `.excalidraw` fixture](slide-renderer-compare/fixture.excalidraw) carries the image data URL for CLI; the Whiteboard `SceneContent` passed only asset metadata plus authorized base64 bytes to `RenderWorker`, as its validator requires. No user scene or asset was used.

- Current built `RenderWorker.render(scene, 'png', {fileId:{mimeType:'image/png',data}})` from `src/mcp/dist/render-worker.js`: exit 0, **1,132 ms** measured inside the Node script, **660×400**, 24,052-byte PNG. [Inspect current output](slide-renderer-compare/current.png).
- `rtk proxy /usr/bin/time -l npx --yes @excalidraw/cli@1.3.0 render /tmp/whiteboard-render-compare.excalidraw --frame-id compare-frame --out /tmp/whiteboard-render-compare-cli.png --fonts-url none --timeout 30000`: exit 0, **1.59 seconds** reported real time, **640×360**, 22,042-byte PNG. [Inspect CLI output](slide-renderer-compare/cli.png). The timed command reported 206,405,632 bytes maximum resident set size; this does not measure the whole browser process tree.

Visual inspection found the test image and both text lines legible in both outputs. The current whole-scene export includes the native frame label, border and surrounding padding. CLI's `--frame-id` output matches the frame rectangle and excludes its label and padding. The image/text coordinates consequently differ by the extra margin; pixel equality is not expected. The test does not cover an overflowing child, large image bytes, cross-frame arrow, rotated shape, font substitution on VM100, high-resolution scaling, PDF/PPTX packaging, or the renderer's security isolation under production load. The CLI was run with `--fonts-url none`, which is a probe choice, not a production font policy.

## Design consequence

The existing `RenderWorker` can draw this image/text combination, but wrapping its whole-scene PNG as a presentation slide would preserve unwanted label and padding. The current-export design still needs an exact frame crop for each page. CLI frame rendering supplied that crop in this fixture and remains a candidate if its font/image/security/throughput contract passes representative VM100 tests. Whiteboard's saved `presentationOrder` must be applied explicitly regardless of renderer choice; the earlier two-frame probe showed `--all-frames` ignored that Whiteboard-specific order.

The temporary `/tmp` script, input and output files were removed after the evidence fixture and two PNGs were copied here. No product code, dependency, database or production runtime was changed. Public documentation remains unchanged because no export feature exists yet.
