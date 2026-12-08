# Changelog

Code changes get a new version number. Documentation-only changes keep the number and are listed by date.

## 1.0.1 (2026-12-08)

- `Code.gs`: the two Summary charts were placed side by side below the table without a set size, so with Google's default chart size they could overlap each other. They now have a fixed size (480 x 300 px) and sit to the right of the table (from column I), one above the other with a gap.
- Tests: the in-memory Sheets stand-in records chart position and size; a new test checks that the charts cover neither each other nor the Summary table (17 Node tests, was 16).
- README: step 3 explains the "Google hasn't verified this app" screen on the first run.

## Documentation update (2026-12-08)

Still version 1.0.0: `Code.gs`, the scripts, the sample data and the outputs did not change.

- README: new "Limits" and "Version, updates and support" sections; this changelog added.
- README and SECURITY.md: the `=1+1` test row for the first Google Sheets run now says where to add it and what the Clean sheet must show.
- Node part run again on Node.js 20 (20.20.2): `node scripts/run_pipeline.mjs` completes and `node --test tests/apps_script.test.mjs` passes 16/16, same as on Node.js 22.

## 1.0.0 (2026-12-07)

- The version on the samples page since 2026-12-07: Apps Script (clean, summary, weekly report in dry-run mode, weekly trigger), Excel workbook with the same formulas, 80-row sample, 16 Node tests and 7 workbook tests, security review ([SECURITY.md](SECURITY.md)).
- A first copy was on the samples page from 2026-12-02 until 2026-12-07 (19:48 UTC), with fewer tests and before the security review. If `node --test tests/apps_script.test.mjs` in your copy runs fewer than 16 tests, it is that first copy: replace it with this version.
