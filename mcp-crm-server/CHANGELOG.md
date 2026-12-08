# Changelog

Code changes get a new version number. Documentation-only changes keep the number and are listed by date.

## Documentation update (2026-12-08)

Still version 1.0.0: the server code, tools and tests did not change, so `package.json` and the server info sent to MCP clients say `1.0.0`.

- README: new "Limits" and "Version, updates and support" sections; this changelog added.
- Tests run again on Node.js 20 (20.20.2): `npm test` 25/25 pass, `node scripts/inspector-check.mjs` 16/16 pass, same as on Node.js 22.

## 1.0.0 (2026-12-07)

- The version on the samples page since 2026-12-07: four tools (`list_records`, `search_records`, `get_record`, `add_note`), local mock CRM with 18 sample records, 25 tests and 16 Inspector CLI checks, security review ([SECURITY.md](SECURITY.md)).
- A first copy was on the samples page from 2026-12-02 until 2026-12-07 (19:48 UTC), with fewer tests and before the security review. If `npm test` in your copy runs fewer than 25 tests, it is that first copy: replace it with this version.
