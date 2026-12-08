# Papery build plan

*2026-11-22. Design reference: `design/` (the mockups stay as they are; the real app lives in `web/` and `server/`).*

## Layout

```
server/        Node backend, no framework (http, crypto, fs)
  tests/       node --test
web/           the real frontend, plain HTML/CSS/JS, no build step
  shared/      merge model, also imported by the server
design/        mockups, reference only
Dockerfile, docker-compose.yml, .nvmrc (Node 26 LTS)
```

## Data model: one rule for everything

Every document (each notebook, plus one "library" per user holding folders, notebook names, favourites and trash) is a set of **elements**. Each element is a bag of fields. A change is an **op**:

```json
{ "c": "client id", "n": 42, "t": "hybrid clock", "el": "element id", "set": { "field": "value" } }
```

- Each field is last-writer-wins by the hybrid clock `t`. Deleting means `set: { del: true }`, and undoing that means `del: false`.
- Merging two devices is then just "apply all ops", in any order, with the same result.
- `c` + `n` make every op unique, so the server ignores retries. A dropped connection can't create duplicates.
- Pages are elements too. Their order is a sortable `pos` string, so inserting a page never rewrites the others.

On disk, per user:

```
data/
  users.json, sessions.json
  users/<name>/
    docs/<docId>/log.jsonl       ops since the last snapshot, one per line
    docs/<docId>/snapshot.json   merged state, written when the log grows
    docs/<docId>/assets/<sha256> imported PDFs and images, content-addressed
    PDF/<folder>/<notebook>.pdf  readable mirror of the library tree (milestone 4)
```

Data is stored by ID, so renames are cheap. The `PDF/` tree uses real names, for rclone and Nextcloud.

## Milestones

**1. Server foundation (done)**
- HTTP server:
  - Static files, base path, trusted proxy.
  - Security headers, `/healthz`.
- Accounts:
  - scrypt passwords, sessions in httpOnly SameSite=Strict cookies.
  - Lockout after failed logins.
  - Optional TOTP 2FA with recovery codes.
- CLI: `papery user add | passwd | list | delete | 2fa-reset`.
- Docs API:
  - Push ops, pull since a sequence number, snapshots.
  - Asset upload and download, with a size limit.
- Login page in the Papery look, light and dark.
- Dockerfile and `docker-compose.yml`, tested with a real container.
- Tests for merge, storage, auth, TOTP vectors and the HTTP flow.

