const MAX_SEND_ATTEMPTS = 4;

export class TelegramBot {
  readonly token: string;
  readonly chatId: string;
  constructor(token: string, chatId: string) {
    this.token = token;
    this.chatId = chatId;
  }

  async send(html: string): Promise<void> {
    // Chunks go out in order and each is retried on its own. A chunk that
    // ultimately fails throws, so the queue keeps the brief and tries again
    // next run; an already-delivered chunk can repeat in that case, which is
    // a better outcome than silently dropping the rest of the brief.
    for (const chunk of chunkHtml(html, 3800)) {
      await this.sendChunk(chunk);
    }
  }

  private async sendChunk(text: string): Promise<void> {
    let lastError = '';
    for (let attempt = 1; attempt <= MAX_SEND_ATTEMPTS; attempt += 1) {
      try {
        const res = await fetch(`https://api.telegram.org/bot${this.token}/sendMessage`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ chat_id: this.chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
          signal: AbortSignal.timeout(20_000),
        });
        if (res.ok) return;
        const body = await res.text().catch(() => '');
        // 4xx other than rate limiting will not improve by trying again.
        if (res.status !== 429 && res.status < 500) throw new Error(`Telegram ${res.status}: ${body.slice(0, 200)}`);
        lastError = `Telegram ${res.status}: ${body.slice(0, 200)}`;
      } catch (err) {
        if (err instanceof Error && err.message.startsWith('Telegram 4')) throw err;
        const cause = (err as { cause?: { code?: string } })?.cause?.code;
        lastError = cause ? `${String(err instanceof Error ? err.message : err)} (${cause})` : String(err instanceof Error ? err.message : err);
      }
      if (attempt < MAX_SEND_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
      }
    }
    throw new Error(lastError || 'Telegram send failed');
  }
}

export function chunkHtml(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const out: string[] = [];
  let current = '';
  for (const block of text.split('\n\n')) {
    if (current.length + block.length + 2 > max && current !== '') {
      out.push(current);
      current = '';
    }
    current = current === '' ? block : `${current}\n\n${block}`;
  }
  if (current !== '') out.push(current);
  return out;
}
