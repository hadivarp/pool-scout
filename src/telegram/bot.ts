export class TelegramBot {
  readonly token: string;
  readonly chatId: string;
  constructor(token: string, chatId: string) {
    this.token = token;
    this.chatId = chatId;
  }

  async send(html: string): Promise<void> {
    // Telegram caps a message at 4096 characters; split on blank lines so a
    // pool's findings are never cut in half.
    for (const chunk of chunkHtml(html, 3800)) {
      const res = await fetch(`https://api.telegram.org/bot${this.token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: this.chatId, text: chunk, parse_mode: 'HTML', disable_web_page_preview: true }),
      });
      if (!res.ok) throw new Error(`Telegram ${res.status}: ${await res.text()}`);
    }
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
