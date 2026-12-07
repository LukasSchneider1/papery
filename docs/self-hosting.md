# Running Papery

The [quick start](../README.md#quick-start) gets it running. This page has the rest.

## Settings

All in `docker-compose.yml`:

| Setting | Default | What it does |
|---|---|---|
| `PUID`, `PGID` | 1000 | The user the container runs as; files in `./data` belong to it. On a NAS use the IDs of the user that owns the share (`id <user>`). |
| ports `"8080:8080"` | 8080 | Change the left number if 8080 is taken. |
| `TZ` | Europe/Berlin | Time zone. |
| `PAPERY_TRUST_PROXY` | false | Behind a reverse proxy: its address (`192.168.1.2`; several with commas, ranges like `10.0.0.0/24` work too). Papery then believes `X-Forwarded-For`/`-Proto` from it, and marks cookies Secure over HTTPS. `true` believes them from anyone, so then only the proxy may reach the port. |
| `PAPERY_BASE_PATH` | `/` | Serve under a path, e.g. `/papery` for `https://example.com/papery/`. |
| `PAPERY_MAX_UPLOAD_MB` | 100 | Largest PDF or image you can import. |
| `PAPERY_QUOTA_MB` | 10240 | Space one account may use (notebooks and their files), `0` for no limit. Without one, any account can fill the disk; lower it for accounts you don't fully trust, raise it if you import many large PDFs. A full account can still delete things. Whatever this is set to, one notebook holds at most 128 MB of handwriting and text (several hundred dense pages; imported PDFs and images don't count). |
| `PAPERY_SESSION_DAYS` | 30 | How long a login lasts without being used. |
| `PAPERY_PDF_DELAY` | 30 | Seconds after the last change before a notebook's PDF is rebuilt. `0` turns the PDF folder off. |

## Memory

Papery idles at about 70 MB. Two things take more, both capped:

- **Writing to a big notebook** keeps it in memory while it's written (up to ~200 MB for one at the 128 MB limit). Several people writing to huge notebooks at the same moment add up: six at once peaked at 1.3 GB in a test. Afterwards it drops back.
- **Making PDFs**: each one is built in its own process, stopped at 768 MB, with at most two at a time (~1.6 GB together).

So 1 GB is plenty for one person with ordinary notebooks; give it 2–3 GB if several people share it.

## Accounts

```sh
docker compose exec papery papery user add anna          # new account
docker compose exec papery papery user passwd anna       # new password (signs out everywhere)
docker compose exec papery papery user 2fa-reset anna    # lost the authenticator app and the recovery codes
docker compose exec papery papery user list
docker compose exec papery papery user delete anna       # with all of anna's notebooks
```

Two-factor authentication is set up by each person under Settings → Account.

## On a NAS

- **Synology (Container Manager):** create a project from the compose file. Point `./data` at a shared folder,
  and set `PUID`/`PGID` to the user that owns that folder.
- **Unraid / TrueNAS / QNAP:** same idea: the image is `ghcr.io/lukasschneider1/papery`, port 8080, a volume
  for `/data`, and the container user set to the share's owner.

If the container stops at once with "can't write to /data", the folder belongs to another user. Fix it with
`sudo chown -R 1000:1000 ./data`, or use your own IDs as `PUID`/`PGID`.

## Windows

Install Docker Desktop, then run the same commands in PowerShell, in the folder with the compose file, without the
`chown` line (Docker Desktop doesn't need it), and with `curl.exe` instead of `curl`.

## HTTPS and reverse proxies

Papery itself speaks plain HTTP, which is fine on your own network. To use it from anywhere, put it behind the
reverse proxy you already have (Nginx Proxy Manager, Traefik, Caddy, …) with an HTTPS certificate, and set
`PAPERY_TRUST_PROXY` to the proxy's address, e.g. `"192.168.1.2"`. Then nobody else can pretend to be the
proxy and fake their address to get around the login limits. Keep it to the proxy itself: a whole range also
trusts everything else in it. If the proxy runs in Docker on the same machine, its address can change; then
put both on one Docker network, drop Papery's `ports:` (so only containers on that network reach it) and set
`"true"`. Don't use Docker's whole range (`172.16.0.0/12`): published ports arrive from Docker's own gateway
in it, so anyone who can reach the port would count as the proxy.

### Plain HTTP: what you give up

Papery works over plain HTTP (`http://<server>:8080`), but browsers keep some features to HTTPS (and
`localhost`) only. That's a browser rule, not something Papery can work around:

- **Opening without a connection.** The offline part (the service worker) only runs on HTTPS. On HTTP the page
  needs the server to open. Once it's open, writing through a dropped connection still works and goes up later.
- **Share sheet.** Export hands the file to the share sheet only on HTTPS; on HTTP it downloads instead.
- **Copy buttons.** The clipboard (e.g. copying 2FA recovery codes) needs HTTPS; select the text by hand.
- **Privacy on the network.** Over HTTP, passwords and notes cross the network unencrypted. Fine at home,
  not on a shared or public network.

So: HTTP for trying it out and at home; HTTPS (below) for everyday use and anything outside your home network.

Two things a proxy needs for Papery:
- **Live updates** use a long-lived request to `/api/events` (server-sent events). Don't buffer it. Papery
  already sends `X-Accel-Buffering: no` for Nginx, but don't time it out early either. Papery sends a
  keep-alive every 25 seconds.
- **Uploads** up to `PAPERY_MAX_UPLOAD_MB`: allow request bodies that big (Nginx: `client_max_body_size 100m;`).

Caddy, as an example:

```
notes.example.com {
    reverse_proxy papery:8080
}
```

Nginx:

```nginx
location / {
    proxy_pass http://papery:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;            # live updates
    proxy_read_timeout 1h;
    client_max_body_size 100m;      # PDF import
}
```

## Your PDFs in the cloud (rclone)

The compose file has an optional `sync` service that mirrors the PDF folder (or everything) to any cloud
rclone supports, one way, every few minutes. You read your notes on the phone; you write them in Papery.

```sh
mkdir rclone && sudo chown 1000:1000 rclone     # same IDs as PUID/PGID
docker compose run --rm sync config             # once: add your cloud, e.g. named "onedrive"
SYNC_REMOTE=onedrive:Papery docker compose --profile sync up -d
```

| Variable | Default | |
|---|---|---|
| `SYNC_REMOTE` | (none) | `<remote>:<folder>`, the remote's name from `rclone config`. |
| `SYNC_WHAT` | `pdf` | `pdf`: each account's PDF folder. `all`: the whole data folder, as a backup. |
| `SYNC_INTERVAL` | 300 | Seconds between runs. |

`all` includes `users.json` with the password hashes and 2FA secrets (not the login sessions). If you mirror
everything, use an encrypted rclone remote (`crypt`).

Instead of rclone, you can also mount `./data` into Nextcloud with its "External storage" app, or copy it
anywhere with `rsync` from a cron job.
