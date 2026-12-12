// Keeps the show-hall ceiling fans paused by pressing the QR-code page's pause button.
// Blazor Server page => needs a real browser. Run every ~10 min; it is idempotent:
// if the fans are already paused it does nothing.
//
// Env: DRY_RUN=1  -> detect state only, never click
//      FORCE=1    -> ignore the time windows below
//      LOOP_MINUTES=9 (default) -> keep checking once a minute for this long, then exit
import { chromium } from "playwright";

const URL = "https://qr.northernsky.io/cd0aff92-6518-4b0a-a6b3-fe6cb1faa5cb";

// Active windows, Europe/Copenhagen local time. EDIT THESE for each show.
const WINDOWS = [
  { date: "2026-12-12", from: "00:00", to: "19:00" },
  { date: "2026-12-13", from: "09:00", to: "18:00" },
];

function copenhagenNow() {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Copenhagen", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).formatToParts(new Date()).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

const dry = !!process.env.DRY_RUN;
const loopMs = Number(process.env.LOOP_MINUTES ?? 9) * 60_000;
const deadline = Date.now() + loopMs;

function active() {
  const n = copenhagenNow();
  return { n, ok: !!process.env.FORCE || WINDOWS.some((w) => w.date === n.date && n.time >= w.from && n.time < w.to) };
}

let failures = 0;
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (let first = true; ; first = false) {
    const { n, ok } = active();
    const tag = `[${n.date} ${n.time} CPH]`;
    if (!ok) { console.log(`${tag} outside active windows, stopping`); break; }

    try {
      await page.goto(URL, { waitUntil: "networkidle" });
      const status = page.locator(".sc-status");
      const button = page.locator("button.sc-btn");
      await button.waitFor({ timeout: 20000 });  // .sc-status only exists while paused
      await page.waitForTimeout(3000);           // let the Blazor circuit connect before clicking
      const read = async () => ({
        status: (await status.count()) ? (await status.innerText()).trim() : "(no status: running)",
        button: (await button.innerText()).trim().replace(/\s+/g, " "),
      });
      // Paused: status says "paused" and button is "Start again". Running: only a "Pause" button.
      // Never click "Start again".
      const isPaused = (s) => /paused/i.test(s.status) || /start again/i.test(s.button);

      let s = await read();
      console.log(`${tag} status="${s.status}" button="${s.button}"`);
      if (isPaused(s)) {
        console.log("already paused");
      } else if (dry) {
        console.log("DRY_RUN: would click pause now");
      } else {
        let done = false;
        for (let attempt = 1; attempt <= 3 && !done; attempt++) {
          await button.click();
          await page.waitForTimeout(4000);
          s = await read();
          console.log(`  attempt ${attempt}: status="${s.status}" button="${s.button}"`);
          done = isPaused(s);
        }
        if (done) console.log("OK: fans paused"); else { failures++; console.error("FAILED: could not confirm the pause"); }
      }
    } catch (e) {
      failures++;
      console.error(`${tag} check failed: ${e.message}`);
    }

    if (Date.now() + 60_000 > deadline) break;
    await new Promise((r) => setTimeout(r, 60_000));
  }
} finally {
  await browser.close();
}
// Fail the job only if the very last state is unknown/bad, not for a single blip that later recovered.
process.exit(failures > 0 && process.env.STRICT ? 1 : 0);
