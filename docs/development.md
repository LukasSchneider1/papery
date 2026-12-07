# How Papery works

- **Server:** Node.js with no framework (`server/`). Accounts and sessions in `data/users.json` and
  `data/sessions.json`. Each notebook is an append-only log of changes plus a snapshot
  (`data/users/<name>/docs/<id>/`), with imported PDFs and images next to it, named by their content hash.
- **Browser:** plain ES modules, no build step (`web/`). Every change goes to IndexedDB first, then to the
  server. Changes are per field and last-writer-wins by a hybrid clock (`web/shared/doc.js`), so devices and
  tabs merge without conflicts and offline edits just catch up.
- **Ink** is stored as vectors in page millimetres. The same code (`web/assets/ink.js`) draws it in the browser
  and in the server's PDFs (pdf-lib), so a PDF looks like the page.
- **Dependencies:** pdf.js in the browser, pdf-lib (with its fontkit, for the editor's fonts) on the server. Third-party notices: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Development

```sh
nvm use                      # Node version from .nvmrc
npm ci
PAPERY_DATA=./data node server/cli.js user add me
PAPERY_DATA=./data PORT=8080 node server/main.js
npm test                     # unit tests
npx playwright install chromium && npm run e2e   # browser tests
```

GitHub Actions runs both on every push (`.github/workflows/tests.yml`). A tag like `v1.0.0` builds the image
for amd64 and arm64 and publishes it to `ghcr.io/<owner>/papery` once the tests pass (`image.yml`).

### Releasing

1. Set the version in `package.json` (and `package-lock.json`) and in Settings › About (`web/assets/settings.js`);
   a test checks they match. Add a section to `CHANGELOG.md`.
2. Before a release that touches storage, sync or PDFs: the stress tests in `tools/stress/`.
3. Merge to `main`, then tag it: `git tag v1.2.3 && git push origin v1.2.3`. The image appears as
   `:1.2.3`, `:1.2` and `:latest`.
4. First release only: GitHub makes the new package private. Package settings → Change visibility → Public,
   or `docker compose pull` fails for everyone else.
