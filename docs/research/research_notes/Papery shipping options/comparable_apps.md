# Comparable handwriting/notes/whiteboard apps: how they're built and distributed (reference models for Papery)

Date context: 2026-11-22. ~15 tool calls; primary sources were GitHub READMEs, App Store listings and official pricing pages. Many fetched pages carried no dates. Claims marked "(unverified)" are not backed by a fetched source.

## Quick comparison table

| App | License | Stack | Platforms | Distribution | Data format / storage | Sync | Stylus notes |
|---|---|---|---|---|---|---|---|
| Saber | GPL-3.0 | Dart/Flutter | Android, iOS, Linux, macOS, Windows | Play, F-Droid, **App Store (free)**, Flathub, AppImage, GitHub Releases (Win installer); no macOS channel listed | not stated in README (see Gaps) | Nextcloud (official server, any server, or self-hosted), dual-password encryption | compositing highlighter, inverted dark-mode ink |
| Rnote | GPL-3.0-or-later | Rust + GTK4 | Linux (Wayland), macOS, Windows | Flathub, winget, GitHub Releases (Win), third-party macOS bundle | `.rnote` = gzipped JSON, unstable format; exports SVG/PDF/Xopp/PNG/JPEG | none (autosave only) | pressure, configurable stylus buttons, libinput/libwacom |
| Xournal++ | GPL-2.0 | C++ + GTK3, Lua plugins | Linux, macOS, Windows 10; Android (stalled Flutter app) | GitHub Releases/AppImage, distro repos, Flathub, MS Store, winget, Scoop, F-Droid | `.xopp` = gzipped XML; PDF referenced, not embedded | none built in | pressure; Wacom/Huion/XP-Pen; button mapping |
| Stylus Labs Write | AGPL-3.0 | C/C++, SDL, nanovgXC | Windows, Mac, Linux, iOS, Android | App Store listing exists; others not stated | likely SVG (unconfirmed) | `syncscribble` folder, undocumented | Apple Pencil supported per listing |
| Sempere | GPL-3.0-or-later **with App Store exception** | not determined | iPad, iPhone, Mac; Linux CLI | App Store | exports PDF/PNG/Markdown | not determined | handwriting-first |
| Joplin | open source (license not confirmed on fetched page) | Electron + React Native | Win, macOS, Linux, Android, iOS | not listed on fetched pages | Markdown notes | Nextcloud, Dropbox, OneDrive, WebDAV, Joplin Cloud (paid); E2EE | drawing via js-draw "Freehand Drawing" plugin |
| Obsidian | proprietary, free for personal use | not fetched | not fetched | not fetched | local Markdown vault (unverified) | paid Obsidian Sync, $4/user/mo annual | no first-party ink |
| Excalidraw | open source (MIT, unverified) | web (React) | browser, installable PWA | web; Electron wrapper deprecated | `.excalidraw` JSON (unverified) | — | works in Safari, laggy in Orion |
| tldraw SDK | "tldraw license": free in dev, production needs a license key | React, @tldraw/sync on Cloudflare Durable Objects | browser | npm/web | `.tldr` / `.tldraw` | self-hostable @tldraw/sync | pressure-sensitive drawing |
| tldraw office | proprietary, "not open source" | not stated | macOS, Windows, Linux | office.tldraw.com, GitHub Releases, Homebrew | `.tldraw` file you save anywhere | none (no accounts/servers) | iPad not mentioned |
| Notability | proprietary, subscription plus legacy one-time | native Apple (unverified) | iOS/iPadOS, macOS only | App Store | proprietary (unverified) | iCloud (unverified) | built around Apple Pencil |
| Nebo (MyScript) | proprietary, free download plus paid upgrade (single source) | MyScript iink engine (unverified) | not verified | App Store and others (unverified) | proprietary | MyScript cloud (unverified) | handwriting recognition is the selling point |
| OneNote | proprietary, free app; M365 for extras | native | all major platforms (unverified) | stores (unverified) | Microsoft cloud (OneDrive) (unverified) | OneDrive | "less focused on pen" per one comparison |

