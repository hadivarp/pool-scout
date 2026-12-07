import { loadConfig } from './config.ts';
import { runScan } from './pipeline/scan.ts';
import { TelegramBot } from './telegram/bot.ts';
import { formatBrief } from './telegram/format.ts';

const cfg = loadConfig();
const { assessments, screened, stored, attribution } = await runScan({ persist: Boolean(cfg.databaseUrl) });
const notable = assessments.filter((a) => a.verdict !== 'clear');
const brief = formatBrief(notable.length > 0 ? notable : assessments.slice(0, 3), new Date().toISOString().slice(0, 16) + ' UTC', attribution);

if (cfg.telegram.botToken && cfg.telegram.chatId) {
  await new TelegramBot(cfg.telegram.botToken, cfg.telegram.chatId).send(brief);
  console.log(`brief sent: ${screened} screened, ${stored} stored, ${notable.length} flagged`);
} else {
  console.log(brief);
  console.log('\n(TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID unset — printed instead of sent)');
}
