# Nightwatch

A private newborn log for two parents and an optional caregiver. A React page served by Google Apps Script, with a Google Sheet as the database.

## Set it up

Use a personal Google account.

1. Go to <https://sheets.new> and name the Sheet. Choose **Extensions → Apps Script**.
2. Replace the contents of `Code.gs` with this `Code.gs`. Add three **HTML** files named exactly `Index`, `Styles` and `App`, and paste in the matching files. Save.
3. Choose **setup** in the function menu, click **Run**, and approve access. Google shows an "unverified app" warning because this is your own script: **Advanced → Go to project**.
4. **Deploy → New deployment → Web app**. Set *Execute as* to **Me** and *Who has access* to **Anyone**. Deploy.
5. Open the `/exec` URL once. It will ask for a personal link; that is expected.
6. Reload the Sheet and choose **Nightwatch → Show personal links**. There is one link each for Parent 1, Parent 2 and the caregiver.

**Upgrading the July version:** replace all four files, run **setup**, then **Deploy → Manage deployments → Edit → New version**. The old family token stops working. Setup also restores entries the July bug wrongly marked deleted, if they were never edited. Edited ones (including stopped timers) can't be told apart from real deletions: check the `deleted` column and change `TRUE` to `FALSE` where needed.

## Put it on each iPhone

1. Send each person their own link. Open it in **Safari**.
2. **Share → Add to Home Screen.** Leave "Open as Web App" on if you see it.
3. Open it from the new icon. It should go straight to the log screen.

Treat a personal link like a password: anyone who has it can use it.

## Test this on your phones first

These depend on Safari and Google's servers, so they can't be checked in a simulator.

1. Log a bottle on one phone. It should reach the other within about a minute.
2. Start a sleep timer, swipe the app closed, and reopen it 20 minutes later. The time should be right.
3. Note the **Storage check** line in Settings. Swipe the app closed, reopen it, and look again. Then restart the phone and look again. If the count goes back to 1, this iPhone clears storage; see below.
4. With the app open, turn on airplane mode and log five things. Turn it off. All five should appear in the Sheet once each.
5. Open it in a dark room and check for a white flash. Google's outer page loads before the app and can't be themed.

**If the phone clears storage:** sign-in, history and running timers still work, because they come from the link and the Sheet. The one risk is entries made offline: they are lost if you close the app before they save. A banner shows while any are waiting. Remembered amounts and dismissed guide cards also reset.

The app can't open without a connection. Offline logging works only when it is already open.

## The caregiver link

A caregiver can log anything, edit or delete her own entries, and stop a running timer. She can see the last 14 days. She can't change your entries or settings, import guide content, or export.

When she finishes, choose **Nightwatch → Replace caregiver link**. Her old link stops working and the app clears its saved data when it next connects. For a lost parent phone, run `replaceKey_('p1')` or `replaceKey_('p2')` from a temporary function in the script editor.

## Good to know

- **Time since feeding** counts from the start of the last feed.
- **24 hours** is a rolling window. Use the arrows for earlier days, up to 13 back.
- **Quick amounts** follow the baby's age. They are shortcuts, not feeding advice.
- **Forgotten nursing timer:** tap Done, tap the entry, and correct the minutes per side.
- **Conflicting edits:** the most recently made edit wins. Stopping a running timer always applies.
- **Fever alert:** appears at 100.4°F (38°C) or higher. It reflects AAP guidance and does not replace your pediatrician's advice.
- **Medication:** shows when a medicine was last given. It does not check doses or intervals.

## Privacy

Data stays in your Google account. React's code (not your data) loads from cdnjs. To remove that, save the two files named in `Index.html` as Apps Script HTML files and follow the comment there.

Your key is part of the link, so it can appear in browser history and in Google's own request logs. JSON and CSV exports also carry the key in their address.

## Guide import

**Settings → Import guide sections.** One header line per section, then its text:

```
@@ 0-13 | 1 | Feeding in weeks one and two | Guide §2.3
Body in simple markdown.
```

The fields are age range in days, priority (1 is highest), title, and an optional source.

## Files and tests

`Code.gs`, `Index.html`, `Styles.html` and `App.html` are the app. Tests are for development only and are not pasted into Apps Script: `npm test` for logic, `npm install && npx playwright install chromium && npm run e2e` for the full app.