**2. Library (done)**
- Turn the library mockups into real pages backed by the library doc: folders, notebooks, recents, favourites, trash, search.
- English and German strings.
- Settings: password, 2FA, theme, accent.
- Duplicate notebooks (server copies the notebook's folder). Delete forever removes the notebook's files on the server.
- Drag & drop: notebooks and folders onto folders (list or sidebar) or "Library"; a PDF dropped from the computer becomes a notebook.
- The editor's home button goes back to the view the notebook was opened from (folder, search, Recents…), scrolled as before.

**3. Editor core (done)**
- Vector ink in page millimetres (`web/assets/ink.js`): ballpoint, fountain and calligraphy pens, marker, shape tool, hold-to-shape, area and stroke eraser.
- Pages with paper and colour, add (sheet or pull at the end), duplicate, delete; vertical and horizontal flow; zoom (pinch, ⌘/Ctrl, pill).
- Undo/redo for every change (`History` in `web/assets/notebook.js`), also after other devices' edits.
- Local-first: changes queue in IndexedDB at once; the full state is saved lazily (big notebooks), tabs merge.
- Lasso (freehand, rectangle): move, scale, copy/cut/paste (also between notebooks), duplicate, delete.
- Text boxes (fonts, colours, sizes), images (assets of the notebook).
- Files (images, scans, PDFs, covers) are named by their SHA-256 on the device (`web/assets/sha256.js` where the browser has no `crypto.subtle`, i.e. plain HTTP), kept in IndexedDB until uploaded, and sent before the notebook's changes, so they work offline like ink.
- A notebook deleted for good refuses further changes (410), so an old device can't bring it back.
- On dark paper, ink too dark to see (graphite, black, navy, dark custom colours) is drawn light in the same hue; the stored colour stays.

**4. PDF (done, see gaps)**
- Import with pdf.js (vendored, `web/vendor/pdfjs-4.10.38/`): a new notebook from a PDF (library), or all pages or a range into a notebook, before or after the current page or at the end. PDF pages render under the ink at screen resolution.
- Server PDFs with pdf-lib (`server/pdf.js`): paper, embedded PDF pages (stay vector), ink as vector paths from the editor's own geometry (`ink.js` `SvgPath`), images, text boxes in the editor's own fonts (static TrueType copies in `server/fonts/`, embedded as subsets with `@pdf-lib/fontkit`, fallbacks in turn: DejaVu Sans for Greek, Cyrillic and symbols, Droid Sans Fallback for Chinese, Japanese and Korean, Noto Emoji in black and white; prepared by `tools/fonts/prepare.py`). Imported pages keep their rotation and crop box.
- `PDF/` tree per user (`server/pdftree.js`): rebuilt `PAPERY_PDF_DELAY` s after a change, follows renames, moves, trash and deletes; safe file names on every OS; `pdf-index.json` outside the mirrored folder.
- Export sheet: whole notebook, this page or a range; PDF (server) or PNG/JPG (one page, rendered in the browser); paper on or off. Library: Export PDF per notebook.
- Viewing (reworked after iPad tests): zoom is a camera over pages laid out once at "fit" (100 % is the minimum), so pinching keeps the spot under the fingers exactly, live. Horizontal flow shows one page at a time with a swipe carousel. Zoomed in, the part on screen is drawn again at full resolution ("detail" canvases, PDF regions via pdf.js), so ink and slides stay sharp up to 500 %.
- Gaps: characters none of the fonts has (rare scripts) become "?" in server PDFs, and emoji are black and white there; Share only appears on HTTPS (the browser's share sheet needs it).

**5. Offline and several devices (done)**
- Live updates: one server-sent event stream per page (`GET /api/events`); a change pulls just that document on the account's other pages and devices. Streams re-check the login every 25 s; a slow poll stays as fallback.
- Service worker (`web/sw.js`, HTTPS and localhost only): app files network-first with the stored copy as fallback, precached from `app-files.json` (versioned, so new deployments are picked up); notebook assets cache-first (content-addressed); nothing else from the API is stored. Logging out drops the stored assets.
- The library keeps the 6 most recent notebooks on the device (pages into IndexedDB, files through the worker), also when they were last used elsewhere.
- Gap: on plain HTTP (like the LAN test address) there is no service worker, so the app needs the server to open; notebooks already opened still work offline once the page is loaded.

**6. The rest of the mockup (done)**
- Pages overview: thumbnails, jump, drag to reorder, select to duplicate, export or delete.
- Outline (own entries plus an imported PDF's table of contents) and bookmarks in a sidebar.
- Read-only mode; links (page, notebook, web) from selections and text boxes, kept in exported PDFs.
- Elements: reusable snippets in the account's "elements" document, images copied along.
- Tabs per device; split view (a second notebook or the same one on the right, driven by the main toolbar).
- Image crop (non-destructive: `crop` on the image, the file stays whole, so a crop can be widened again; kept in PDFs by clipping).
- Circle to select: a pen loop around something, then a tap inside, selects it; the loop leaves no trace, not even in undo.
- Pages from a picture: Image, Take photo and Scan in the add-page sheet (scan: the sheet is found in the photo — the biggest bright four-cornered area — and its corners can be dragged; straightened by a perspective warp, "Document" evens out shadows; `web/assets/scan.js`). The picture fills the page under the ink (`img` on the page).

**7. Release (1.0.0 prepared; making the repo public and tagging is yours)**
- README: features, install on Linux, NAS and Windows, accounts, settings, HTTPS and reverse proxy notes (live updates, upload size), rclone mirror, how it works, development.
- `docker-compose.yml`: optional `sync` service (rclone, profile `sync`): PDFs or everything, one way, on a timer. Tested with a real container and a local target.
- GitHub Actions: tests on every push (`tests.yml`); a `v*` tag builds amd64 + arm64 and publishes to GHCR after the tests pass (`image.yml`). Checked with actionlint; the arm64 image was built and run under emulation.
- License check and THIRD_PARTY_NOTICES.md.
- First release: 1.0.0 (see `CHANGELOG.md`; steps in `docs/development.md` › Releasing).

Each milestone ends with its tests passing, a run in the browser or container, and one `review`.

## Dependencies

| Package | Where | Why | Added in |
|---|---|---|---|
| none | server | Node's `http`, `crypto` and `fs` cover milestone 1 | – |
| pdf.js 4.10.38 | web (vendored) | Renders imported PDFs in the browser | 4 |
| pdf-lib 1.17.1 | server | Writes the notebook PDFs | 4 |
| @pdf-lib/fontkit 1.1.1 | server | Embeds the editor's fonts in those PDFs (pdf-lib alone only has the 14 standard fonts, Latin-1) | 7 |
| playwright | dev only | Browser tests | 2 |
