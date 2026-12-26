import { estimateDeliveryFees, syncAllPathao } from "./pathao-sync";
import { recheckCodByZone } from "./pathao-cost";
import { getSettingsMap, setSetting } from "./settings";
import { WEBHOOK_LOG_KEY, parseWebhookLog } from "./pathao-webhook";

/**
 * Safety net for webhooks Pathao never delivers (or that arrive while the app is restarting): the running server asks
 * Pathao for the status of every open parcel a little after start and then every 30 minutes.
 */
const EVERY = 30 * 60 * 1000;
let started = false;
let running = false;

/** Shown with the webhook events in Settings, so what the background job did can be read without server logs. */
async function note(event: string, result: string) {
  const log = parseWebhookLog((await getSettingsMap())[WEBHOOK_LOG_KEY]);
  log.unshift({ t: new Date().toISOString(), event, consignment: "", invoice: "", merchant: "", result });
  await setSetting(WEBHOOK_LOG_KEY, JSON.stringify(log.slice(0, 20)));
}

async function run() {
  if (running) return;
  running = true;
  try {
    if (!(await getSettingsMap()).cod_zone_recheck_v1) {
      const r = await recheckCodByZone();
      // Marked done only when every order could be checked; otherwise the next run tries again.
      if (r.failed === 0) await setSetting("cod_zone_recheck_v1", new Date().toISOString());
      await note("cod-recheck", `${r.changed} COD charges corrected to the zone's rate${r.failed ? `, ${r.failed} could not be checked` : ""}`);
    }
  } catch (e) {
    console.error("COD recheck failed", e);
  }
  try {
    const r = await syncAllPathao(2000);
    console.log(`Pathao auto sync: checked ${r.checked}, updated ${r.changed}, failed ${r.failed}`);
    if (r.changed > 0) await note("auto-sync", `checked ${r.checked}, updated ${r.changed}${r.failed ? `, ${r.failed} failed` : ""}`);
  } catch (e) {
    console.error("Pathao auto sync failed", e);
  }
  try {
    const f = await estimateDeliveryFees(200); // delivery fees and discounts still missing
    if (f.checked > 0) {
      const result = `checked ${f.checked}, filled ${f.filled}, failed ${f.failed}, no location ${f.noLocation}${f.sample ? ` (${f.sample.slice(0, 200)})` : ""}`;
      console.log(`Pathao fees: ${result}`);
      await note("fee-and-discount", result);
    }
  } catch (e) {
    console.error("Pathao fee fill failed", e);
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
