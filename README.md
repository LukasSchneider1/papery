<div align="center">

<img src="docs/logo.svg" width="88" height="88" alt="">

# Papery

**Handwritten notebooks on your own server.**<br>
A notebook app for handwriting that runs in the browser. Built for iPad and Apple Pencil,
works on any tablet or computer.

[![tests](https://github.com/LukasSchneider1/papery/actions/workflows/tests.yml/badge.svg)](https://github.com/LukasSchneider1/papery/actions/workflows/tests.yml)
![License: MIT](https://img.shields.io/badge/license-MIT-C4F135?labelColor=16181B)
![Docker: amd64 | arm64](https://img.shields.io/badge/docker-amd64%20%7C%20arm64-C4F135?labelColor=16181B)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/editor-dark.jpg">
  <img src="docs/screenshots/editor-light.jpg" alt="The editor: a lecture PDF with handwritten notes, highlights and a sketch">
</picture>

</div>

A free, self-hosted alternative to commercial note apps like Goodnotes or Notability.
Your notes shouldn't depend on someone else's cloud or a subscription. Papery is one small Docker container:
open it in Safari on the iPad and write. Every stroke is on your server half a second later, and every
notebook is also a plain PDF in a folder you can mirror anywhere.

<div align="center">
  <img src="docs/trailer.webp" width="820" alt="A 25-second tour: open a lecture, highlight, circle, write a note, pages overview, split view, export, dark mode">
  <br><sub><a href="docs/trailer.mp4">Watch the tour as a video</a></sub>
</div>

## Features

- ✍️ **Pen, marker, shapes, eraser, lasso and text.** Hold the pen still to snap a line or a circle.
- 📄 **Write on PDFs.** Import lecture slides, scan a sheet, add photos, rotate a page to landscape.
- 📚 **Folders, covers and paper.** Favourites, trash, search; blank, lined, squared or dotted paper.
- 🔄 **Live on every device.** No save or sync button; keeps working when the connection drops.
- 🗂️ **Tabs and split view.** Two notebooks side by side, pages overview, outline and bookmarks.
- ☁️ **A PDF of every notebook.** Kept up to date on the server; mirror it to OneDrive, Google Drive or Nextcloud.
- 🔐 **Your server, your data.** Accounts with two-factor login, no tracking, no third-party requests.
- 🌗 **Light and dark, English and German.**

## Quick start

You need Docker. The image runs on Linux servers, NAS boxes, a Raspberry Pi and Docker Desktop (amd64 and arm64).

```sh
mkdir papery && cd papery
curl -O https://raw.githubusercontent.com/LukasSchneider1/papery/main/docker-compose.yml
mkdir data && sudo chown 1000:1000 data   # Papery runs as user 1000, not root
docker compose up -d
docker compose exec papery papery user add <your name>   # asks for a password
```

Open `http://<your server>:8080` and log in. Your notebooks live in `./data`, the only folder to back up.

For use outside your home network, and for full offline use, put Papery behind a reverse proxy with HTTPS
(plain HTTP works, with [a few limits](docs/self-hosting.md#plain-http-what-you-give-up)).

## Docs

- [Running Papery](docs/self-hosting.md): settings, accounts, NAS, HTTPS, mirroring PDFs to the cloud
- [How it works and development](docs/development.md): architecture, running from source, tests

## License

MIT, see [LICENSE](LICENSE). Third-party notices: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Papery is a hobby project, provided as is, without warranty. You run your own instance, so keeping its server,
updates and backups safe is up to you. Found a security problem? See [SECURITY.md](SECURITY.md).

<sub>Papery is an independent open-source project, not affiliated with, endorsed or sponsored by Goodnotes Limited,
Ginger Labs or Apple Inc. Goodnotes is a trademark of Goodnotes Limited, Notability of Ginger Labs. iPad, Apple Pencil
and Safari are trademarks of Apple Inc., registered in the U.S. and other countries and regions.</sub>
