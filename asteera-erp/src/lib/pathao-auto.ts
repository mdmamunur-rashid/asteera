import { syncAllPathao } from "./pathao-sync";
import { getSettingsMap, setSetting } from "./settings";
import { WEBHOOK_LOG_KEY, parseWebhookLog } from "./pathao-webhook";

/**
 * Safety net for webhooks Pathao never delivers (or that arrive while the app is restarting): the running server asks
 * Pathao for the status of every open parcel a little after start and then every 30 minutes.
 */
const EVERY = 30 * 60 * 1000;
let started = false;
let running = false;

async function run() {
  if (running) return;
  running = true;
  try {
    const r = await syncAllPathao(2000);
    console.log(`Pathao auto sync: checked ${r.checked}, updated ${r.changed}, failed ${r.failed}`);
    if (r.changed > 0) {
      // Shown with the webhook events in Settings, so it is visible that the sync caught something.
      const log = parseWebhookLog((await getSettingsMap())[WEBHOOK_LOG_KEY]);
      log.unshift({ t: new Date().toISOString(), event: "auto-sync", consignment: "", invoice: "", merchant: "", result: `checked ${r.checked}, updated ${r.changed}${r.failed ? `, ${r.failed} failed` : ""}` });
      await setSetting(WEBHOOK_LOG_KEY, JSON.stringify(log.slice(0, 20)));
    }
  } catch (e) {
    console.error("Pathao auto sync failed", e);
  } finally {
    running = false;
  }
}

export function startPathaoAutoSync() {
  if (started) return;
  started = true;
  setTimeout(run, 2 * 60 * 1000).unref?.();
  setInterval(run, EVERY).unref?.();
}
