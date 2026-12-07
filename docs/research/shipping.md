# Shipping Papery: self-hosted with Docker

*Direction doc, 2026-11-22. Replaces the earlier "Home Screen web app" report. This sets what we ship; it is not the build plan.*

## The idea in one line

Papery is an open-source, self-hosted GoodNotes alternative. You run one Docker Compose file on your own server. It serves the notebook web app, keeps every notebook on that server, and writes a PDF of each one so you can mirror them to any cloud for reading on the go.

## What the user gets

1. Clone the GitHub repo (or just grab `docker-compose.yml`).
2. `docker compose up -d`, then open `http://<server>:8080`.
3. Create the first account on the command line, then log in from any browser: iPad, desktop, Android tablet, laptop.
4. Optional: put it behind your own reverse proxy with HTTPS and a domain to reach it from outside.
5. Optional: turn on the sync container to mirror the notebooks to your cloud.

No app store, no account with us, no hosting cost on our side.

## What's ours and what's the user's

| Papery does | The user does |
|---|---|
| Web app (the finished mockups, made real) | Server or NAS running Docker |
| Small backend: login, save/load notebooks, PDF output | HTTPS certificate and domain (Traefik, Nginx Proxy Manager, Caddy, etc.) |
| Storage in a Docker volume as plain files | Making it reachable from outside (port forward, VPN like Tailscale, etc.) |
| Ready-made rclone/rsync sync setup plus README docs | Picking a cloud and authorizing rclone for it |

The image speaks plain HTTP only. HTTPS is the reverse proxy's job.

## Saving and offline (local-first)

No export or sync button. Every stroke lands on the server about half a second after the pen lifts.

- **Device first, server second.** Each change is written to the browser's IndexedDB at once. It then goes into a queue that is pushed to the server and retried until the server confirms it.
- **Server or internet down:** you keep drawing and the queue grows. When the connection is back, it empties by itself. A small status dot shows "saved" / "offline, N changes waiting".
- **Recently opened notebooks stay cached** on the device, so you can open and edit them offline.
- **HTTP vs. HTTPS:**
  - On plain HTTP the open tab keeps working offline, but a reload while the server is down won't load the app.
  - Behind HTTPS a service worker caches the app itself, so it opens with no connection at all. Papery doesn't change; the README explains it.
- **iPad storage eviction** only matters for changes still waiting in the queue, since the server holds the truth.

## Storage format: an operation log, not one big file

Saving the whole notebook as one file means two devices overwrite each other. Instead, every change is an entry with its own ID: "stroke added", "stroke removed", "box moved".

- **Merging is trivial:** both devices' entries are combined. Drawing offline on the iPad while editing on the laptop loses nothing.
- **The only real conflict** is both devices changing the same element (say, moving the same text box). The newer change wins.
- **Undo, history and version restore** fall out of the log for free.

On disk, plain files you can back up with anything:

```
data/
  users.json, sessions.json
  users/<name>/
    docs/<docId>/log.jsonl       change log (open, versioned format)
    docs/<docId>/snapshot.json   compacted state, so loading doesn't replay the whole log
    docs/<docId>/assets/         imported PDFs and images
    PDF/<folder>/<notebook>.pdf  made by the server, in the library's real folder tree
```

Data is stored by ID, so renames are cheap. The `PDF/` tree mirrors the library's real folders and names, which is what rclone and Nextcloud should sync.

## PDF made on the server

- The server writes `notebook.pdf` about 30 s after the last change, not on every stroke.
- **Always current**, even when the iPad drops offline mid-session, and rclone just picks it up.
- **Ink is vector**, drawn by the same JS module the browser uses, so it looks identical. Imported PDF pages are embedded as they are and stay sharp.
- **Library:** pdf-lib (MIT, pure JS, no native parts).

## Cloud sync: one-way mirror

Server → cloud only. The cloud is for reading and backup. Edits always happen in Papery itself.

- **rclone (main option).** An optional service in the compose file runs `rclone sync` on a timer. rclone covers about 70 providers (OneDrive, Google Drive, Dropbox, Nextcloud/WebDAV, S3, …), so Papery writes no provider code. The user runs `rclone config` once.
  - PDFs only: lightweight, for reading on the phone.
  - Whole folder: full backup.
- **rsync.** For mirroring to another server or NAS over SSH. Documented as a cron line, nothing built in.
- **Nextcloud alternative.** Mount `data/` into Nextcloud with the "External storage" app. It then shows up as a normal Nextcloud folder with no sync job at all.

Why not two-way: edits in two places mean merge conflicts on ink. That's a lot of work for little gain when you can just open Papery through your domain.

Sketch of the optional sync service:

```yaml
  sync:
    image: rclone/rclone
    volumes:
      - ./data:/data:ro
      - ./rclone:/config/rclone
    entrypoint: sh -c 'while true; do rclone sync /data remote:Papery --include "*.pdf"; sleep 300; done'
    profiles: [sync]
```

## Security (built in, before anything else)

Notes are private, and the app may face the internet, so nothing is visible without logging in.

