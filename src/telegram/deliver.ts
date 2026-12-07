import type { Store } from '../db/index.ts';
import { TelegramBot } from './bot.ts';

export const MAX_ATTEMPTS = 8;
export const MAX_AGE_HOURS = 12;

export interface DeliveryReport { sent: number; failed: number; expired: number; lastError: string | null }

/**
 * Drains the pending brief queue.
 *
 * Nothing in here is allowed to throw. A scan's value is the data it stored;
 * losing a Telegram send should cost the message and nothing else, so every
 * failure is recorded against the queued row and picked up by the next run.
 */
export async function deliverPending(store: Store, botToken: string | undefined, chatId: string | undefined): Promise<DeliveryReport> {
  const report: DeliveryReport = { sent: 0, failed: 0, expired: 0, lastError: null };

  try {
    report.expired = await store.expireStaleBriefs(MAX_ATTEMPTS, MAX_AGE_HOURS);
  } catch (err) {
    report.lastError = `expire failed: ${String(err)}`;
  }

  if (!botToken || !chatId) {
    report.lastError = 'TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID unset';
    return report;
  }

  const bot = new TelegramBot(botToken, chatId);
  let queue: { id: string; body: string; attempts: number }[] = [];
  try {
    queue = await store.pendingBriefs(MAX_ATTEMPTS, MAX_AGE_HOURS);
  } catch (err) {
    report.lastError = `queue read failed: ${String(err)}`;
    return report;
  }

  for (const brief of queue) {
    try {
      await bot.send(brief.body);
      await store.markBriefSent(brief.id);
      report.sent += 1;
    } catch (err) {
      // Never surface the token even if a transport error quotes the URL.
      const message = String(err instanceof Error ? err.message : err).replace(/bot\d+:[A-Za-z0-9_-]+/g, 'bot<redacted>');
      report.failed += 1;
      report.lastError = message;
      try {
        await store.markBriefFailed(brief.id, message);
      } catch {
        // the row stays pending with its old attempt count; next run retries
      }
      // One bad send usually means the next will fail too; stop and let the
      // timer retry rather than burning the whole queue's attempt budget.
      break;
    }
  }

  return report;
}
