# Shipping a handwriting/notes app on iPad + desktop: browser web app vs Home Screen web app (PWA) vs wrapped (Capacitor/Tauri, WKWebView) vs native (Swift/PencilKit)

Date context: 2026-11-22. Note: firt.dev's iOS PWA table (updated 13 Oct 2026) and caniuse already list iOS/Safari **27.x**, so "current" is now Safari 27, not just 18/26. Wherever a fact below is only verified up to 18.x or 26.x, that is stated. Research budget ran out before some sub-questions; those are listed under Gaps rather than guessed.

## 1. Apple Pencil input quality in Safari / WKWebView vs PencilKit

### Takeaway
Since Safari 18.2 (iPadOS 18.2, Dec 2024) the web finally has the key Pencil primitives: `getCoalescedEvents()`, `getPredictedEvents()`, `altitudeAngle`/`azimuthAngle`. Early implementations had bugs and developers still report lower effective sample rates for `pointermove` than for touch. There is no published latency benchmark comparing a web canvas with PencilKit. Scribble can swallow strokes. A native PencilKit/Metal app is still structurally ahead on latency and system integration. The web gap has narrowed from "missing APIs" to "untested quality".

### Cited Findings
- Safari 18.2 shipped Dec 11, 2024 for iPadOS 18.2, among other platforms — [Apple Safari 18.2 release notes](https://developer.apple.com/documentation/safari-release-notes/safari-18_2-release-notes.md)
- WebKit: "WebKit brings significant improvements to Pointer Events in Safari 18.2." Changes: `getCoalescedEvents()` (returns the PointerEvents "that were coalesced (merged) into a single pointermove"), `getPredictedEvents()` (estimated future positions from past points, velocity and trajectory), and `altitudeAngle`/`azimuthAngle` for the angle of the Apple Pencil. `click`/`contextmenu` now fire as PointerEvents with `pointerType` — [WebKit Features in Safari 18.2](https://webkit.org/blog/16301/webkit-features-in-safari-18-2/)
- caniuse: `getCoalescedEvents` is unsupported on Safari iOS through 18.1 and supported from 18.2, with 26.x and 27.x listed as supported. `getPredictedEvents` has its own caniuse page — [caniuse getCoalescedEvents](https://caniuse.com/mdn-api_pointerevent_getcoalescedevents), [caniuse getPredictedEvents](https://caniuse.com/mdn-api_pointerevent_getpredictedevents)
- A WebKit commit (July 2024) said a later change would improve the iOS implementation "by using the coalescedTouchesForTouch UIKit method to gather more coalesced events". The coalesced events map to UIKit's coalesced touches, but the commit implies the first version was incomplete — [webkit-changes, Jul 2024](https://lists.webkit.org/pipermail/webkit-changes/2024-July/304567.html)
- Flutter had to ship a workaround for a **wrong `pointerId` in coalesced events in iOS Safari 18.2**. A commenter said the API "seems to be incomplete (or at least doesn't match other browsers' behavior)" — [Flutter engine PR #56719](https://dart.googlesource.com/external/github.com/flutter/engine/+/23447c4674b0837ada66d29099147e05a695cec4), [flutter/engine #56903](https://github.com/flutter/engine/pull/56903)
- Safari 26.2 adds **sub-pixel precision** to PointerEvent and TouchEvent coordinates and keeps improving Pointer/Mouse Events interop. Mouse event coordinates stay integers — [WebKit Features for Safari 26.2](https://webkit.org/blog/17640/webkit-features-for-safari-26-2/)
- Sample rate, pre-18.2 (user testing, iPadOS 17.0.1, Sep 2023): `pointermove` delivers Pencil at 240 Hz, or 120 Hz in Low Power Mode. Tips from the thread: turn off Settings > Apple Pencil > Scribble so `pointerdown` fires reliably. Turn off Settings > Safari > "Prefer Page Rendering Updates near 60fps" to get 120 fps rendering. Use `getContext('2d', { desynchronized: true })`. A later reply (Nov 2023) said `pointermove` events are **dropped on slow frames** and nothing except coalesced events recovers them. This is not official Apple data and is older — [Apple Developer Forums 689375](https://developer.apple.com/forums/thread/689375)
- March 2025 (after 18.2): a developer reports that on an iPad with Apple Pencil Pro, `pointermove` in Safari appears to sample less often than `touchmove`. No numbers and no replies — [Apple Developer Forums 776468](https://developer.apple.com/forums/thread/776468)
- Hover: the M2 iPad Pro detects the Pencil 2 tip up to 12 mm above the display — [MacRumors, Oct 2022](https://www.macrumors.com/2022/10/18/m2-ipad-pro-hover-mode-apple-pencil/). Apple says hover works across iPadOS, including in Safari — [Apple iPad User Guide](https://support.apple.com/guide/ipad/preview-tools-controls-apple-pencil-hover-ipadfc9d435b/16.0/ipados). A WebKit bug reports that `pointermove` **does not report tilt/roll while the pen is hovering** — [WebKit bug 296943](https://bugs.webkit.org/show_bug.cgi?id=296943). A forum question asking whether Pencil Pro hover or other Pencil Pro events reach mobile Safari got no answer — [Apple Developer Forums 760238](https://developer.apple.com/forums/thread/760238). A user on iPadOS 26.6 (M2 iPad Pro) reports hover stopping after several minutes of drawing (system-level, not web-specific) — [Apple Developer Forums 841870](https://developer.apple.com/forums/thread/841870)
- Scribble interference (Jul 2025): fast strokes in a web canvas (Orion browser, a page-marker extension) went missing. The author thinks Scribble took them as handwriting, but did not verify it. The only fix found was turning Scribble off in system settings. No web-side fix is documented — [DEV Community](https://dev.to/skyjinxx/ipados-scribble-interfering-with-apple-pencil-canvas-drawing-in-web-browsers-3ba7)
- Native baseline: iPadOS 13 cut Pencil latency from 20 ms to 9 ms. Third-party apps can approach PencilKit with Metal rendering plus predicted touches — [MacRumors, Jun 2019](https://www.macrumors.com/2019/06/21/apple-pencil-latency-ipados-developers). WWDC19 advice: render with Metal, use predicted touches, avoid transparent Metal layers and blur overlays — [WWDC19 session 221](https://developer.apple.com/videos/play/wwdc2019/221) *(2019, older but still the canonical native guidance)*

### Inferences
- With 18.2+ a web app can capture full-rate Pencil data (`getCoalescedEvents`) and do prediction-based ink (`getPredictedEvents`). Pressure, altitude and azimuth are available, so input fidelity is no longer the hard blocker it was before 2024. Per Flutter's experience, expect version-specific quirks (check `pointerId`, feature-detect).
- Latency is the remaining unknown. The browser composites through WebKit's layer tree. It does not draw straight into a `CAMetalLayer` the way PencilKit does. A native app should feel at least as fast, but no source measures by how much.
- The standard web drawing setup is still needed: `touch-action: none` on the canvas, `preventDefault` on pointer/touch events, and handling `pointerType === 'pen'` separately from `touch` so fingers pan and the pen draws (palm rejection is left to the app). This is general web practice. No 2025-26 source in this research confirms how well it works on iPad.
- Scribble is a real risk for a handwriting app on the web, because the app cannot opt out programmatically (no source found). A native app owns its own `UIScribbleInteraction`/PencilKit behaviour.

### Gaps
- No measured latency numbers (ms) for Safari canvas vs PencilKit on any iPad. No 2025-26 posts from tldraw, Excalidraw, Figma, Concepts or GoodNotes web about Pencil latency or sample rate turned up.
- Whether `getPredictedEvents` actually returns useful predictions on iPadOS (vs an empty array), and its prediction horizon: unverified.
- Whether Pencil hover reaches the web as `pointermove` with `pointerType: "pen"` and `pressure 0` (hover itself seems to work; tilt during hover does not, per bug 296943): not confirmed by an official source.
- Pencil double-tap/squeeze (`UIPencilInteraction`) and barrel-roll are not exposed to the web. Nothing found suggests they are; unconfirmed.
- Whether WKWebView (Capacitor/Tauri) behaves the same as Safari for these events, and whether a host app can turn off Scribble for its web view: not researched.
- Whether `desynchronized: true` has any effect in WebKit: unverified.

## 2. Canvas / GPU performance on iPad Safari

### Takeaway
WebGPU shipped in Safari 26.0 on iPadOS/macOS, and WebKit calls it the preferred path over WebGL. Canvas memory limits are the main hazard for an infinite or paged notebook. Documented totals range from 224 to 384 MB across iOS versions, and there is a 16.7 MP per-canvas area cap. None of these sources is current.

### Cited Findings
- "WebGPU supersedes WebGL on macOS, iOS, iPadOS, and visionOS and is preferred for new sites and web apps" (Safari 26.0) — [WebKit Features in Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/); WebGPU listed as supported since 26.0 — [firt.dev iOS PWA notes](https://firt.dev/notes/pwa-ios/)
- Safari 26.2 lets `GPUTexture` be used directly as depth-stencil and resolve attachments — [WebKit Safari 26.2](https://webkit.org/blog/17640/webkit-features-for-safari-26-2/)
- Total canvas memory: console warning "Total canvas memory use exceeds the maximum limit (384 MB)" on iOS 15, lower on earlier versions, probably device-dependent. Freeing canvases (setting width/height to 0) clears it — [pqina](https://www.pqina.nl/blog/total-canvas-memory-use-exceeds-the-maximum-limit/); 224 MB reported on iOS 12 — [Apple Developer Forums 112218](https://developer.apple.com/forums/thread/112218); reports on iOS 15 beta — [Apple Developer Forums 687866](https://developer.apple.com/forums/thread/687866) *(all 2018–2022, older)*
- Per-canvas area cap: "Canvas area exceeds the maximum limit (width * height > 16777216)" — [pqina](https://pqina.nl/blog/canvas-area-exceeds-the-maximum-limit/) *(older)*
- WebKit bug discussing the iOS max canvas size (4096×4096 since an older changeset) and proposing a raise to 8192×8192 — [WebKit bug 271002](https://bugs.webkit.org/show_bug.cgi?id=271002) *(2024; current status unverified)*

### Inferences
- For a notes app, draw on tiles or viewport-sized canvases, release offscreen tiles explicitly, and avoid one huge backing canvas at devicePixelRatio 2. A full-page A4 at high DPR plus several layers can hit the cap.
- WebGPU makes a GPU-instanced stroke renderer possible on iPad. That is closer to the Metal approach PencilKit uses, but it is much more engineering than Canvas2D.

### Gaps
- Current (iPadOS 26/27) values of the total canvas memory cap: no authoritative source.
- OffscreenCanvas status in Safari (2D shipped in 17 per general knowledge; WebGL/WebGPU contexts in workers): **not verified in this research**. Check caniuse before relying on it.

## 3. Storage safety

### Takeaway
Safari 17+ gives generous quotas (origin up to 60% of disk in browser apps) and a working `navigator.storage.persist()`. Its grants are heuristic, and WebKit says one heuristic is whether the site is opened as a Home Screen web app. All storage defaults to "best-effort" and can be evicted under storage pressure or after a period without use (tied to ITP, no duration stated). Home Screen web apps have storage separate from Safari. What happens to their data when the icon is deleted, and whether it goes into iCloud backup, is not documented officially. For a notes app where data loss is the cardinal sin, local-only web storage on iOS should be treated as a cache. It needs export/sync on top.

### Cited Findings
- (Aug 2023, applies from Safari 17 / iOS 17 / iPadOS 17 / macOS Sonoma) Origin quota is up to **60% of total disk for browser apps** and **15% for other apps** (i.e. WKWebView in non-browser apps such as Capacitor/Tauri). Overall quota is 80% / 20%. Cross-origin frames get 10% of the main frame's origin quota. Exceeding the origin quota gives `QuotaExceededError`. **Standalone web apps (Home Screen / Dock) get the same quotas as the browser** (previously a 1 GB starting limit, after which writes failed in Home Screen apps) — [WebKit: Updates to Storage Policy](https://webkit.org/blog/14403/updates-to-storage-policy/)
- Eviction happens when the overall quota is exceeded, under system storage pressure, or "when the site hasn't been used for some time" (linked to ITP). It is per-origin and least-recently-used. Origins with an active page or in **persistent mode** are excluded. "All origins default to best-effort mode" — [WebKit: Updates to Storage Policy](https://webkit.org/blog/14403/updates-to-storage-policy/)
- `persist()`/`persisted()` are supported. "WebKit grants persistence based on heuristics, such as whether the site is opened as a Home Screen Web App." `estimate()` returns the origin quota, which may vary with usage and visit frequency (anti-fingerprinting). Treat it as an upper bound — [WebKit: Updates to Storage Policy](https://webkit.org/blog/14403/updates-to-storage-policy/)
- ITP's 7-day cap on script-writable storage (2020) and reports that Home Screen apps lost cookies/storage after 7 days. One such WebKit bug was closed WONTFIX — [WebKit bug 237350](https://bugs.webkit.org/show_bug.cgi?id=237350), [WebKit bug 232302](https://lists.webkit.org/pipermail/webkit-unassigned/2021-October/1005112.html), [WebKit bug 211775](https://bugs.webkit.org/show_bug.cgi?id=211775) *(2020–2022, older; the 2023 policy post replaces the fixed "7 days" with "some time")*
- Home Screen web apps **do not share storage with Safari** — [WebKit bug 181849](https://bugs.webkit.org/show_bug.cgi?id=181849); firt.dev also marks "Storage shared with Browser" ❌. Login cookies are copied into the installed app since iOS 17.2. "App Installation Recovery with Backup" is supported since 11.3 — [firt.dev iOS PWA notes (13 Oct 2026)](https://firt.dev/notes/pwa-ios/)
- OPFS has been available since Safari 15.2 / iOS 15.2 and is unavailable in Private Browsing — [WebKit: File System API with OPFS (2022)](https://webkit.org/?p=12257). `FileSystemWritableFileStream` (`createWritable`) shipped in Safari 26.0. Before that only sync access handles in workers could write — [WebKit Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/), [firt.dev](https://firt.dev/notes/pwa-ios/), [WebKit bug 254726](https://bugs.webkit.org/show_bug.cgi?id=254726)
- Safari 26.0 blocks long-lived script-written storage (cookies, localStorage) **for known fingerprinting scripts** (not first-party app data in general). It also adds localStorage/sessionStorage restoration APIs for WKWebView — [WebKit Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/)

### Inferences
- Browser tab (Safari): best-effort storage, subject to ITP "unused for some time" eviction, and wiped by Settings > Safari > Clear History and Website Data. It is the weakest option for primary note storage.
- Home Screen web app: separate container, a better chance of a `persist()` grant, and the same 60% quota. It is still officially evictable under storage pressure unless persisted. Call `persist()` on first launch and show the user the result.
- Wrapped app (Capacitor/Tauri): notes can be written to the real app sandbox (Documents/Application Support) through native APIs. That follows normal iOS app-data rules (included in device/iCloud backup unless excluded, not evicted by WebKit). The WKWebView's own IndexedDB, by contrast, gets the "other apps" 15% quota.
- Native: same as the wrapped file-system path, plus iCloud Drive/CloudKit document sync for free.

### Gaps
- **What happens to a Home Screen web app's data when the icon is deleted**: no official Apple/WebKit statement found. Forum claims conflict. Must be tested on device.
- Whether "Clear History and Website Data" in Safari settings also wipes Home Screen web app containers: not found.
- Whether Home Screen web app IndexedDB/OPFS is **included in iCloud device backups**: firt.dev says only "App Installation Recovery with Backup" (since 11.3), which reads as reinstalling the icon, not as backing up data. Unverified.
- Exact ITP inactivity window for Home Screen apps on iOS 26/27, and whether a granted `persist()` fully exempts the origin from ITP eviction (the 2023 post implies yes for quota-driven eviction): not confirmed.

## 4. File handling (PDF import/export, Files app, drag and drop)

### Takeaway
Safari/iPadOS has **no access to the user-visible file system** (`showOpenFilePicker`/`showSaveFilePicker` absent). The only file channels are `<input type=file>` (opens the Files picker), Web Share (Share sheet, from which "Save to Files" works), and download links. There is no manifest `share_target`, and File Handling/Launch Handler are not listed as supported. On Chromium desktop the full File System Access API exists. Wrapped/native apps get UIDocumentPicker and security-scoped bookmarks, i.e. real "open in place" for PDFs in Files/iCloud Drive.

### Cited Findings
- firt.dev (Oct 2026): public file system ❌. OPFS ✅ since 15.2, writable streams since 26.0. File via `<input>` ✅ since 6.0. `share_target` manifest ❌. Web Share ✅ since 12.1, Web Share Level 2 ✅ since 15.0 — [firt.dev iOS PWA notes](https://firt.dev/notes/pwa-ios/)
- Safari 26.0's "File System WritableStream API" is the `createWritable()` stream on file handles. Per firt.dev it applies to OPFS, not the public file system — [WebKit Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/), [firt.dev](https://firt.dev/notes/pwa-ios/). *(The WebFetch summarizer paraphrased this as "user's file system". That reading conflicts with firt.dev and is probably wrong.)*
- Chromium engineers asked WebKit for a position on the Native File System API (2020) and on OPFS AccessHandles (2021). No public WebKit support for the picker APIs was found — [webkit-dev 2020](https://lists.webkit.org/pipermail/webkit-dev/2020-August/031362.html), [webkit-dev 2021](https://lists.webkit.org/archives/list/webkit-dev@lists.webkit.org/thread/NMYASF62CYAPVLAJ5GYSV4S5T7DIUUTR); caniuse File System Access — [caniuse](https://caniuse.com/native-filesystem-api)
- File System Access API (`showOpenFilePicker` etc.) is supported in most Chromium browsers — [Chrome for Developers](https://developer.chrome.com/articles/file-system-access/)
- Safari 26.2 fixed service-worker-initiated downloads not saving to the Downloads folder — [WebKit Safari 26.2](https://webkit.org/blog/17640/webkit-features-for-safari-26-2/)
- Tauri iOS: the community plugin `tauri-plugin-ios-bookmark` wraps `UIDocumentPickerViewController` and creates persistent security-scoped bookmarks to files in the Files app (not part of core `tauri-plugin-fs`) — [docs.rs tauri-plugin-ios-bookmark](https://docs.rs/crate/tauri-plugin-ios-bookmark/0.1.2/source/README.md); core fs plugin has an iOS implementation — [tauri-plugin-fs ios.rs](https://docs.rs/crate/tauri-plugin-fs/2.5.1/source/src/ios.rs)

### Inferences
- On iPad web: PDF import = `<input type=file accept="application/pdf">`. PDF export = `navigator.share({files:[pdfFile]})` (user picks "Save to Files") or a Blob download. Every export is a new copy, so there is no way to save back into the same file and no folder-backed library.
- Desktop Chromium PWA can do real open/save in place. Safari/Firefox desktop fall back to the same input/download pattern.

### Gaps
- Drag and drop of PDFs/images from Files/other apps into Safari on iPad (DataTransfer files): not verified in this research.
- Whether `navigator.canShare({files})` accepts PDFs on iPadOS 26/27 in a Home Screen web app: assumed from Web Share 2 support. Not directly confirmed.
- Capacitor-specific file plugins (`@capacitor/filesystem`, document picker plugins) and PencilKit/`UIPencilInteraction` plugins for Capacitor or Tauri: **no sources found**. If needed, assume a custom Swift plugin.

## 5. Offline and updates

### Takeaway
Service workers and Cache Storage have worked in Home Screen apps since iOS 11.3. Navigation Preload has worked since 15.4, and Static Routing since 27.0. Background Sync, Periodic Background Sync and Background Fetch are absent. Updates are instant (deploy = update), and the normal SW update lifecycle applies. Cache space shares the origin quota from section 3.

### Cited Findings
- Service Worker, Cache Storage, offline: ✅ since 11.3. Navigation Preload ✅ 15.4. **Static Routing ✅ 27.0**. Web Push ✅ 16.4 (installed web apps only). Background Sync / Periodic Sync / Background Fetch ❌. App Badging ✅ 16.4 (installed only) — [firt.dev iOS PWA notes](https://firt.dev/notes/pwa-ios/)
- Web Push for Home Screen web apps arrived in iOS/iPadOS 16.4 — [WebKit blog](https://webkit.org/?p=13878)
- Safari 26.0 Web Inspector can automatically inspect and pause Service Workers (debugging aid) — [WebKit Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/)
- Safari 26.2 fixed audio failing to play when re-opening a Home Screen Web App, and made malformed URLs in SW async ops throw catchable errors — [WebKit Safari 26.2](https://webkit.org/blog/17640/webkit-features-for-safari-26-2/)

### Inferences
- With no Background Sync, sync with a server can only run while the app is open. A notes app has to sync on open/visibility-change, not in the background.
- Update trade-off: web/PWA ships instantly to everyone. Wrapped apps can ship web assets via live-update services but binary changes still go through App Store review. Native always goes through review. (The live-update part is general knowledge and not sourced here.)

### Gaps
- Specific Cache Storage size limits beyond the general origin quota: none found.
- Whether iOS kills/evicts SW registrations of Home Screen apps after inactivity on 26/27 (older bug 232302 reported it at 7 days): no current confirmation.

## 6. Install hurdle

### Takeaway
On iPadOS 26+, any site added via Share > Add to Home Screen opens as a web app by default (toggle "Open as Web App"). No manifest is needed. There is still no install prompt API, and users have to know to use the Share sheet. Third-party browsers can add to the Home Screen since 16.4 only if they implement it (Edge did). Chrome support was not confirmed in this research.

### Cited Findings
- "By default, every website added to the Home Screen opens as a web app." Users can disable "Open as Web App" to get a bookmark. "Giving users a web app experience simply no longer _requires_ a manifest file." Safari has "zero requirements for 'installability'". Mac always opened Dock-added sites as web apps — [WebKit Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/); same, plus SVG manifest icons since 26.0 — [firt.dev](https://firt.dev/notes/pwa-ios/); press coverage of the changed behaviour — [heise](https://heise.de/-10749652), [iDownloadBlog](https://www.idownloadblog.com/?p=1042117)
- Since iOS/iPadOS 16.4, third-party browsers can offer Add to Home Screen from their Share menu. The resulting web apps reopen in the browser that created them — [WebKit Web Push post](https://webkit.org/?p=13878); "16.4, if opted-in by the browser"; installs also possible from Safari View Controller since 17.0 — [firt.dev](https://firt.dev/notes/pwa-ios/)
- Feb 2024 list of iOS browsers that implemented it: Microsoft Edge, Yandex — [Gadget Hacks](https://ios.gadgethacks.com/how-to/these-browsers-let-you-add-web-apps-and-bookmarks-your-iphones-home-screen-0385351) *(older; Chrome for iOS status not confirmed)*
- EU caveat (17.4): Add to Home Screen was expected to be unsupported in third-party browsers using non-WebKit engines in the EU *(dated, 2024)* — [DZone](https://dzone.com/articles/ios-pwa-installation?fromrel=true)

### Inferences
- In-app guidance is still needed for non-technical users ("tap Share, then Add to Home Screen"). On 26+ the default toggle removes the old trap where a manifest-less site opened in a Safari tab. Because storage is separate, data written in the Safari tab before installing does **not** carry over to the Home Screen app (only login cookies since 17.2). Onboarding should push install before the user creates notes.

### Gaps
- Whether Chrome for iOS/iPadOS currently offers "Add to Home Screen" as a web app: not confirmed.

## 7. Wrapped apps (Capacitor / Tauri on iOS)

### Takeaway
Wrapping gives real sandbox file I/O, security-scoped Files access, native HTTP, and the option to drop to Swift for PencilKit/`UIPencilInteraction`. It still renders ink in WKWebView unless the canvas is native, so input latency matches Safari's. It requires an Apple Developer account, signing, provisioning and App Store review.

### Cited Findings
- Tauri iOS: App Store distribution needs a bundle ID registered in App Store Connect, a signing certificate and a provisioning profile. Xcode automatic signing is recommended. Build with `tauri ios build --export-method app-store-connect` and upload with `xcrun altool`, which needs an App Store Connect API key — [Tauri iOS Code Signing](https://v2.tauri.app/distribute/sign/ios/), [Tauri App Store](https://v2.tauri.app/distribute/app-store/)
- Files-app access in Tauri iOS via the community `tauri-plugin-ios-bookmark` (UIDocumentPickerViewController + security-scoped bookmarks) — [docs.rs](https://docs.rs/crate/tauri-plugin-ios-bookmark/0.1.2/source/README.md)
- WKWebView in a non-browser app gets the "other apps" quota: origin 15% / overall 20% of disk — [WebKit Storage Policy](https://webkit.org/blog/14403/updates-to-storage-policy/)
- Safari 26.0 adds local/session storage restoration APIs for WKWebView — [WebKit Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/)

### Inferences
- For Papery, the wrap's main win on iPad is **storage safety + Files integration**, not input quality. A hybrid (native PencilKit canvas view in a Capacitor/Tauri shell) is possible but mixes two UI stacks.

### Gaps
- No sources found for Capacitor/Tauri PencilKit or `UIPencilInteraction` (double-tap/squeeze) plugins. No sources on Capacitor's iOS file/HTTP plugins in this research (`@capacitor/filesystem`, CapacitorHttp exist per general knowledge, unverified here).
- App Store review stance on thin web wrappers (Guideline 4.2 "minimum functionality"): not researched.

## 8. Desktop: PWA vs Tauri/Electron

### Takeaway
Chromium (Chrome/Edge) desktop PWAs install and get the File System Access API. Safari on macOS Sonoma+ has "Add to Dock" web apps with the same storage quotas as the browser, but no FS Access. Firefox desktop still has no shipped PWA install; a Windows-only "web apps" prototype was in progress in 2025. Tauri bundles are far smaller than Electron. Both need code signing and notarization.

### Cited Findings
- File System Access API (`showOpenFilePicker`, etc.) is available in most Chromium browsers — [Chrome for Developers](https://developer.chrome.com/articles/file-system-access/)
- macOS: websites added to the Dock always open as web apps. Dock web apps get the same quota as the browser — [WebKit Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/), [WebKit Storage Policy](https://webkit.org/blog/14403/updates-to-storage-policy/)
- Firefox: Mozilla's PM said earlier PWA user testing "showed confusion and lack of perceived value". A new prototype would start Windows-only, framed as "web apps" / single-site browsers on the taskbar. Last thread update seen Aug 21, 2025 — [Mozilla Connect](https://connect.mozilla.org/t5/discussions/how-can-firefox-create-the-best-support-for-web-apps-on-the/m-p/101199) *(forum, not release notes)*
- Bundle size (developer/vendor benchmarks, treat as indicative): Tauri 8.6 MB vs Electron 244 MB for a demo app — [Hopp / DEV](https://dev.to/gethopp/tauri-vs-electron-performance-bundle-size-and-the-real-trade-offs-1el4); macOS .dmg 18 MB (Tabularis, Tauri) vs 290 MB (Beekeeper Studio, Electron). *(Attribution to this exact URL came from a search summary and was not fetched, so verify it)* — [DEV](https://dev.to/devtoolpicks/tauri-vs-electron-for-indie-hackers-in-2026-honest-comparison-o0e); July 2026 macOS comparison: Tauri 57 MB, Electron 323 MB — [Better Stack](https://betterstack.com/community/guides/scaling-nodejs/tauri-vs-electron-vs-deno-vs-electrobun/). Tauri uses the system WebView (WKWebView on macOS, WebView2 on Windows) and does not bundle Chromium or Node — same sources

### Inferences
- A single PWA covers Chrome/Edge desktop well (install plus real files). On macOS Safari Dock apps and Firefox it runs with the iPad-style file limits.
- Tauri on macOS uses WKWebView, so it has the same engine as iPad, which is good for consistency. On Windows it uses WebView2 (Chromium).

### Gaps
- Signing costs not verified in this research: Apple Developer Program fee (widely known as US$99/yr, needed for both iOS distribution and macOS notarization), Windows code-signing options (OV/EV certs, Microsoft's Azure Trusted Signing/Artifact Signing pricing) and SmartScreen reputation behaviour. Check against Apple/Microsoft pages before quoting figures.
- Safari macOS "Add to Dock" requires Sonoma (Safari 17) — general knowledge, not re-cited here.
