# Security

Papery is a hobby project maintained in spare time, provided as is (see [LICENSE](LICENSE)). Security reports
are still very welcome and get fixed first.

## Reporting a vulnerability

Please don't open a public issue. Use GitHub's private reporting instead:
**Security → Report a vulnerability** on this repository. Include what an attacker can do, and the steps or a
proof of concept.

You'll get an answer as soon as I can. Once a fix is released, the report is published
as a security advisory, with credit if you'd like.

## Supported versions

Only the latest release gets fixes. Update with `docker compose pull && docker compose up -d`.

## Running it safely

- Put Papery behind HTTPS before using it outside your home network (see [Running Papery](docs/self-hosting.md)).
- Set `PAPERY_TRUST_PROXY` to your proxy only, never to a whole network range.
- Turn on two-factor login, keep the image up to date, and back up `./data`.
