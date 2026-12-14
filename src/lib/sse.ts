/**
 * Minimal Server-Sent-Events reader, shared by the server (which parses the
 * AI gateway's OpenAI-style chunk stream) and the browser (which parses our
 * own /messages/stream endpoint).
 *
 * Chunk boundaries never line up with event boundaries, so the buffer is kept
 * across reads and only complete events (terminated by a blank line) are
 * emitted. Breaking out of the loop cancels the underlying reader.
 */

export type SseEvent = {
  /** The `event:` field, or 'message' when the producer omits it. */
  event: string;
  /** All `data:` lines of one event, joined with newlines. */
  data: string;
};

export async function* readSseEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<SseEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const raw = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const parsed = parseEvent(raw);
        if (parsed) yield parsed;
        boundary = buffer.indexOf('\n\n');
      }
    }

    // A producer that ends without the final blank line still has one event left.
    const trailing = parseEvent(buffer);
    if (trailing) yield trailing;
  } finally {
    await reader.cancel().catch(() => { /* already closed */ });
  }
}

function parseEvent(raw: string): SseEvent | null {
  let event = 'message';
  const data: string[] = [];

  for (const line of raw.split('\n')) {
    // Comment lines (': keep-alive') carry no fields.
    if (!line || line.startsWith(':')) continue;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
  }

  return data.length ? { event, data: data.join('\n') } : null;
}
