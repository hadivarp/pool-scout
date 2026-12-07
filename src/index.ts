import { setDefaultResultOrder } from 'node:dns';
import { loadConfig } from './config.ts';
import { runScan } from './pipeline/scan.ts';
import { formatBrief } from './telegram/format.ts';
import { Store } from './db/index.ts';
import { deliverPending } from './telegram/deliver.ts';

// This host has no global IPv6 address, but DNS still answers with AAAA
// records. Node's fetch does its own address selection and ignores the
// system's gai.conf preference, so it is set explicitly here.
setDefaultResultOrder('ipv4first');

const cfg = loadConfig();

// Step 1: scan and store. This is the part that must succeed.
const { assessments, screened, stored, attribution } = await runScan({ persist: Boolean(cfg.databaseUrl) });
const notable = assessments.filter((a) => a.verdict !== 'clear');
const body = formatBrief(
  notable.length > 0 ? notable : assessments.slice(0, 3),
  `${new Date().toISOString().slice(0, 16)} UTC`,
  attribution,
);
console.log(`scan: ${screened} screened, ${stored} stored, ${notable.length} flagged`);

// Step 2: queue and deliver. Failures here are reported, never thrown.
if (!cfg.databaseUrl) {
  console.log(body);
  console.log('\n(no DATABASE_URL — printed instead of queued)');
} else {
  const store = new Store(cfg.databaseUrl);
  try {
    await store.enqueueBrief(body, screened);
    const d = await deliverPending(store, cfg.telegram.botToken, cfg.telegram.chatId);
    const parts = [`sent=${d.sent}`, `failed=${d.failed}`, `expired=${d.expired}`];
    console.log(`delivery: ${parts.join(' ')}${d.lastError ? ` — ${d.lastError}` : ''}`);
    if (d.failed > 0) console.log('brief stays queued; the next run will retry it');
  } catch (err) {
    console.log(`delivery subsystem failed, scan data is safe: ${String(err)}`);
  } finally {
    await store.close().catch(() => {});
  }
}
