# Budget users and local-first data/sync/backup for Papery

Research date: 2026-11-22. 15 tool calls (searches plus one fetch, which failed). Most facts come from search-result summaries, not fetched pages, so check key numbers against the primary page before relying on them. Items marked **[prior knowledge, not verified this session]** were not confirmed by a search in this session.

## A1. What devices budget students use for handwritten notes

### Takeaway
The cheapest current pen tablets cost about $350-450 with the pen. The base iPad (A16) costs $449 after a June 2026 price rise, or about $400 on sale, plus a $79-99 Pencil. The Galaxy Tab S10 FE ships with an S Pen and was $349.99 on sale in Nov 2026. I found no survey data on which devices students actually use.

### Cited Findings
- The base 11" iPad (A16) supports Apple Pencil 1st gen and Apple Pencil USB-C only, not Pencil 2 or Pencil Pro. It has no Apple Intelligence. — [MacRumors iPad roundup](https://www.macrumors.com/roundup/ipad/)
- Apple raised the base iPad price to $449 in June 2026, citing memory costs. It was on sale for $400 in Aug 2026. Pre-hike deals listed $274-$349. — [MacRumors which iPad to buy](https://www.macrumors.com/guide/which-ipad-to-buy/); [Macworld deal](https://www.macworld.com/article/3210518/beat-the-recent-price-hike-with-50-off-the-a16-ipad.html); [MacRumors 2025 under $300](https://www.macrumors.com/2025/07/24/2025-ipad-discounts/)
- Pencil prices: Apple Pencil 1st gen is $99 and Apple Pencil USB-C is $79. Both are sold separately. — [MacRumors iPad roundup](https://www.macrumors.com/roundup/ipad/)
- Galaxy Tab S10 FE: it lists at $549.99 and was $349.99 on Amazon in Nov 2026 (lowest since Dec 2025). Launch price was $499.99 for the base model and $649.99 for the FE+. — [Android Authority, 2026-11-17](https://androidauthority.com/galaxy-tab-s10-fe-200-off-deal-3736170); [Android Headlines](https://www.androidheadlines.com/?p=1206713)
- The S10 FE ships with an S Pen in the box. The pen needs no Bluetooth or charging. The box has no charger, and the screen is LCD, not OLED. — [heise](https://heise.de/-10337022)
- Older iPads (9th/10th gen) still run modern Safari, so they remain a likely installed base for Papery **[prior knowledge, not verified this session]**: 9th gen (2021, Lightning, Pencil 1) and 10th gen (2022, USB-C, Pencil 1 via adapter or Pencil USB-C).

### Inferences
- Budget iPad users mostly have Pencil 1 or Pencil USB-C. Neither has pressure sensitivity on the USB-C model **[prior knowledge, not verified this session: the Pencil USB-C lacks pressure sensitivity]**. Papery's ink should look good without pressure data, for example by simulating width from speed.
- The cheapest Android option that comes with a pen is Samsung FE or S6 Lite class hardware. Samsung Notes is preinstalled there, so Papery's pitch on Android is cross-platform data and an open format, not just being free.
- A PWA or wrapped app would reach iPad, Samsung tablets, Windows 2-in-1s and Chromebooks with one codebase. Of these, iPad is where engine limits bite (see B2).

### Gaps
- No education-tech survey or market-share data found on which pen devices students use (iPad vs Samsung vs Windows 2-in-1 vs Chromebook).
- No current data found on Tab S6 Lite / S9 FE pricing, cheap Android tablets with USI pens, or Chromebooks with pens.
- Used/refurbished iPad price trends were not researched.

## A2. Free handwriting options today and where they fall short

### Takeaway
The big two are freemium with hard caps. GoodNotes allows 3 notebooks on the free tier and watermarks exports. Notability limits edits and cloud sync. Both have a history of subscription backlash. The free open-source options found are Saber (GPLv3, Nextcloud sync) and Xournal++ (desktop). The free tier is designed as a funnel, and paid plans are recurring.

### Cited Findings
- GoodNotes free tier: 3 notebooks, 3 text documents, 3 whiteboards, 100 MB storage, 5 MB import limit, watermarked exports, 20-min audio per notebook, no cross-platform sync. Notebooks over the limit become read-only after a downgrade. Paid plans start at $11.99/yr (Essential). One page cites Pro at $35.99/yr. GoodNotes' own pages are not fully consistent with each other. — [GoodNotes support](https://support.goodnotes.com/hc/en-us/articles/13808767840015) (403 on fetch; from search summary); [GoodNotes pricing](https://goodnotes.com/pricing); [GoodNotes AI info page](https://www.goodnotes.com/for-ai-assistants)
- GoodNotes describes its own free tier as functioning like "a perpetual trial". — [GoodNotes AI info page](https://www.goodnotes.com/for-ai-assistants)
- GoodNotes 6 launched (Aug 2023) at $9.99/yr or $29.99 one-time. One-time buyers complained that new features were withheld and that some were auto-enrolled into yearly plans. A change.org petition followed. The one-time purchase is now "Goodnotes Special Edition", available on the Apple App Store only. GoodNotes is retiring its Android & Windows yearly plan. — [Malay Mail 2023](https://www.malaymail.com/news/tech-gadgets/2023/08/24/is-it-all-good-with-the-updated-goodnotes-6/87000); [Apple Discussions](https://discussions.apple.com/thread/255753538); [change.org](https://www.change.org/p/restore-goodnotes-6-and-allow-license-holders-to-choose-which-version-works-for-them); [GoodNotes support](https://support.goodnotes.com/hc/en-us/articles/13808767840015)
- Notability went freemium in Nov 2021. Free users got limits on note edits and favourite brushes, and lost automatic iCloud/cloud sync. The plan cost $14.99/yr. Existing buyers were first told they'd keep their features for only one year. After an outcry (and claims this broke App Store guideline 3.1.2(a)), the developer granted lifetime access. — [9to5Mac](https://9to5mac.com/2021/11/01/notability-shifts-to-freemium-model/); [MacRumors](https://www.macrumors.com/2021/11/02/notability-users-frustrated-subscription-model/); [MacRumors reversal](https://www.macrumors.com/2021/11/03/notability-changes-subscription-strategy-outcry/)
- Ginger Labs' stated rationale (2021): "We want to make sure that people can't just use Notability and make it all the way through med school for free... That would leave us without a business." — [Fast Company](https://www.fastcompany.com/90691830/why-the-best-ipad-app-for-handwritten-notes-is-going-freemium)
- Saber: an open-source handwriting app (GPLv3) that syncs through Nextcloud. It works with the developer's default server or any unmodified Nextcloud, and encrypts end to end with a dual-password scheme. Losing the encryption password means notes can't be decrypted on other devices. — [Arch Wiki: Saber](https://wiki.archlinux.org/title/Saber); [Saber README](https://raw.githubusercontent.com/saber-notes/saber/main/README.md)
- Saber issue report: a user with many nested folders found zero-byte files on Nextcloud after syncing (reportedly an old-version bug; unresolved in the thread). — [Saber discussion #1074](https://www.github.com/saber-notes/saber/discussions/1074)
- GoodNotes itself publishes "best free note-taking apps for students 2026" content, which shows "free for students" is a contested marketing keyword. — [GoodNotes blog](https://www.goodnotes.com/blog/best-free-note-taking-apps-for-students-2026)

### Inferences
- The real gap is not "free", since free tiers exist. It is free without caps, without watermarks and without lock-in, plus cross-platform. GoodNotes' free tier blocks exactly these: notebook count, clean export and cross-platform sync.
- Both 2021 and 2023 show that users react strongly when paid features are taken away or a one-time purchase is changed. A stated promise of free forever, with an open format and no account, is a credible differentiator. The open format is the proof, because users can leave at any time.
- Saber is Papery's closest open-source competitor. Its weak spots are a dependence on Nextcloud and a password that can't be recovered. Papery could beat it with sync through a cloud folder the user already has.

### Gaps
- Not verified this session: Apple Notes/Freeform (free but Apple-only, export limits), OneNote (free, requires a Microsoft account, own format), Samsung Notes (Samsung-only), Xournal++ (desktop, .xopp), Nebo free tier, Noteshelf free tier, and web whiteboards. Researching these was planned but ran past the call budget.
- Current Notability free-tier limits (2025-2026) were not confirmed; the sources are from 2021.

## A3. What users value most (Reddit/forums)

### Takeaway
The forum evidence I found centres on one-time purchases and on losing features that were already paid for. I did not reach direct Reddit threads, so the ranking of values (offline, no account, PDF annotation, export, privacy) is unconfirmed.

### Cited Findings
- GoodNotes 6 one-time buyers said the newest features weren't available under their licence and asked for one-time purchase options. — [Apple Discussions](https://discussions.apple.com/thread/255753538); [GoodNotes feedback: one-time purchase](https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes/suggestions/47598179-one-time-purchase)
- A Lemmy user sought a replacement that is "not subscription based". — [Lemmy](https://lemmy.ndlug.org/post/725712/1808817)
- MacPowerUsers forum discussed GoodNotes 6's new payment models at length. — [MPU Talk](https://talk.macpowerusers.com/t/goodnotes-6-new-version-new-payment-models/34474)
- An analysis of GoodNotes 6 App Store reviews reports mixed reactions focused on the subscription model and functionality concerns. — [Kimola report](https://kimola.com/reports/unlock-insights-goodnotes-6-customer-feedback-analysis-app-store-us-148345)

### Inferences
- Users clearly care about payment model and trust (no rug-pulls). Offline use, PDF annotation and export are table stakes for this category, but that is inferred, not measured.

### Gaps
- No direct r/GoodNotes, r/notabilityapp, r/ipad, r/college or r/studytips threads were fetched. A follow-up pass with reddit.com searches is needed to rank values and pull quotes.

## B1. Local-first principles and how note apps apply them

### Takeaway
Ink & Switch's 2019 essay defines seven ideals: fast, multi-device, offline, collaboration, longevity, privacy and user ownership. Its core idea is that the local copy is primary and servers are optional. Its authors now say the seven ideals are not a precise definition, but they remain the usual checklist.

### Cited Findings
- Authors: Kleppmann, Wiggins, van Hardenberg, McGranaghan (April 2019). The seven ideals: no spinners, your work is not trapped on one device, the network is optional, seamless collaboration, the long now (longevity), security and privacy by default, you retain ultimate ownership. Local storage and local networks take priority over remote servers. — [Ink & Switch: Local-first software](https://inkandswitch.com/local-first/); [PDF](https://inkandswitch.com/essay/local-first/local-first.pdf); [Morning Paper summary](https://blog.acolyer.org/2019/11/20/local-first-software/)
- Wiggins has said the seven ideals "aren't really a good definition of what local-first is". — [PowerSync history post (2024)](https://powersync.com/blog/local-first-software-origins-and-evolution)
- 2026 overview of local-first web architecture. — [Smashing Magazine, May 2026](https://smashingmagazine.com/2026/05/architecture-local-first-web-development/)

### Inferences
- For Papery, the minimum viable version of local-first is: notes saved on the device, usable offline, stored in an open file format that can be exported. Sync to a cloud folder the user already owns would cover multi-device use. Collaboration is the one ideal Papery can skip at first.

### Gaps
- How Obsidian, Joplin and Logseq apply local-first was not researched this session. **[Prior knowledge, not verified this session]:** Obsidian stores a vault of plain Markdown files and offers paid Sync or third-party sync. Joplin has its own format and syncs E2EE to Dropbox, OneDrive, WebDAV/Nextcloud, S3 or Joplin Cloud, with JEX/Markdown export.

## B2. Sync without running your own servers, and what works from Safari Home Screen apps

### Takeaway
From the browser, OneDrive, Dropbox and Google Drive all support pure client-side OAuth (authorization code + PKCE) and CORS. They are the most practical sync targets without a server. Nextcloud/WebDAV usually fails on CORS unless the user installs a server-side plugin. On iPad Safari there is no folder picker (`showDirectoryPicker`), and Apple opposes adding one. Local storage must therefore be OPFS/IndexedDB plus `navigator.storage.persist()`, and iCloud Drive can't be used as a live sync folder from a web app.

### Cited Findings
- **OAuth best practice:** authorization code + PKCE is the recommended flow for browser apps. It is now published as RFC 10017 / BCP 212 (Aug 2026). — [RFC 10017](https://www.rfc-editor.org/rfc/rfc10017); [IETF draft](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-browser-based-apps.html)
- **Dropbox:** recommends PKCE for apps that can't keep a secret, naming pure-JS single-page apps as an example. Implicit flow is discouraged. The JS SDK ships a `pkce-browser` example. The code verifier must survive the redirect, so store it, for example in sessionStorage. — [Dropbox OAuth guide](https://developers.dropbox.com/oauth-guide); [Dropbox: PKCE what and why](https://dropbox.tech/developers/pkce--what-and-why-); [Dropbox forum](https://www.dropboxforum.com/t5/Dropbox-API-Support-Feedback/Is-there-a-PKCE-Example-for-a-quot-A-client-side-web-application/td-p/504550)
- **OneDrive:** the API supports CORS for single-page JS apps. Gotcha: don't call `/content` for downloads, because it 302-redirects and CORS preflight rejects the redirect. Use `@microsoft.graph.downloadUrl` instead. — [Microsoft Learn: Working with CORS](https://learn.microsoft.com/en-us/onedrive/developer/rest-api/concepts/working-with-cors)
- **Google Drive:** browser apps must register authorized JavaScript origins. Google Identity Services uses the code flow with PKCE. Common CORS failures in forum reports are origin/port mismatches and mixing an API key with a bearer token. — [Google OAuth for client-side web apps](https://developers.google.com/accounts/docs/OAuth2UserAgent); [Drive JS quickstart](https://developers.google.com/workspace/drive/api/quickstart/js?hl=de); [Latenode community (anecdotal)](https://community.latenode.com/t/browser-cors-issue-when-accessing-google-drive-api-using-google-identity-authentication/29948)
- **Nextcloud/WebDAV:** browser calls to `remote.php/dav` commonly fail because the preflight has no `Access-Control-Allow-Origin`. The usual fix is the Nextcloud "WebAppPassword" app, which injects CORS headers for WebDAV/CalDAV and the sharing API. Otherwise apps fall back to a proxy, which means a server. nginx CORS tweaks often don't help. — [Nextcloud forum](https://help.nextcloud.com/t/response-to-preflight-request-doesnt-pass-access-control-check-no-access-control-allow-origin-header-is-present-on-the-requested-resource/203860); [WebAppPassword app](https://apps.nextcloud.com/apps/webapppassword); [nextcloud/server #3131](https://github.com/nextcloud/server/issues/3131); [Nextcloud forum: JS webapp on another domain](https://help.nextcloud.com/t/accessing-files-with-a-js-webapp-hosted-on-another-domain-by-webdav-or-any-other-mean-is-it-possible/181932)
- **Local folder access on Safari:** `showDirectoryPicker` / `showOpenFilePicker` / `showSaveFilePicker` are unsupported in Safari desktop and iOS through 26.x. WebKit's position is "oppose" (security). — [caniuse showDirectoryPicker](https://caniuse.com/mdn-api_window_showdirectorypicker); [web-features explorer](https://web-platform-dx.github.io/web-features-explorer/features/file-system-access); [Apple dev forum](https://developer.apple.com/forums/thread/816515)
- **OPFS:** supported on Safari iOS 16.4 and later, including 26.x. — [caniuse OPFS](https://caniuse.com/wf-origin-private-file-system)
- **Safari storage eviction:** Safari caps script-writable storage (IndexedDB, Cache, service workers) after 7 days without use. Home Screen web apps reportedly get their own days-of-use counter, and WebKit says only JS-written cookies are capped for them. Bug reports still describe data or logins lost after 7 days in installed apps. WebKit grants `navigator.storage.persist()` by heuristics such as "opened as a Home Screen web app". Since Safari 17, Home Screen apps get the same quota as in the browser. — [WebKit: Updates to Storage Policy](https://webkit.org/?p=14403); [web.dev storage](https://web.dev/articles/storage-for-the-web); [WebKit bug 237350](https://bugs.webkit.org/show_bug.cgi?id=237350); [WebKit bug 232302](https://bugs.webkit.org/show_bug.cgi?id=232302); [Apple forum: PWA persistence](https://developer.apple.com/forums/thread/710157); [MDN storage quotas](https://developer.mozilla.org/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)

### Inferences
- **On iPad as a Home Screen web app:** a workable stack is OPFS/IndexedDB as the primary store, with `persist()` requested on every launch. OneDrive, Dropbox and Google Drive sync over PKCE works there because it is plain fetch + OAuth redirect. The OAuth redirect inside a standalone Home Screen app needs testing on a real device. iCloud Drive is not reachable as a sync target from a web app. On iPad the only manual exchange with the Files app is `<input type=file>` import plus download/share-sheet export.
- **Wrapped app (Capacitor/Tauri/Electron):** native file access is available there, so the user could pick a folder in iCloud Drive, Dropbox, OneDrive or Syncthing and let the OS client sync it. This is how Obsidian-style folder sync works. It is the most robust option without a server, but it needs a native shell and, on iPad, App Store distribution.
- **Per-provider OAuth needs a registered client ID with each provider,** not a server. Google may require app verification for broad Drive scopes. The narrower `drive.file` or `drive.appdata` scope likely avoids heavy review **[prior knowledge, not verified this session]**.
- CRDTs (Automerge, Yjs) are only needed for real-time or concurrent edits of the same page. For a single user across a few devices, a simpler approach should work: one file per page, last-writer-wins, and keeping both copies on conflict. A CRDT can still be stored as files in the user's cloud folder, so no relay server is needed for async sync.

### Gaps
- Automerge/Yjs specifics (file-based sync, relay options, Automerge Repo storage adapters), git-based sync and WebRTC P2P were not researched this session.
- Google Drive `appDataFolder` behaviour and scope review requirements from the browser are unconfirmed.
- No confirmed info on whether Dropbox's API sends CORS headers for every endpoint. It works in practice via the official JS SDK, but no doc page was found.
- OAuth redirects in iOS standalone web apps: no source found on whether the flow returns to the Home Screen app or opens in Safari.

## B3. File formats for notes and ink

### Takeaway
Tools in this space use JSON documents (tldraw `.tldr`, Excalidraw `.excalidraw`) or app-specific archives (Saber `.sbn`/`.sbn2`, Xournal++ `.xopp`). I found no public spec for Saber's format. For longevity the strong pattern is an open, documented JSON stroke format plus a PDF export as the universal fallback.

### Cited Findings
- tldraw `.tldr` is JSON under the hood. tldraw also has a `getSnapshot` serialization API. — [tldraw persistence docs](https://tldraw.dev/docs/persistence); [tldraw-cli](https://npmjs.com/package/@kitschpatrol/tldraw-cli); [TLSerializedStore](https://tldraw.dev/reference/tlschema/TLSerializedStore)
- Excalidraw saves `.excalidraw` files as JSON (elements + appState) and uses the File System Access API where available. — [web.dev: Excalidraw and Fugu](https://web.dev/excalidraw-and-fugu/); [DeepWiki Excalidraw persistence](https://deepwiki.com/zsviczian/excalidraw/7.3-local-data-persistence) (third-party analysis)
- Saber added export to "SBN (Saber note format)" in v0.3.4. I found no public spec. — [Saber v0.3.4 release](https://newreleases.io/project/github/saber-notes/saber/release/v0.3.4)

### Inferences
- A good longevity setup for Papery would be one documented JSON stroke file per notebook or page (points, pressure, tool, colour), with imported PDFs stored as-is next to it, PDF export with ink flattened, and a schema version field from day one. Import from Xournal++ `.xopp` would be a migration bonus.

### Gaps
- Xournal++ `.xopp` structure: **[prior knowledge, not verified this session]** it is gzip-compressed XML. Not confirmed by a search.
- Saber `.sbn2` structure is undocumented in any source found.
- No source found on GoodNotes/Notability export fidelity (PDF only, proprietary `.goodnotes`/`.note`).

## B4. Backup practices

### Takeaway
The sources found show browser-storage-first apps (tldraw, Excalidraw) relying on the user exporting files, and synced apps (Saber) treating the sync target as the backup. Safari's eviction behaviour makes a strong case that browser storage alone is not a backup.

### Cited Findings
- tldraw: with `persistenceKey`, documents (and assets) are saved in IndexedDB on every change and synced across tabs. There is no backup beyond the browser, and durable copies come from exporting `.tldr`. — [tldraw persistence](https://tldraw.dev/sdk-features/persistence); [persistence-key example](https://tldraw.dev/examples/persistence-key)
- Excalidraw: scene data is kept in localStorage, and binary files and the library in IndexedDB. Durable copies come from saving `.excalidraw` to disk. — [DeepWiki](https://deepwiki.com/zsviczian/excalidraw/7.3-local-data-persistence); [web.dev](https://web.dev/excalidraw-and-fugu/)
- Saber's Nextcloud sync is described as also providing redundancy (backup) if a device fails. — [Arch Wiki: Saber](https://wiki.archlinux.org/title/Saber)
- Safari may evict script-written storage, and Home Screen app persistence is based on heuristics. — see the B2 sources ([WebKit storage policy](https://webkit.org/?p=14403))

### Inferences
- What Papery likely needs: (1) an "Export everything" action that produces a ZIP of open-format files plus PDFs, (2) an optional automatic backup that runs to a connected cloud provider on a schedule or when the app closes, keeping N dated versions, (3) a visible "last backed up" indicator, and (4) a nudge when the user has no backup and storage isn't persistent. On iPad web, automatic backup to a local folder is impossible (no folder picker), so a cloud provider or a manual download is the only route.

### Gaps
- Obsidian (File Recovery core plugin, Sync version history) and Joplin (Backup plugin, JEX export) were not researched this session. **[Prior knowledge, not verified this session]**: Obsidian has a core File Recovery plugin taking periodic snapshots. Joplin ships a Backup plugin creating periodic JEX/Markdown backups.
