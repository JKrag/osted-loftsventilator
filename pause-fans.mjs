// Keeps the show-hall ceiling fans paused by pressing the QR-code page's pause button.
// Blazor Server page => needs a real browser. Run every ~10 min; it is idempotent:
// if the fans are already paused it does nothing.
//
// Env: DRY_RUN=1  -> detect state only, never click
//      FORCE=1    -> ignore the time windows below
import { chromium } from "playwright";

const URL = "https://qr.northernsky.io/cd0aff92-6518-4b0a-a6b3-fe6cb1faa5cb";

// Active windows, Europe/Copenhagen local time. EDIT THESE for each show.
const WINDOWS = [
  { date: "2026-12-12", from: "00:00", to: "18:00" },
  { date: "2026-12-13", from: "09:00", to: "17:00" },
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

const now = copenhagenNow();
const inWindow = WINDOWS.some((w) => w.date === now.date && now.time >= w.from && now.time < w.to);
if (!inWindow && !process.env.FORCE) {
  console.log(`[${now.date} ${now.time} CPH] outside active windows, nothing to do`);
  process.exit(0);
}

const dry = !!process.env.DRY_RUN;
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(URL, { waitUntil: "networkidle" });
  const status = page.locator(".sc-status");
  const button = page.locator("button.sc-btn");
  await button.waitFor({ timeout: 20000 });  // .sc-status only exists while paused
  await page.waitForTimeout(3000); // let the Blazor circuit connect before clicking

  const read = async () => ({
    status: (await status.count()) ? (await status.innerText()).trim() : "(no status: running)",
    button: (await button.innerText()).trim().replace(/\s+/g, " "),
  });

  let s = await read();
  console.log(`[${now.date} ${now.time} CPH] status="${s.status}" button="${s.button}"`);

  // Paused: status says "paused" and the button is "Start again". Running: only a "Pause" button. Never click "Start again".
  const paused = /paused/i.test(s.status) || /start again/i.test(s.button);
  if (paused) { console.log("already paused, nothing to do"); process.exit(0); }
  if (dry) { console.log("DRY_RUN: would click pause now"); process.exit(0); }

  for (let attempt = 1; attempt <= 3; attempt++) {
    await button.click();
    await page.waitForTimeout(4000);
    s = await read();
    console.log(`attempt ${attempt}: status="${s.status}" button="${s.button}"`);
    if (/paused/i.test(s.status) || /start again/i.test(s.button)) { console.log("OK: fans paused"); process.exit(0); }
  }
  console.error("FAILED: could not confirm the pause");
  process.exit(1);
} finally {
  await browser.close();
}
