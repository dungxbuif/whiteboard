---
artifact_type: detail_design
id: WB-PLUS-SLIDE-SHARE
status: draft
owner: shared
updated: 2026-12-05
approval: pending_specific_design_review
---

# Host-independent slide links and embeds

## Intent and trace

The owner requested current Excalidraw+ presentation parity. The [official presentation guide](https://plus.excalidraw.com/use-cases/presentations) offers slide sharing by link and embeds. The [route audit](../../verification/2026-12-05-slide-share-embed.md) finds only scene-wide public view/edit links and live invites requiring host admission. This proposal links to the [backlog](../../BACKLOG.md), [validation matrix](../../VALIDATION_MATRIX.md), [browser collaboration architecture](../../../architecture/BROWSER_COLLABORATION.md), [human presentation guide](../../../user/live-presentation.md) and [agent-readable docs index](../../../../src/frontend/public/llms.txt). New token, API, browser and deployment-header contracts require `AGENTS.md` Rule 6 review before implementation.

Infrastructure check on 2026-12-05: the active Homelab route `automation/routes/catalog.yml` forwards `whiteboard.dungxbuif.com` through Pi5 Traefik to the frontend; its generated router declares no route middleware. The current frontend `src/frontend/nginx.conf` serves SPA fallback from `location /` and sets no `X-Frame-Options`, `Content-Security-Policy` or `Referrer-Policy`. A read-only public HEAD to the Whiteboard root returned 200 HTML without those three headers at this sample. This is a current-origin observation, not proof that every path has the same headers.

## Viewer contract

- A scene owner may create a **Share slides** link with view-only deck access, optional expiry/password and explicit revoke. It remains usable without a live host. The viewer sees the scene title, current saved frame order, frame names, native slide content, next/previous controls, keyboard and touch navigation, and an accessible slide count. No drawing, comments, presence, voice, screen share or workspace navigation is granted by this token. A deleted frame disappears; an empty deck shows a clear empty state.
- A separate **Allow embed** option defaults off. When enabled, the owner supplies an exact list of HTTPS origins permitted to frame the deck. The UI provides a copyable iframe snippet for that link; the same link outside an iframe remains viewable unless the owner chooses a separate link. Password-protected embeds must show the password challenge inside the iframe without leaking the password to its host page. Revoking the link ends subsequent access and invalidates short-lived asset grants.
- Native frame order is read from the authoritative scene's `presentationOrder` plus current unlisted live frames under the existing navigator rule. The deck fetch captures one coherent revision. A viewer can refresh to see later edits; if live updates are added later, they must preserve the same frame-only authority boundary. The initial implementation must not claim real-time shared playback or autoplay unless explicitly implemented and tested.

## Authority and data isolation

- Add a distinct hashed deck token record/purpose. Do not exchange it for a general scene session or collaboration room token: those would expose off-frame canvas content. The API returns a read-only, validated native projection containing only live frames and their owned descendants, plus the minimum app state and file references needed to display them. Recursively follow `frameId` ownership; omit unrelated elements, deleted elements, comments, workspace IDs not needed by the client, internal asset IDs in URLs and any user credentials. Scrub bindings that point to omitted elements without changing visible geometry. Image view grants are minted only for file IDs present in that filtered projection.
- Owner create/list/revoke follows the existing scene-ownership and hashed-token pattern. Password verifier, rate limiting, token expiry and active revision are checked on every deck exchange and refresh. Each short-lived viewer credential is bound to this deck link and scene generation, cannot call scene write/upload/list endpoints, and is rejected after revocation or scene deletion. Keep audit of create, exchange, denial and revoke without logging tokens/passwords.
- Browser route `/slides/{token}` and embed route `/slides/{token}/embed` use the same narrow projection. Serve `Cache-Control: no-store` and `Referrer-Policy: no-referrer`; avoid third-party network requests from slide content. Add default `Content-Security-Policy: frame-ancestors 'none'` for the ordinary SPA HTML surface in the frontend Nginx config. Route only `/slides/{token}/embed` to a backend HTML response that emits the token-specific exact-origin `frame-ancestors` list; a static SPA fallback cannot choose allowed parents per token. Verify Nginx and Traefik pass that header without duplicate incompatible `X-Frame-Options` or a permissive wildcard CSP. An ordinary scene share link must not become embeddable through this feature.
- A live host invite and its waiting-room grants remain independent. A deck link neither starts a live session nor allows the host to move the viewer's camera. Reusing the visual slide navigator is acceptable only if its callbacks cannot enter edit or live-host paths.

## Alternatives and tradeoffs

Reusing `/p/{token}` would let a slide viewer inspect the full authorized scene and could inherit comment/edit policy. Reusing a live presentation invite makes the deck unavailable when the host leaves. Rendering only raster slide images would hide native links/text and require a long-running screenshot pipeline for every view. The proposed filtered native projection preserves the current slide experience while keeping token authority limited to the deck.

## Verification and docs

1. Backend auth tests: two scenes/workspaces, off-frame secret text and images, deleted/nested frames, password, expiry, revocation, scene deletion, rate limits and audit redaction. A deck credential cannot read a full scene, call collaboration sockets, write/upload assets or view off-frame file bytes.
2. Disposable real-stack browser tests: public viewer opens a link with no host, navigates saved frame order on desktop and 390 px touch viewport, follows a refresh after owner edits, and sees no off-frame content in HTML, API response, downloaded assets or app store. Revoke while open; subsequent fetch and image renewal fail. Verify independent scene and live links still behave as before.
3. Embed tests: denied origin cannot frame; allowed origin can frame only the deck; CSP and proxy headers agree in local and deployed origin; password challenge and token do not leak through referrer, logs or parent script. Browser automation must check actual iframe framing, not only response headers. Check focus, Escape, keyboard arrows, reduced motion and full-screen behavior.
4. Reconcile human sharing/presentation docs, agent-readable public Markdown, API reference, architecture, ops CSP/reverse-proxy runbook, backlog, validation matrix, context and changelog after verified behavior. Production-origin cross-site embed, mobile touch and revoke canaries are release gates. PDF/PPTX export, presenter notes/animation and phone remote remain separate contracts.

## Decisions requested

Approve the dedicated deck token with filtered native projection and opt-in exact-origin iframe policy. Confirm whether a slide link should refresh automatically on scene edits or only when the viewer reloads; this draft recommends explicit refresh for an unambiguous revision boundary. The current production root lacks frame headers; the proposed Nginx default-deny and backend embed response need deployment and cross-origin browser review before enabling embed.