## Which open-source handwriting apps exist on iPad, and how do they get there?

### Takeaway
Every open-source handwriting app found on iPad ships through the **regular App Store**, so a maintainer has to hold a paid Apple Developer membership ($99/yr). They are Saber (GPL-3.0), Stylus Labs Write (AGPL-3.0) and Sempere (GPL-3.0 with an App Store exception). No TestFlight-only or sideload-only open-source handwriting app was found. The only other way onto iPad is the browser: Excalidraw and tldraw.com, or Saber-style apps that are not PWAs. Xournal++ explicitly has no iOS app.

### Cited Findings
- Saber is free on the App Store and published by developer Adil Hanney — [App Store](https://apps.apple.com/us/app/saber/id1671523739)
- Saber README lists iOS distribution via the Apple App Store, alongside Play, F-Droid, Flathub, AppImage and a Windows installer — [Saber GitHub](https://github.com/saber-notes/saber)
- Publishing on the iOS App Store requires the Apple Developer Program at $99/year, and a lapsed membership can get apps removed — [lowcode.agency](https://www.lowcode.agency/blog/app-store-publishing-cost)
- A free Apple ID cannot distribute iOS apps: there is no App Store and no TestFlight, so nobody else can install the app — [flaviocopes.com](https://flaviocopes.com/apple-developer-free-vs-paid/); see also [Expo blog](https://expo.dev/blog/apple-developer-program-explained-free-vs-paid)
- Stylus Labs Write: the App Store listing calls it "an open-source application" with Apple Pencil support, PDF export and custom pens — [App Store](https://apps.apple.com/app/stylus-labs-write/id1498369428); the source is AGPL-3.0 and cross-platform (Windows, Mac, Linux, iOS, Android) — [GitHub styluslabs/Write](https://github.com/styluslabs/Write)
- Sempere is a handwriting notes app for iPad, iPhone and Mac, licensed GPL-3.0-or-later with an App Store exception, plus a Linux CLI and PDF/PNG/Markdown export — [AlternativeTo](https://alternativeto.net/software/sempere/about/) (aggregator; verify against its repo)
- Xournal++ mobile: a Flutter app was developed from mid-2020 to May 2021 and has stalled. It is on Android via F-Droid; the iOS app is not on the App Store, only buildable as an early preview; the web app is no longer available — [Xournal++ GitHub](https://github.com/xournalpp/xournalpp)
- Rnote has no iOS/iPad build mentioned (Linux/macOS/Windows only) — [Rnote GitHub](https://github.com/flxzt/rnote)
- Joplin is on iOS (Windows, macOS, Linux, Android, iOS) — [Joplin help](https://joplinapp.org/help/)
- An App Store reviewer called Saber "a little buggy" in 2025 — [App Store search result](https://apps.apple.com/us/app/saber/id1671523739) (single review, anecdotal)

### Inferences
- GPL apps in the App Store: Sempere's explicit "App Store exception" is how a GPL project addresses the known incompatibility between GPL terms and App Store DRM/usage rules. Saber and Write ship under plain GPL/AGPL, and as copyright holders they can do that, though it complicates accepting outside contributions. Papery should decide its license with this in mind (e.g. GPL + App Store exception, or MPL/MIT).
- If Papery won't pay Apple, its realistic iPad path is a web app or PWA in Safari. No open-source handwriting app was found that proves the "no paid account" model on native iPad.

### Gaps
- No source found on whether Saber's maintainer pays the $99/yr personally or from sponsorships. The pricing page mentions only server costs.
- Whether Saber or Write uses TestFlight for betas: not found.
- EU alternative app marketplaces and web distribution under the DMA were not researched (out of scope here, but relevant for sideloading on iPad).
- Sempere's repo, stack and storage were not fetched.

## How do the open-source ones distribute on desktop and Android?

### Takeaway
The standard set is GitHub Releases (installers/AppImage) plus Flathub for Linux and winget for Windows. Mature projects add the Microsoft Store, Scoop and distro repos (Xournal++). Android goes to F-Droid and/or Google Play (Saber does both). macOS is the weak spot: Rnote's macOS bundle is maintained by a third party, and Saber lists no macOS channel despite supporting the platform.

### Cited Findings
- Saber: Android via Google Play and F-Droid; Linux via Flathub and AppImage (a Snap dir exists, but no badge); Windows installer on GitHub Releases; no macOS channel listed; latest v1.38.0 (date not shown) — [Saber GitHub](https://github.com/saber-notes/saber)
- Rnote: Flathub, winget (`winget install flxzt.rnote`), Windows installer on GitHub Releases, third-party macOS bundle on GitLab; Homebrew not mentioned; X11 unsupported (Wayland only) — [Rnote GitHub](https://github.com/flxzt/rnote)
- Xournal++: GitHub Releases (AppImage plus nightly), Debian/Ubuntu repos plus PPAs, Fedora, openSUSE, Arch/AUR, Solus, Flathub, Microsoft Store, winget, Scoop; Android via F-Droid; Chrome OS via the Debian package in the Linux container — [Xournal++ GitHub](https://github.com/xournalpp/xournalpp)
- tldraw office (proprietary): macOS universal DMG, Windows x64/Arm64, Linux AppImage plus .deb; distributed from office.tldraw.com, GitHub Releases and Homebrew; checks for updates in-app — [tldraw-offline GitHub](https://github.com/tldraw/tldraw-offline)
- Excalidraw deprecated its Electron desktop wrapper in favour of the installable web version — [web.dev case study](https://web.dev/case-studies/deprecating-excalidraw-electron?hl=en)
- Translations: Saber and Rnote both use Weblate — [Saber GitHub](https://github.com/saber-notes/saber), [Rnote GitHub](https://github.com/flxzt/rnote)

### Inferences
- A Flutter app (Saber) reaches the most stores from a single codebase: iOS, Android, Windows, Linux and macOS. GTK apps (Rnote, Xournal++) can't reach iPad at all.
- macOS without paying Apple means unsigned/unnotarized builds: users see Gatekeeper warnings, and Homebrew casks partly work around that friction. This likely explains why the macOS channels above are thin (inference, not sourced).

### Gaps
- Joplin's and Obsidian's per-platform channels were not confirmed from fetched pages.
- Whether Saber's Windows build is in winget or the Microsoft Store: not mentioned in the README.

## Web-first apps (Excalidraw, tldraw): Apple Pencil in Safari, offline and PWA

### Takeaway
Excalidraw is a full installable PWA with offline support and works fine with Pencil in Safari. Other iPad browsers (Orion) lag, and iPadOS Scribble can drop strokes in web canvases. tldraw's SDK does pressure-sensitive drawing and detects pen input, but its offline product ("tldraw office") is proprietary and desktop-only, with no iPad version. iOS PWA offline support has had historical WebKit bugs.

### Cited Findings
- "Excalidraw is a full-fledged installable progressive web app with offline support" — [web.dev case study](https://web.dev/case-studies/deprecating-excalidraw-electron?hl=en)
- An Excalidraw user reports Pencil input is extremely slow in Orion on iPad, but "On Safari it works fine" — [Orion feedback](https://orionfeedback.org/d/11064-excalidraw-on-ipados-is-extremely-slow-with-apple-pencil)
- An unanswered Excalidraw iPad Pro discussion asks about Pencil support in browsers — [GitHub discussion #3808](https://github.com/excalidraw/excalidraw/discussions/3808)
- iPadOS Scribble dropped Pencil strokes in a web canvas, and disabling Scribble (Settings → Apple Pencil → Scribble → Off) fixed it — [DEV Community](https://dev.to/skyjinxx/ipados-scribble-interfering-with-apple-pencil-canvas-drawing-in-web-browsers-3ba7) (different app, same mechanism)
- Reading Pencil pressure in the browser via PointerEvent / getCoalescedEvents — [DEV Community](https://dev.to/sendotltd/reading-apple-pencil-pressure-in-the-browser-pointerevent-getcoalescedevents-and-the-2e23) (not fetched; title only)
- A 2021 WebKit bug reports offline PWAs broken on iOS/iPadOS; it was not confirmed resolved — [WebKit Bugzilla 228702](https://bugs.webkit.org/show_bug.cgi?id=228702) (old, flagged)
- tldraw detects coarse pointers via the `(any-pointer: coarse)` media query and `pointerType` on pointer down, so pen input also triggers coarse mode; text outlines are disabled on Safari for performance — [tldraw docs: environment](https://tldraw.dev/sdk-features/environment)
- tldraw SDK lists "pressure-sensitive drawing" and support for tablets; production use requires a license key (development is free); multiplayer via self-hostable `@tldraw/sync` on Cloudflare Durable Objects — [tldraw GitHub](https://github.com/tldraw/tldraw)
- tldraw office: "not open source. All rights reserved."; no accounts or servers; works offline; `.tldraw` files (legacy `.tldr` readable); iPad not mentioned — [tldraw-offline GitHub](https://github.com/tldraw/tldraw-offline)
- The Obsidian Excalidraw plugin has had iPad loading issues — [Obsidian forum](https://forum.obsidian.md/t/excalidraw-fails-to-load-on-ipad-generation-10/75405) (older, 2024)

### Inferences
- A Safari web app/PWA is a viable no-Apple-fee route for Pencil handwriting (Excalidraw proves it). Papery would need pointer-event pressure handling, `touch-action: none`, palm rejection by `pointerType === 'pen'`, and guidance about Scribble.
- tldraw's license (paid key for production) makes it unsuitable as an embedded engine for a free open-source app unless Papery takes a license. Treat it as a UX reference only.

### Gaps
- No 2025–2026 hands-on test of Pencil latency or pressure in Safari for Excalidraw or tldraw was found.
- Current state of iOS PWA storage eviction and offline reliability (e.g. 7-day storage cap for non-installed sites) was not verified in this pass.
- Excalidraw's license and file format were not fetched (believed MIT / `.excalidraw` JSON, unverified).

## Data handling: files vs database, local-first, user-owned sync

### Takeaway
The open-source desktop apps use **plain compressed files**: Xournal++ `.xopp` (gzipped XML) and Rnote `.rnote` (gzipped JSON). Neither has built-in sync; users bring their own folder sync. Saber syncs via **Nextcloud/WebDAV** (any server or self-hosted) with client-side encryption. Joplin offers the widest choice of user-owned sync targets plus E2EE. tldraw office and Obsidian are file/local-first, with sync as a separate paid product (Obsidian).

### Cited Findings
- Xournal++ `.xopp` is gzipped XML; PDFs are referenced, not embedded, so deleting the PDF loses the background; a new format with embedded attachments is in development — [Xournal++ GitHub](https://github.com/xournalpp/xournalpp)
- Rnote `.rnote` is gzipped JSON with an unstable format (breaking changes v0.2–v0.5; old Flatpak versions are used to open old files); sync is not mentioned, only autosave — [Rnote GitHub](https://github.com/flxzt/rnote)
- Saber syncs via the official Nextcloud server, another server or self-hosting; a dual-password system keeps notes private from the server operator — [Saber GitHub](https://github.com/saber-notes/saber)
- Joplin: Markdown notes, offline-first, sync to Nextcloud/Dropbox/OneDrive/Joplin Cloud with E2EE — [Joplin help](https://joplinapp.org/help/); WebDAV in repo topics — [Joplin GitHub](https://github.com/laurent22/joplin)
- Joplin drawing comes from a js-draw-based "Freehand Drawing" plugin (v4.3.0, updated 2026-01-15) — [Joplin plugin page](https://joplinapp.org/plugins/plugin/io.github.personalizedrefrigerator.js-draw/), [GitHub](https://github.com/personalizedrefrigerator/joplin-plugin-freehand-drawing)
- tldraw office saves `.tldraw` files where the user chooses and keeps automatic working copies for crash recovery — [tldraw-offline GitHub](https://github.com/tldraw/tldraw-offline)
- Obsidian Sync is a separate paid add-on, $4/user/month billed annually — [Obsidian pricing](https://obsidian.md/pricing)

### Inferences
- For Papery, "one notebook = one compressed file (JSON/XML plus assets)" is the established open-source pattern. It syncs with any folder (iCloud Drive / Dropbox / Syncthing / git) for free, with no server. Saber's Nextcloud/WebDAV approach is the precedent for built-in, user-owned sync.
- Rnote's breaking format changes are a warning: version the file format from day one.

### Gaps
- Saber's on-disk format was not stated in the README. Believed to be `.sbn2` (BSON-based), unverified.
- Notability, Nebo and OneNote formats and storage were not verified. Background knowledge only: Notability uses iCloud-synced proprietary `.note` bundles; Nebo has proprietary `.nebo` files and MyScript cloud sync; OneNote stores in OneDrive/SharePoint (.one).
- Whether Joplin's freehand plugin works in Joplin iOS was not confirmed.

## Business and funding models; covering Apple fees

### Takeaway
The open-source projects are donation-funded (GitHub Sponsors, Liberapay, PayPal, Patreon). The only real revenue lever is **paid hosted sync/storage**: Saber's sponsor-tier Nextcloud storage and Joplin Cloud. No source explicitly shows how any of them covers Apple's $99/yr. The proprietary references charge subscriptions (Notability), a one-time upgrade (Nebo) or bundle with M365 (OneNote).

### Cited Findings
- Saber funding: GitHub Sponsors, PayPal, plus paid extra storage on its Nextcloud — [Saber GitHub](https://github.com/saber-notes/saber)
- Saber storage tiers: free 5 GB; any sponsorship 10 GB; $5+/mo 50 GB; $7+/mo 100 GB; students get Standard free; upgrades handled manually by email with proof of sponsorship; "The app is free to use"; no mention of Apple fees — [Saber pricing.md](https://github.com/saber-notes/saber/blob/main/pricing.md)
- Rnote: Liberapay and GitHub Sponsors donations — [Rnote GitHub](https://github.com/flxzt/rnote)
- Joplin: donations (PayPal, GitHub Sponsors, Patreon, IBAN) plus paid Joplin Cloud — [Joplin help](https://joplinapp.org/help/), [Joplin GitHub](https://github.com/laurent22/joplin)
- tldraw: SDK free for development, production requires a license key; pricing at tldraw.dev/pricing (not fetched) — [tldraw GitHub](https://github.com/tldraw/tldraw)
- Obsidian: Sync $4/user/mo; Commercial license $50/user/yr; one-person orgs and education don't need it; the commercial license doesn't include Sync. Refund policy is contradictory between the pricing FAQ and the help page — [Obsidian pricing](https://obsidian.md/pricing), [Obsidian license help](https://obsidian.md/help/teams/license)
- Notability: one-time "Classic" purchase listed at $39.99 alongside monthly/yearly subscriptions; Apple-only — [XP-Pen comparison](https://www.xp-pen.com/blog/notability-vs-goodnotes.html); the App Store listing shows an annual auto-renewing subscription — [App Store](https://apps.apple.com/za/app/id360593530?l=en-gb)
- Nebo: free download with a paid upgrade rather than a subscription (single 2025 source, verify) — [positioniseverything](https://www.positioniseverything.net/nebo-pricing-reviews-2025/)
- OneNote: the app is free; Microsoft 365 at $6.99/mo for premium features — [ClickUp blog](https://clickup.com/blog/onenote-vs-notability/) (secondary source)

### Inferences
- A one-maintainer open-source app on the App Store (Saber) appears to absorb the $99/yr itself and fund servers via sponsor-tier storage. If Papery skips the App Store, it also skips that fee. A hosted sync tier would then be its only natural paid feature, and that is optional if sync stays user-owned (iCloud/Dropbox/WebDAV).

### Gaps
- No maintainer blog post or issue was found that discusses iOS distribution costs or how Apple fees are covered (Saber, Write or Sempere).
- Current Notability subscription prices, Nebo's exact upgrade price and OneNote's stylus feature set were not verified from primary sources.
- "Cinko" and Inkdrop alternatives: not found or not researched in the call budget.
