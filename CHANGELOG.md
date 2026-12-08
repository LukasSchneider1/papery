# Changelog

## Unreleased

- **Pen and touch:** tap with two fingers to undo, with three to redo. `E` or the eraser button switches to the
  eraser and, pressed again, back to the tool before. A pen's eraser end or side button erases while held
  (Surface, Wacom and most Android pens; the Apple Pencil has neither).
- **Server PDFs:** Chinese, Japanese, Korean and emoji (in black and white) instead of "?", from two new fallback
  fonts (Droid Sans Fallback, Noto Emoji). The fonts add about 4.5 MB to the Docker image.
- Dependabot opens weekly update pull requests for npm, Docker and GitHub Actions.

## 1.0.0 (2026-12)

The first release.

- **Notebooks:** pen, marker, shapes (hold to snap), area and stroke eraser, lasso, text boxes, images with
  crop, links, reusable elements; blank, lined, squared and dotted paper; vertical and horizontal page flow.
- **PDFs:** import (whole or a page range), write on them, export with or without paper; scans and photos as pages.
- **Library:** folders, covers, favourites, search, trash; tabs, split view, pages overview, outline and bookmarks.
- **Sync:** local-first; every change is on the server within a second and live on your other devices;
  writing keeps working offline and goes up later. Offline opening needs HTTPS.
- **A PDF of every notebook** in `data/users/<name>/PDF`, kept up to date, with an optional rclone mirror to
  OneDrive, Google Drive, Nextcloud and others.
- **Accounts** created by the admin (`papery user add`), optional two-factor login, login throttling.
- **Self-hosting:** one Docker image for amd64 and arm64; per-account storage quota (default 10 GB);
  bounded memory and request sizes; recovery from crashes mid-write.
- English and German; light and dark.

Known limits: characters the bundled fonts don't have (emoji, Chinese, Japanese, Korean) become "?" in
server PDFs. Plain HTTP works, with [a few limits](docs/self-hosting.md#plain-http-what-you-give-up).
