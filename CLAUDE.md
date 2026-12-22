# Nightwatch: project notes

Newborn-care log for two parents (both on iPhones) and possibly a postpartum doula. Used one-handed at 3am, so speed and forgiveness beat features.

## Status (Dec 21, 2026)
v2 rebuilt after a review found v1 unusable: the server stored every new entry as deleted. v2 passes the logic tests and 34 simulated end-to-end checks. **It has not been deployed or tried on a real iPhone.** The five phone checks in README.md are the next step.

## Decisions
- **Google Apps Script + Google Sheet**, not a Claude artifact: the caregiver needs no account, and the server can enforce limited, revocable access.
- **One key per person** (`p1`, `p2`, `care`), carried in the link as `?k=`. Safari may clear storage inside Apps Script's third-party frame, so sign-in and recent data must never depend on localStorage.
- `serveApp_` embeds a data snapshot in the page for the same reason.
- If real iPhones do clear storage or the page is too slow, consider separate hosting. Decide that with the owner after the phone trial.

## Rules
- `App.html` has no build step: plain `React.createElement` through `h()`.
- No third-party services or analytics. React from cdnjs is the one exception.
- `loggedBy` comes from the key on the server, never from the client.
- Add columns only at the END of `EVENT_COLS`, bump `SCHEMA_VERSION`, and add a `migrate()` case.
- Booleans reach the server as the strings "TRUE"/"FALSE". Always use `isTrue_()`.
- The client may drop a queued op only after the server returns ok or a permanent error.
- Nursing duration comes from `segmentsJson`; corrections must rebuild segments.
- Keep `<?` out of App.html and Styles.html: Index.html is an Apps Script template.
- Never commit keys, personal links, exports or real data.

## Tests
`npm test` runs logic. `npm run e2e` runs the real UI against the real Code.gs on a fake Sheet. Run both before calling anything done: v1 passed 59 logic tests while completely broken. The fake Sheet does not reproduce Google's latency, cell formatting, frame, or Safari.

## Known gaps
- Offline entries are lost if storage is cleared before they sync (a banner warns).
- The app can't open without a connection.
- In log panels, "When" sits below the amount buttons, which log on tap.

## Next
1. Deploy, then run the README phone checks.
2. One-page pediatrician summary for a date range.
Lower priority: trends, freezer stash, reminders, quick-text entry. Growth and visit prep belong to the separate Almanac app.
