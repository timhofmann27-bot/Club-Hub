import test from 'node:test';
import assert from 'node:assert/strict';
import { readSseEvents } from '../src/lib/sse.ts';

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

async function collect(chunks: string[]) {
  const events = [];
  for await (const event of readSseEvents(streamOf(chunks))) events.push(event);
  return events;
}

test('SSE reader joins events split across chunk boundaries', async () => {
  const events = await collect([
    'data: {"a":',
    '1}\n\nda',
    'ta: {"a":2}\n\n',
  ]);
  assert.deepEqual(events, [
    { event: 'message', data: '{"a":1}' },
    { event: 'message', data: '{"a":2}' },
  ]);
});

test('SSE reader keeps named events, joins multi-line data and skips comments', async () => {
  const events = await collect([
    ': keep-alive\n\n',
    'event: delta\ndata: erste\ndata: zweite\n\n',
    'event: done\ndata: {}\n\n',
  ]);
  assert.deepEqual(events, [
    { event: 'delta', data: 'erste\nzweite' },
    { event: 'done', data: '{}' },
  ]);
});

test('SSE reader handles CRLF and a missing trailing blank line', async () => {
  const events = await collect(['data: eins\r\n\r\ndata: zwei\n']);
  assert.deepEqual(events, [
    { event: 'message', data: 'eins' },
    { event: 'message', data: 'zwei' },
  ]);
});

test('SSE reader cancels the source when the consumer stops early', async () => {
  let cancelled = false;
  const encoder = new TextEncoder();
  // Left open on purpose: cancelling a closed stream never reaches the source.
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode('data: eins\n\ndata: zwei\n\n'));
    },
    cancel() { cancelled = true; },
  });

  for await (const event of readSseEvents(body)) {
    assert.equal(event.data, 'eins');
    break;
  }
  assert.equal(cancelled, true);
});
