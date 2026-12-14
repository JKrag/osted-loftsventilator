# osted-loftsventilator

Keeps the ceiling fans in Osted Hallen paused during a cat show, so the cats aren't bothered.
The hall has a QR code on the wall linking to a page with a "Pause for 60 minutes" button.
This repo presses that button automatically, so nobody has to find the show organiser every hour.

## How it works

- `pause-fans.mjs` opens the QR page in a headless browser (Playwright). The page is a Blazor
  Server app, so a plain HTTP request can't press the button; it needs a real browser.
- Fans **running** -> the page shows only a "Pause" button -> the script clicks it and checks
  that the page now says "The ceiling fan is paused".
- Fans **paused** -> the page shows "The ceiling fan is paused" and a "Start again" button ->
  the script does nothing. It never clicks "Start again".
- It checks once a minute and only acts inside the time windows set in `WINDOWS`.
- It runs on GitHub Actions (`.github/workflows/pause-fans.yml`), so no laptop needs to stay on.

## Before each show

1. **Edit `WINDOWS` at the top of `pause-fans.mjs`.** The dates are hard-coded
   (Europe/Copenhagen local time). Old dates mean the script silently does nothing.
   ```js
   const WINDOWS = [
     { date: "2027-12-11", from: "00:00", to: "18:00" },
     { date: "2027-12-12", from: "09:00", to: "17:00" },
   ];
   ```
2. Check the QR code on the wall still points to the same URL as `URL` in `pause-fans.mjs`.
   If the club or hall has a new link, update it.
3. Commit and push: `git commit -am "show dates" && git push`.
4. GitHub disables scheduled workflows after 60 days without repo activity. The push above
   counts as activity, but check the repo's **Actions** tab and re-enable the workflow if it
   says it's disabled.

## During the show

Start the job once per show day, at or after the window start time:

```bash
gh workflow run pause-fans
```

It then loops, checking every minute until the end of that day's window (max about 5.5 hours),
and stops by itself. Start it again the next morning. If you start it before the window opens
it exits straight away, because the script doesn't wait for the window to begin.

Useful commands:

```bash
gh run list --workflow pause-fans      # is it running? did it succeed?
gh run view <run-id> --log             # per-minute log (full log once the run finishes)
gh run cancel <run-id>                 # stop a running job
gh workflow disable pause-fans         # turn everything off, including the backup cron
gh workflow enable pause-fans          # turn it back on
```

Fans are only paused for 60 minutes at a time, so if the job stops (cancelled, 6-hour GitHub
limit, outage), the fans will restart within an hour.

## The backup cron

The workflow also has a cron schedule (every 10 minutes). **Don't rely on it.** GitHub's
schedule is best-effort. On this repo it was hours late the first time. It's only a safety net.
Concurrency is set so a cron run waits for a manual run instead of running alongside it.

## Testing locally

```bash
npm install
npx playwright install chromium
DRY_RUN=1 LOOP_MINUTES=0 node pause-fans.mjs
```

Environment variables:

| Variable | Effect |
|---|---|
| `DRY_RUN=1` | Read the page state and report it, but never click |
| `FORCE=1` | Ignore the time windows (testing only; it would run forever with a long `LOOP_MINUTES`) |
| `LOOP_MINUTES=n` | How long to keep checking once a minute (default 9; `0` = a single check) |

Without `DRY_RUN`, running it while the fans are on really pauses them for an hour.

## If it stops working

The script depends on the page's markup: `button.sc-btn` for the button, `.sc-status` for the
"paused" status line (only present while paused), and the button text "Start again".
If the hall's vendor changes the page, look at the run logs. They print the status and button
text on every check. Update the selectors in `pause-fans.mjs` to match.

## Notes

- The repo is public, so the QR URL is visible in the code. It's already on the wall in the hall.
  Make the repo private if you'd rather not have it listed.
- Tell the hall or club that the automation is running, so nobody is surprised when the fans
  stay off.