- **Accounts.** Username and password, one data folder per user. No open sign-up: users are created by the admin with `docker compose exec papery papery user add <name>`.
- **Passwords** hashed with scrypt (built into Node, so no extra dependency).
- **2FA** with TOTP (any authenticator app), optional per user, plus recovery codes. Also built on Node's crypto, so no dependency.
- **Sessions:**
  - httpOnly, SameSite=Strict cookies.
  - Marked Secure automatically when the proxy reports HTTPS.
  - Logout everywhere.
- **Brute force:** rate limit and temporary lockout on failed logins.
- **Plain HTTP is for the LAN only.** Over plain HTTP, passwords and notes travel unencrypted. The README says it clearly: public access only behind HTTPS.
- People who already run SSO (Authelia, Authentik) can put it in front as well. The built-in login stays on.

## Facts from the earlier research that still matter

- **Pencil works in the browser.**
  - Pressure, tilt, high-rate and predicted points have worked in Safari since 18.2, through Pointer Events, with no plugin.
  - S Pen and Windows pens work the same way in Chromium.
  - Apple Pencil double-tap and squeeze never reach a web page.
- **Pencil latency** in a browser canvas vs. Apple Notes is still unmeasured. It's the first thing to test on a real iPad.
- **HTTP vs. HTTPS on iPad:**
  - Over plain HTTP, Papery runs in a Safari tab and needs the server reachable.
  - "Add to Home Screen" as a full-screen app and offline caching (service worker) only work over HTTPS.
  - So people who want app mode set up their proxy. Papery itself doesn't change.
- **Data safety is better than the PWA plan.** iPad web storage can be wiped by the OS, but here the server holds the truth and the browser only buffers.

## Stack

| Part | Choice | Why |
|---|---|---|
| Frontend | Plain HTML/CSS/JS, the existing mockups made real | Current stack, no build step |
| Imported PDF display | pdf.js (Mozilla, Apache-2.0) | Nothing else renders PDFs in the browser |
| Backend | Node 24 LTS, built-in `http`, no framework | A handful of routes; no framework needed |
| Auth | Node `crypto` (scrypt, TOTP, sessions) | Built in, nothing to add |
| PDF | pdf-lib | See above |
| Storage | Files in the volume (see format) | Back up and sync with anything, no database to run |
| Tests | `node --test` + Playwright | Already used for the mockups |

Two runtime dependencies in total: pdf.js and pdf-lib.

**Why no React/Next.js/Tailwind/shadcn:**
- The hard part is the ink canvas, and a framework doesn't help there. Re-rendering during a stroke only adds latency.
- Next.js is a server framework that would replace our small Node backend. That means a heavier image, plus server rendering that a login-only, offline-first app doesn't use.
- The UI already exists in our own CSS with our own look. shadcn/Tailwind would bring back the generic look we avoided.
- If UI state gets messy later, Preact (3 kB) is the escape hatch, not a rewrite.

## Docker: Linux, NAS, Windows

One image covers all three.

| Where | How |
|---|---|
| Linux servers | Native amd64 or arm64 (incl. Raspberry Pi) |
| NAS | Synology, QNAP, Unraid, TrueNAS: native amd64 or arm64 |
| Windows and macOS | Docker Desktop runs the same Linux image |

- **Build:** multi-arch with `docker buildx` (amd64 + arm64), published to GitHub Container Registry by GitHub Actions on every release tag. Free for public repos.
- **Base:** a small Node 24 base image, running as a non-root user.
- **`PUID` / `PGID`:** the compose file runs the container as `user: ${PUID}:${PGID}`, so files in `data/` belong to the user that owns the share.
- **Healthcheck** built in.

### Settings in `docker-compose.yml`

Only settings that real setups need:

| Setting | Default | What for |
|---|---|---|
| `ports: "8080:8080"` | 8080 | Change the left side if the port is taken |
| `volumes: ./data:/data` | `./data` | Where notebooks live; point it at a NAS share |
| `PUID`, `PGID` | 1000 | File owner on the host (NAS permissions) |
| `TZ` | UTC | Timestamps in the history and PDF |
| `PAPERY_TRUST_PROXY` | false | Trust the proxy's HTTPS header, so cookies are marked Secure |
| `PAPERY_BASE_PATH` | `/` | Run under a subpath, e.g. `https://home.example/papery` |
| `PAPERY_MAX_UPLOAD_MB` | 100 | Size limit for imported PDFs and images |
| `PAPERY_SESSION_DAYS` | 30 | How long a login lasts |
| `PAPERY_PDF_DELAY` | 30 | Seconds after the last change before the PDF is rebuilt |
| Sync profile: `SYNC_REMOTE`, `SYNC_INTERVAL`, `SYNC_WHAT` (pdf/all) | off | The optional rclone mirror |

`restart: unless-stopped` is set, so it comes back after a reboot.

## Still to decide

1. **Real-iPad test:** the mockup felt fine in Safari. `design/pencil-test.html` measures it: samples/s, pressure, tilt, prediction and input-to-draw time.
2. **Public GitHub location** when it goes public. The name stays Papery. Nothing gets published before you've seen it.
