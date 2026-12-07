# GoodNotes as a reference model: platforms, architecture, distribution, storage, sync, pricing

Research date: 2026-11-22. Source dates are given inline. Anything older than 2025 is marked **[older]**.

## Which platforms does GoodNotes ship on today, and through which channels?

### Takeaway
GoodNotes ships on iPad, iPhone and Mac through the App Store as native Apple apps, which use the Swift codebase directly. It also ships on Android (Google Play and Galaxy Store), Windows (Microsoft Store) and the web (web.goodnotes.com). Those three are all one PWA, packaged differently for each store. The Android, Windows and web versions launched in roughly August/September 2023 and have since left beta.

### Cited Findings
- GoodNotes started as an iPad app in 2011. Today it is on iOS, Android and Windows, and it has more than 25M monthly active users (21M in 2023) — [TechCrunch, 2025-09-23](https://techcrunch.com/2025/09/23/goodnotes-collaborative-docs-and-ai-assitant-to-cater-to-professional-users/)
- The cross-platform launch (Android, Windows, Web) happened "a few weeks" before 2023-09-20, ending 12 years as an iPad-only product **[older]** — [GoodNotes blog, Behind the Scenes](https://www.goodnotes.com/blog/behind-the-scenes-cross-platform)
- Android is distributed via Google Play and the Galaxy Store, Windows via the Microsoft Store, and web via web.goodnotes.com in a supported browser. The Android/Windows/Web versions are "officially out of beta" — [GoodNotes blog, cross-platform](https://www.goodnotes.com/blog/goodnotes-android-windows-web); [Microsoft Store listing](https://apps.microsoft.com/detail/9n92mc09db30?hl=en-US); [goodnotes.com/web](https://goodnotes.com/web)
- On Windows, GoodNotes support has told users to open web.goodnotes.com in Microsoft Edge and install it as an app ("don't use Chrome or other browser"). This text comes from a search snippet of the support FAQ, which returned 403 to direct fetch — [Support FAQ (snippet)](https://support.goodnotes.com/hc/en-us/articles/7378735557519-Goodnotes-for-Android-Windows-and-Web-general-FAQs)
- The PWA is wrapped as a native Windows binary with **PWABuilder** for the Microsoft Store, and shipped on Android as a **Trusted Web Activity (TWA)** in Google Play. The planned rollout order was Chrome, then Windows, then Android, then others such as Linux — [web.dev case study](https://web.dev/case-studies/goodnotes)
- In late 2025 the "next-generation" GoodNotes (Text Documents, AI, real-time collaboration), which had debuted on Apple, reached Android, Windows and Web. Toolbar customisation is still Apple-only, with a 2026 rollout planned — [GoodNotes blog, Oct-Dec 2025 updates, published 2026-01-09](https://goodnotes.com/blog/features-fixes-updates-december-2025)
- A user feedback thread is titled "Goodnotes Windows app suddenly uses web?" — [feedback.goodnotes.com](https://feedback.goodnotes.com/forums/950440-improve-goodnotes-for-android-windows-and-web/suggestions/50128215-goodnotes-windows-app-suddenly-uses-web) (thread contents not fetched)
- GoodNotes is rolling out an "updated Goodnotes experience on Windows through the Microsoft Store" that includes a "Data health check" — [GoodNotes support (search snippet)](https://support.goodnotes.com/hc/en-us/articles/15167507410703)

### Inferences
- GoodNotes has no Linux app. Linux users can use the browser PWA. It was listed as a later target in the web.dev rollout diagram.
- Apple platforms get the native app. Every non-Apple platform gets the same web build. GoodNotes treats store presence on Windows and Android as a packaging step (PWABuilder or TWA), not a separate codebase.

### Gaps
- I could not confirm what changed in the "refreshed" Windows app (2025/2026), for example whether it is still a PWABuilder wrapper or something else. The support page returned 403.
- No exact launch dates for each store.

## Tech stack: Swift to WebAssembly (SwiftWasm) for web, Windows and Android

### Takeaway
**Confirmed by GoodNotes engineers.** The non-Apple apps run the shared Swift codebase compiled to WebAssembly in the browser engine. The UI around it is web code: React and TypeScript, according to the web.dev study. A custom renderer draws ink with Metal on iOS and WebGL on the web. The main costs GoodNotes reported are:
- a large Wasm download (about 40-50 MB raw, about 12 MB with Brotli)
- the JavaScript main thread blocking work
- a slow JS-Swift bridge
- rewriting I/O and UI per platform
- difficulty hiring people who know both Swift and the web

### Cited Findings
- **swift.org post (2026-06-01, Yuta Saito, GoodNotes engineer):**
  - Web work began in 2021. The team needed more than 60 FPS real-time ink rendering. They rejected JS, Flutter and Kotlin Multiplatform because each meant rewriting the rendering engine.
  - They used SwiftWasm, prototyping a handwriting component first.
  - The rendering engine is custom, on low-level graphics APIs: Metal on iOS and WebGL on the web, with most rendering logic shared.
  - Shared Swift packages hold document modelling, handwriting recognition and indexing. Tool and gesture view models are also shared.
  - The web codebase is 2.2M lines of Swift. 1.47M lines are shared, which is 66% of the web app and 34% of the iOS app.
  - The Wasm binary is about 50 MB, or about 12 MB with Brotli. It is cached by a Service Worker.
  - Source: [swift.org blog](https://swift.org/blog/bringing-goodnotes-to-web-with-swift/)
- **Trade-offs in the same swift.org post:**
  - libdispatch is unavailable, so the code moved to Swift Concurrency.
  - `Int` is 32-bit on wasm32, so the team had to switch to `Int64` in places.
  - I/O is behind dependency injection.
  - Multithreading needs Cross-Origin Isolation for SharedArrayBuffer. WASI threads and Web Workers are used, with custom actor executors pinning actors to workers.
  - Handwriting recognition and indexing run off the main thread. This gave more than 2x better INP.
  - Xcode does not support Wasm, so the team uses SourceKit-LSP. They built Chrome DevTools DWARF debugging and a `wasm-memprof` tool.
  - Wasm has been an official Swift platform since Swift 6.2, and GoodNotes upstreamed its changes.
  - Source: [swift.org blog](https://swift.org/blog/bringing-goodnotes-to-web-with-swift/)
- **web.dev case study (Pedro Gómez and Thomas Steiner; undated, internal evidence points to about 2023) [likely older]:**
  - Business logic runs in Wasm: rendering pipeline, sync, CRDT conflict resolution and view models.
  - Views, API clients and database access were rewritten in TypeScript. The UI uses React and webpack.
  - The document UI moved from DOM to a full-screen canvas for performance on low-end devices.
  - JavaScriptKit was slower than exported/imported Wasm functions on hot paths.
  - NSAttributedString/RTF does not work in SwiftWasm, so the team wrote a tree-sitter RTF parser and converted RTF to and from HTML.
  - They evaluated Tokamak (SwiftUI on Wasm) and found it immature. RxSwift was replaced by OpenCombine and async/await.
  - First load downloads about 40 MB.
  - Read-only mode took about 6 months to build. First editing features and the document list took about 9 more months.
  - In hindsight they would have used Web Workers and OffscreenCanvas, run all Wasm in workers, and used the Cache API and service workers earlier.
  - Source: [web.dev](https://web.dev/case-studies/goodnotes)
- **Conflicting figures:** web.dev says "over 100,000 lines" of Swift were reused, while swift.org (2026) says 1.47M shared lines. web.dev describes canvas rendering, while swift.org says WebGL. The likely explanation is that the codebase grew between the two articles; the 2026 swift.org figures are the more current ones — [web.dev](https://web.dev/case-studies/goodnotes) vs [swift.org](https://swift.org/blog/bringing-goodnotes-to-web-with-swift/)
- **Team (2023) [older]:** more than 15 people across Europe and Asia. Experienced engineers for this stack were scarce. "Reusing Swift logic created technical complexity, platform support issues, and performance problems." Offline support and PDF links were still "in progress" at launch — [GoodNotes blog, 2023-09-20](https://www.goodnotes.com/blog/behind-the-scenes-cross-platform)

### Inferences
- **Stylus on web:** neither engineering post describes how stylus input is handled. The likely mechanism is Pointer Events, which would give pressure and tilt from the browser, but that is unconfirmed. GoodNotes only claims that pressure sensitivity is "consistent across platforms".
- This architecture only paid off because GoodNotes had a huge existing Swift codebase. A greenfield project does not have that asset.

### Gaps
- No published input-latency or frame-time numbers for web, Windows or Android pen input. The only figure is the >60 FPS target and a 2x INP gain.
- No information on the web storage layer beyond IndexedDB. OPFS is not mentioned.

## Ink engine on iPad: PencilKit or a custom renderer? Latency claims

### Takeaway
GoodNotes uses a **custom renderer**, Metal-based on iOS per the 2026 swift.org post, and shares it with the web/WebGL build. I found no official latency claims. Users keep complaining about pen-to-ink lag and asking GoodNotes to adopt Apple's stroke prediction.

### Cited Findings
- The rendering engine is custom and "built on low-level graphics APIs", using Metal on iOS and WebGL on web. Sharing it keeps ink identical across iPad and web — [swift.org, 2026-06-01](https://swift.org/blog/bringing-goodnotes-to-web-with-swift/)
- Apple's guidance is that low latency comes from Metal rendering optimisations, touch prediction and mid-frame event processing. Apps that do not use PencilKit should implement custom low-latency drawing — [WWDC19 session 221](https://developer.apple.com/videos/play/wwdc2019/221); [Apple Pencil docs](https://developer.apple.com/documentation/updates/applepencil.md)
- **User latency reports:**
  - One user reports about half a second of lag on an iPad Pro M4 with Pencil Pro, running "Goodnotes 7". This is a user claim, unverified — [feedback: latency](https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes-apple/suggestions/50572392-apple-pencil-latency-needs-to-be-reduced)
  - Another user asks GoodNotes to "Implement Apple's Stroke Prediction", saying there is no gap in Apple Notes — [feedback: stroke prediction](https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes/suggestions/49583585-implement-apple-s-stroke-prediction-for-best-penci)
  - One user speculates that GoodNotes 6 wraps PencilKit. That contradicts the swift.org post, so it is unverified.

### Inferences
- A custom renderer gives cross-platform ink parity, but it gives up the latency tuning Apple builds into PencilKit unless the app adds prediction itself. That trade-off shows up directly in user complaints.

### Gaps
- No official GoodNotes latency figures.
- Unconfirmed whether GoodNotes uses `UITouch` predicted touches.

## Storage: where notebooks live, the file format, exports, direct file access

### Takeaway
On Apple devices, notebooks live in the app's private local storage. Sync is optional, through iCloud (CloudKit) or GoodNotes Cloud. On Android, Windows and Web, notebooks live in GoodNotes Cloud, cached locally. The `.goodnotes` format is proprietary and undocumented, and users can only reach it through export or backup. Users cannot browse a folder of notebooks in Files or Finder.

### Cited Findings
- **Storage on Apple [older, 2021]:** notes are stored on the iPad. iCloud sync uses Apple's **CloudKit**, adopted with GoodNotes 5. Auto-backup copies notes to Dropbox, Google Drive or OneDrive and replaces the copy on every edit. A manual backup exports the whole library as a .zip. There is a Trash bin that is never auto-emptied — [GoodNotes blog, 2021-01-13](https://www.goodnotes.com/blog/how-goodnotes-keep-your-digital-notes-safe)
- **Storage on Android/Windows/Web:**
  - "your notebooks are stored in Goodnotes Cloud" and sync when you sign in with the same account and are online.
  - There is no full manual library backup on these platforms.
  - Source: GoodNotes support (search snippet; the page returned 403) — [Support FAQ](https://support.goodnotes.com/hc/en-us/articles/7378735557519-Goodnotes-for-Android-Windows-and-Web-general-FAQs)
- **Export formats:**
  - `.goodnotes`, editable or flattened PDF, and images. The format list comes from a third-party guide — [UPDF](https://updf.com/create-pdf/goodnotes-to-pdf/?amp=1)
  - A manual backup is a .zip of `.goodnotes` files, "only meant to be re-imported to Goodnotes". It can be unzipped to import individual files — [GoodNotes support](https://support.goodnotes.com/hc/en-us/articles/4819546709007)
- **Format openness:**
  - Users have filed an "Open Data Format for GoodNotes" request — [feedback](https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes-apple/suggestions/40953457-open-data-format-for-goodnotes)
  - A 2018 support reply said backup files "can only be opened by GoodNotes for iOS or GoodNotes for Mac" **[older]** — [snippet](https://snippets.cacher.io/snippet/17ab30863e5ee946d1f4)
- **Free plan:** exports are watermarked — [GoodNotes pricing](https://www.goodnotes.com/pricing)
- **Corruption:** "Attachment not found" or "ZipError" usually means a corrupted document, often because the app was deleted during iCloud syncing. GoodNotes' advice is to export to PDF and re-import, which loses editable annotations — [GoodNotes support (search snippet)](https://support.goodnotes.com/hc/en-us/articles/7353742233359)

### Inferences
- GoodNotes' lock-in comes mainly from the proprietary format plus storage inside the app, not from the price. An open, documented format with plain files on disk is the clearest point of difference for Papery.

### Gaps
- I found no reverse-engineered public spec of the `.goodnotes` internal structure. One user claims the files are encrypted binary; that is unverified.
- No information on where GoodNotes Cloud is hosted, or whether data is encrypted at rest or end-to-end.

## Sync: iCloud vs GoodNotes Cloud, how cross-platform works, offline behaviour, complaints and data loss

### Takeaway
There are two separate sync systems:
- **iCloud (CloudKit):** Apple devices only.
- **GoodNotes Cloud:** account-based and cross-platform, with CRDT conflict resolution. Since September 2025 it requires the **Pro** plan ($35.99/yr).

A library can only use one of the two, and switching between them is restricted. Offline on non-Apple platforms arrived late and is partial. Users keep reporting iCloud sync failures and lost pages. GoodNotes' own support says sync is not a backup.

### Cited Findings
- **iCloud Sync:**
  - Works only between Apple devices on the same Apple Account — [Support: iCloud sync](https://support.goodnotes.com/hc/en-us/articles/7353726793999-Sync-Goodnotes-between-iPhone-iPad-and-Mac-with-iCloud)
  - "iCloud Sync... is not a separate backup" — [Support: troubleshoot iCloud](https://support.goodnotes.com/hc/en-us/articles/7352796404495-Troubleshoot-iCloud-Sync-issues-in-Goodnotes)
- **GoodNotes Cloud:**
  - Syncs the library across Apple, Android, Windows and Web devices on the same GoodNotes account. Pro includes it and Essential does not. Essential bought after 2025-09-23 needs an upgrade to Pro.
  - Switching back to iCloud temporarily blocks switching to GoodNotes Cloud again.
  - A "Goodnotes Cloud Sync Disabled" alert appears if the device also holds iCloud-synced documents.
  - Source: support pages and feedback threads (search snippets; direct fetch returned 403) — [Support: Goodnotes Cloud](https://support.goodnotes.com/hc/en-us/articles/10277366719759-Sync-your-Goodnotes-library-across-all-platforms-with-Goodnotes-Cloud); [feedback: Essential cloud](https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes-apple/suggestions/50712881-fix-cloud-storage-on-essential-plan)
  - The pricing page lists "Goodnotes Cloud library sync across Apple and non-Apple devices" for Pro and Teams only. The one-time "Special Edition" is "Not eligible for Goodnotes Cloud" — [GoodNotes pricing](https://www.goodnotes.com/pricing)
- **Sync mechanism:** business logic includes "sync, CRDT conflict resolution". Collaboration uses CRDTs so concurrent edits merge without conflicts — [web.dev](https://web.dev/case-studies/goodnotes)
- **Offline on non-Apple platforms:**
  - At the 2023 launch, offline support was "in progress" **[older]** — [GoodNotes blog 2023](https://www.goodnotes.com/blog/behind-the-scenes-cross-platform)
  - The web app uses service workers and IndexedDB for offline editing — [web.dev](https://web.dev/case-studies/goodnotes)
  - The current offline FAQ says you can edit all pages only if the document was fully preloaded before going offline. Export and custom stickers are unavailable offline (search snippet) — [Support: offline](https://support.goodnotes.com/hc/en-us/articles/8643088459791)
  - Users filed long-running requests "Make Windows version usable offline" and "Ability to work on notebooks Offline" — [feedback 1](https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes/suggestions/47443883-make-windows-version-usable-offline); [feedback 2](https://feedback.goodnotes.com/forums/950440-improve-goodnotes-for-android-windows-web/suggestions/46173427-ability-to-work-on-notebooks-offline?page=3)
- **Windows refresh (2025/26):** after the update, "a small number of users may temporarily see an empty library or missing recent notebooks". GoodNotes calls this a "sync and storage transition" issue and says notes are still on the device. The fix is a "Data health check" in Account Settings (search snippet) — [Support](https://support.goodnotes.com/hc/en-us/articles/15167507410703)
- **Data loss and sync complaints:**
  - Feedback threads include "Urgent – Missing Pages After iCloud Sync" (most pages missing even after reinstall) and long-running "Fix iCloud Sync" and "repair the broken icloud synch" threads — [missing pages](https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes-apple/suggestions/49736933-urgent-missing-pages-after-icloud-sync); [Fix iCloud Sync](https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes-apple/suggestions/17270900-fix-icloud-sync?page=3); [broken iCloud](https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes/suggestions/18403555-repair-the-broken-icloud-synch-and-add-other-cloud)
  - On Apple Discussions, a user reports a file "suddenly deleted... after syncing with iCloud" — [Apple Discussions](https://discussions.apple.com/thread/254868398)
  - Official guidance on reinstalling: deleting the app removes local copies. Without iCloud, GoodNotes Cloud, Auto Backup or a device backup, "Goodnotes Support cannot retrieve the lost notes". A large library can take hours to download on a new device — [Support: reinstall](https://support.goodnotes.com/hc/en-us/articles/11044487961231)
- **iOS to Windows/Android sync:** users filed requests asking for it, and for third-party cloud (OneDrive/iCloud) sync across platforms. This shows cross-platform sync was missing or paywalled for a long time — [feedback](https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes-apple/suggestions/50604764-sync-between-ios-and-windows-android); [feedback OneDrive](https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes/suggestions/46239067-goodnotes-on-windows-should-be-able-to-icloud-sync)

### Inferences
- The split into two sync systems is a major source of confusion and of data-at-risk support cases: mixed-mode alerts, restricted switching, a storage transition on Windows.
- Making cross-platform sync a Pro feature turns sync into the paywall. A free app removes that whole category of grievance.
- Users want sync through their own cloud (OneDrive, Google Drive, iCloud Drive) rather than a vendor cloud. Folder-based sync on files the user owns matches that demand.

### Gaps
- No publicly documented major outage or mass data-loss incident. The complaints are individual reports.
- The GoodNotes Cloud support page could not be fetched in full (403), so quotas and exact offline semantics come from snippets only.

## Pricing history: GoodNotes 5 one-time, GoodNotes 6 freemium/subscription, the 2025 plans, free tier, students, backlash

### Takeaway
Pricing went through three stages:
1. **GoodNotes 5:** a one-time purchase, Apple only.
2. **GoodNotes 6 (August 2023):** free with 3 notebooks, plus $9.99/yr or $29.99 one-time (US).
3. **September 2025 plans:** free with 3 files, Essential $11.99/yr, Pro $35.99/yr (needed for cross-platform cloud sync), AI Pass +$9.99-10/mo, a one-time Apple-only "Special Edition" with no cloud, and Teams at $120 per seat per year.

The GoodNotes 6 move caused significant backlash: a small upgrade discount, a forced in-place upgrade, family sharing removed, and a Change.org petition.

### Cited Findings
- **GoodNotes 6 launch [older, 2023]:**
  - Free for up to 3 notebooks; $9.99/yr or $29.99 one-time (US).
  - GoodNotes 5 users with more than 3 notebooks on the free plan can view but not edit or add.
  - "you won't have to pay to continue using GoodNotes 5" features.
  - Source: [GoodNotes blog: Introducing Goodnotes 6](https://www.goodnotes.com/blog/introducing-goodnotes-6); [MacRumors 2023-08-09](https://macrumors.com/2023/08/09/goodnotes-6-ai-powered-handwriting-spellcheck)
- **GoodNotes 5 upgrade discount [older, 2023]:** first-year subscription discount of 100% for purchases between 2023-07-01 and 2023-08-08, 50% for 2023-01-01 to 06-30, and 25% before 2023 — [Malay Mail 2023-08-24](https://www.malaymail.com/news/tech-gadgets/2023/08/24/is-it-all-good-with-the-updated-goodnotes-6/87000); [GoodNotes support](https://support.goodnotes.com/hc/en-us/articles/7631942776847)
- **Backlash [older, 2023-24]:**
  - A Change.org petition asks GoodNotes to "honour the 'license' we paid for" — [Change.org](https://www.change.org/p/restore-goodnotes-6-and-allow-license-holders-to-choose-which-version-works-for-them)
  - Feedback threads: "legacy access for gn5 users who already paid", "bad upgrade of GOODNOTES", and refund requests after downgrading — [feedback](https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes/suggestions/47078848-legacy-access-for-gn5-users-who-already-paid-for); [feedback](https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes/suggestions/47152939-bad-upgrade-of-goodnotes); [feedback](https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes/suggestions/47287373-refunds-after-downgrading-from-goodnotes-6-to-good)
  - Mac Power Users discussion of "new payment models" — [MPU forum](https://talk.macpowerusers.com/t/goodnotes-6-new-version-new-payment-models/34474)
  - Complaints include family sharing removed, paying again for features already bought, data loss during updates, and slow support. These come from an aggregated App Store review analysis, a secondary source — [Kimola report](https://kimola.com/reports/unlock-insights-goodnotes-6-customer-feedback-analysis-app-store-us-148345)
- **September 2025 plan overhaul:**
  - The numbered system was replaced: Essentials $11.99/yr, Pro $35.99/yr (collaboration, OneDrive/Calendar, meeting AI), AI Pass $10/mo, and a one-time $35.99 option for Apple only with no cloud sync or cross-platform — [TechCrunch 2025-09-23](https://techcrunch.com/2025/09/23/goodnotes-collaborative-docs-and-ai-assitant-to-cater-to-professional-users/)
- **Current pricing page (fetched 2026-11):**
  - Free: up to 3 files (notebooks, whiteboards and text docs combined), up to 3 folders, 20 minutes of audio, 5 AI uses per month, watermarked exports.
  - Essential: $11.99/yr, 7-day trial, unlimited, but no cross-platform cloud sync.
  - Pro: $35.99/yr, includes GoodNotes Cloud cross-device sync.
  - AI Pass: +$9.99/mo.
  - Special Edition: one-time, Apple only, price varies by region, no GoodNotes Cloud.
  - Education: free with Admin Console; platform sync iOS-only.
  - Teams: $120 per seat per year. Enterprise: custom pricing.
  - Source: [GoodNotes pricing](https://www.goodnotes.com/pricing)
  - Note: TechCrunch says one-time is $35.99. The pricing page says the price varies by region and does not list it.
- **App Store prices vary by region:** some listings show $28.99 one-time and $11.99/yr, or $23.99 one-time — [App Store US](https://apps.apple.com/us/app/goodnotes-6-ai-notes-docs/id1444383602?at=+&uo=4)
- **Third-party price figures:** one aggregator lists Essential at $9.99/yr, which conflicts with official sources — [FitGap](https://us.fitgap.com/products/goodnotes); the official $11.99 figure is used here.

### Inferences
- **Students:** I found no consumer student discount. The free "Education" offer is institution-managed through Admin Console.
- **Direction of travel:** GoodNotes is moving away from a paid-once handwriting app toward a recurring subscription built around AI and collaboration, with sync as the paywall. The free tier (3 files plus watermark) is a trial, not a usable free product.

### Gaps
- No official current figure for the one-time Special Edition price.
- No 2025-2026 press coverage found of backlash to the September 2025 restructuring, beyond feedback threads about Essential losing cloud sync.
- I did not fetch r/GoodNotes directly.

## What GoodNotes' choices suggest for a free, open-source, no-App-Store app (Papery)

### Takeaway
GoodNotes shows that one shared core plus web packaging (PWA, PWABuilder, TWA) can reach Windows, Android and ChromeOS with one codebase. Their pain points (proprietary format, two sync systems, sync behind a paywall, offline added late, pen latency) are exactly where a free, open, local-first app can stand out. One caveat: their iPad experience is native (Metal), and they reached non-Apple platforms through the web, not the other way round.

### Cited Findings
- PWA plus PWABuilder (Microsoft Store) and TWA (Play) let GoodNotes ship to stores without native apps per platform — [web.dev](https://web.dev/case-studies/goodnotes)
- Pen-heavy apps on the web need workers, OffscreenCanvas and few bridge crossings to avoid dropped frames — [web.dev](https://web.dev/case-studies/goodnotes); [swift.org](https://swift.org/blog/bringing-goodnotes-to-web-with-swift/)
- CRDTs were used for conflict-free merge of concurrent edits — [web.dev](https://web.dev/case-studies/goodnotes)
- Users repeatedly ask for an open data format and for third-party cloud sync — [feedback: open format](https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes-apple/suggestions/40953457-open-data-format-for-goodnotes); [feedback: OneDrive/iCloud cross-platform](https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes/suggestions/46239067-goodnotes-on-windows-should-be-able-to-icloud-sync)
- Users ask for Apple stroke prediction because GoodNotes' custom renderer feels laggier than Apple Notes (PencilKit) — [feedback](https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes/suggestions/49583585-implement-apple-s-stroke-prediction-for-best-penci)

### Inferences
1. **iPad without the App Store is the hard constraint.**
   - GoodNotes' non-Apple path (PWA) is also the only realistic no-App-Store path on iPad: a Safari "Add to Home Screen" PWA.
   - But GoodNotes itself never shipped the web build as its iPad experience; it uses native Metal there.
   - On iPad Safari, Papery would depend on WebKit's Pointer Events, which do report Apple Pencil pressure and tilt. It would get no PencilKit-level prediction or latency tuning unless it implements prediction itself, for example with `getPredictedEvents()` where supported.
   - Papery should measure latency on a real iPad early. This is a gap in this research, not something GoodNotes documents.
2. **Desktop:** a web-core app can be packaged as an installable PWA or a desktop wrapper. GoodNotes used PWABuilder for Windows. Linux costs nothing extra on the web route.
3. **Offline must be day one.** GoodNotes added offline late on the web and it is still partial ("preload first"). A local-first design (IndexedDB/OPFS, service worker cached app shell) avoids that.
4. **One sync model, on storage the user owns.**
   - GoodNotes' iCloud-vs-Cloud split and the Pro paywall cause confusion and support load.
   - For Papery, sync through user-provided folders or cloud, possibly with CRDT merge like GoodNotes, avoids running servers and avoids the lock-in complaints.
5. **An open, documented file format plus lossless PDF export** answers GoodNotes' most persistent trust complaints: the proprietary `.goodnotes` format, watermarked free exports, no full backup on Windows, Android and Web, and "sync is not a backup".
6. **Bundle weight matters.** GoodNotes' 12 MB Brotli Wasm (50 MB raw) shows the cost of compiling a large native codebase to the web. A lean web-native ink core is cheaper to load and cache.
7. **Pricing lesson:** the backlash centred on taking back what users had already paid for and on paywalling sync. A free open-source app should make clear that core features (unlimited notebooks, export, sync) will never be gated.

### Gaps
- I found no GoodNotes data on pen latency in iPad Safari or in PWA mode, because they do not ship the web build on iPad.
- No GoodNotes statement on why there is no Linux store build.
