import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deliverPending, MAX_ATTEMPTS, MAX_AGE_HOURS } from '../src/telegram/deliver.ts';
import type { Store } from '../src/db/index.ts';

interface Row { id: string; body: string; attempts: number }

function fakeStore(queue: Row[], hooks: Partial<Record<'expire' | 'read' | 'sent' | 'failed', () => never>> = {}) {
  const calls = { sent: [] as string[], failed: [] as { id: string; error: string }[], expired: 0 };
  const store = {
    async expireStaleBriefs(maxAttempts: number, maxAgeHours: number) {
      hooks.expire?.();
      assert.equal(maxAttempts, MAX_ATTEMPTS);
      assert.equal(maxAgeHours, MAX_AGE_HOURS);
      calls.expired += 1;
      return 0;
    },
    async pendingBriefs() { hooks.read?.(); return queue; },
    async markBriefSent(id: string) { hooks.sent?.(); calls.sent.push(id); },
    async markBriefFailed(id: string, error: string) { hooks.failed?.(); calls.failed.push({ id, error }); },
  } as unknown as Store;
  return { store, calls };
}

const original = globalThis.fetch;
function stubFetch(impl: () => Promise<Response>) { globalThis.fetch = impl as typeof fetch; }
function restore() { globalThis.fetch = original; }

test('a send failure is recorded and never thrown', async () => {
  const { store, calls } = fakeStore([{ id: '1', body: 'hello', attempts: 0 }]);
  stubFetch(async () => { throw new Error('connect ETIMEDOUT 149.154.166.110:443'); });
  try {
    const r = await deliverPending(store, '123456:AAAA', '42');
    assert.equal(r.sent, 0);
    assert.equal(r.failed, 1);
    assert.match(r.lastError ?? '', /ETIMEDOUT/);
    assert.equal(calls.failed[0]?.id, '1');
  } finally { restore(); }
});

test('a token leaked into an error message is redacted', async () => {
  const { store, calls } = fakeStore([{ id: '1', body: 'x', attempts: 0 }]);
  stubFetch(async () => { throw new Error('failed https://api.telegram.org/bot987654321:AAHsecretTOKENvalue/sendMessage'); });
  try {
    const r = await deliverPending(store, '987654321:AAHsecretTOKENvalue', '42');
    assert.doesNotMatch(r.lastError ?? '', /AAHsecretTOKENvalue/);
    assert.match(r.lastError ?? '', /bot<redacted>/);
    assert.doesNotMatch(calls.failed[0]?.error ?? '', /AAHsecretTOKENvalue/);
  } finally { restore(); }
});

test('the queue stops after the first failure rather than burning every budget', async () => {
  const { store, calls } = fakeStore([
    { id: '1', body: 'a', attempts: 0 },
    { id: '2', body: 'b', attempts: 0 },
    { id: '3', body: 'c', attempts: 0 },
  ]);
  stubFetch(async () => { throw new Error('network down'); });
  try {
    await deliverPending(store, '1:AAA', '42');
    assert.equal(calls.failed.length, 1, 'only the first should have consumed an attempt');
  } finally { restore(); }
});

test('a successful run drains the whole queue', async () => {
  const { store, calls } = fakeStore([
    { id: '1', body: 'a', attempts: 2 },
    { id: '2', body: 'b', attempts: 0 },
  ]);
  stubFetch(async () => new Response('{"ok":true}', { status: 200 }));
  try {
    const r = await deliverPending(store, '1:AAA', '42');
    assert.equal(r.sent, 2);
    assert.deepEqual(calls.sent, ['1', '2']);
  } finally { restore(); }
});

test('missing credentials is reported, not thrown, and nothing is attempted', async () => {
  const { store, calls } = fakeStore([{ id: '1', body: 'a', attempts: 0 }]);
  const r = await deliverPending(store, undefined, undefined);
  assert.equal(r.sent, 0);
  assert.equal(r.failed, 0);
  assert.match(r.lastError ?? '', /unset/);
  assert.equal(calls.sent.length + calls.failed.length, 0);
});

test('a database failure while reading the queue does not throw', async () => {
  const { store } = fakeStore([], { read: () => { throw new Error('connection refused'); } });
  const r = await deliverPending(store, '1:AAA', '42');
  assert.equal(r.sent, 0);
  assert.match(r.lastError ?? '', /queue read failed/);
});

test('a database failure while recording a failure still does not throw', async () => {
  const { store } = fakeStore([{ id: '1', body: 'a', attempts: 0 }], { failed: () => { throw new Error('db gone'); } });
  stubFetch(async () => { throw new Error('send failed'); });
  try {
    const r = await deliverPending(store, '1:AAA', '42');
    assert.equal(r.failed, 1);
  } finally { restore(); }
});
