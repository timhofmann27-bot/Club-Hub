import { test, expect } from '@playwright/test';
import { readFileSync } from 'fs';
import path from 'path';
import { openTestDb } from './helpers/e2eDb.ts';

/**
 * D3 — Pinnwand-Threads + Reaktionen:
 *  - GET /api/board/posts aggregiert Reaktionen pro Typ ({like, dislike,
 *    heart, fire}) und liefert Kommentare inkl. parent_id
 *  - Kommentar-POST akzeptiert parent_id; Antwort auf Antwort → 400 (1 Ebene)
 *  - /react akzeptiert die neuen Typen heart/fire
 *
 * Seeding direkt über better-sqlite3 (eindeutige Titel, Cleanup am Ende).
 */

const POST_TITLE = 'E2E-D3-Thread-Test';

function loadEnvValue(key: string): string {
  const raw = readFileSync(path.resolve(__dirname, '../../.env.local'), 'utf-8');
  const match = raw.split('\n').find((line) => line.startsWith(`${key}=`));
  if (!match) throw new Error(`${key} fehlt in .env.local`);
  return match.slice(key.length + 1).trim();
}

test.describe('Pinnwand-Threads (D3)', () => {
  let postId = 0;
  let topCommentId = 0;
  let replyCommentId = 0;
  const tempPersonIds: number[] = [];

  test.beforeAll(async () => {
    const db = await openTestDb();
    const post = db.prepare(
      `INSERT INTO board_posts (type, title, content, author_person_id, author_name)
       VALUES ('info', ?, 'D3-Test', 1, 'E2E')`
    ).run(POST_TITLE);
    postId = Number(post.lastInsertRowid);

    const top = db.prepare(
      `INSERT INTO board_post_comments (post_id, person_id, author_name, content, parent_id)
       VALUES (?, 1, 'E2E-Top', 'Top-Level-Kommentar', NULL)`
    ).run(postId);
    topCommentId = Number(top.lastInsertRowid);

    const reply = db.prepare(
      `INSERT INTO board_post_comments (post_id, person_id, author_name, content, parent_id)
       VALUES (?, 1, 'E2E-Reply', 'Antwort auf Top-Level', ?)`
    ).run(postId, topCommentId);
    replyCommentId = Number(reply.lastInsertRowid);

    // board_post_reactions ist UNIQUE(post_id, person_id) → je Typ eine
    // eigene Person anlegen (Reaktionen einer Person können nur tauschen).
    for (const type of ['like', 'heart', 'fire']) {
      const p = db.prepare('INSERT INTO persons (name) VALUES (?)').run(`E2E-D3-${type}`);
      const pid = Number(p.lastInsertRowid);
      tempPersonIds.push(pid);
      db.prepare(
        'INSERT INTO board_post_reactions (post_id, person_id, type) VALUES (?, ?, ?)'
      ).run(postId, pid, type);
    }
    db.close();
  });

  test.afterAll(async () => {
    const db = await openTestDb();
    db.prepare('DELETE FROM board_post_comments WHERE post_id = ?').run(postId);
    db.prepare('DELETE FROM board_post_reactions WHERE post_id = ?').run(postId);
    db.prepare('DELETE FROM board_posts WHERE id = ?').run(postId);
    for (const pid of tempPersonIds) {
      db.prepare('DELETE FROM persons WHERE id = ?').run(pid);
    }
    db.close();
  });

  test('Reaktions-Aggregation, Threads und 1-Ebene-Regel', async ({ context, playwright }) => {
    // CSRF bootstrappen + Admin-Login
    await context.request.get('/api/health');
    const state = await context.request.storageState();
    const csrfToken = state.cookies.find((c) => c.name === 'csrf_token')?.value ?? '';
    expect(csrfToken).not.toBe('');
    const login = await context.request.post('/api/auth/login', {
      data: { username: process.env.ADMIN_USERNAME || 'admin', password: loadEnvValue('ADMIN_PASSWORD') },
    });
    expect(login.status()).toBe(200);

    const csrfHeaders = { 'X-CSRF-Token': csrfToken };

    // --- 1. GET: Reaktions-Zähler pro Typ + Kommentare mit parent_id ---
    const list = await context.request.get('/api/board/posts');
    expect(list.status()).toBe(200);
    const posts = await list.json();
    const post = posts.find((p: any) => p.id === postId);
    expect(post).toBeTruthy();
    expect(post.reactions.like).toBe(1);
    expect(post.reactions.heart).toBe(1);
    expect(post.reactions.fire).toBe(1);
    expect(post.reactions.dislike ?? 0).toBe(0);
    expect(post.comments.length).toBe(2);
    const top = post.comments.find((c: any) => c.id === topCommentId);
    const reply = post.comments.find((c: any) => c.id === replyCommentId);
    expect(top.parent_id).toBeNull();
    expect(reply.parent_id).toBe(topCommentId);

    // --- 2. Reaktion umschalten (Admin reactet fire → +1, nochmal → toggle aus) ---
    const react = await context.request.post(`/api/board/posts/${postId}/react`, {
      data: { type: 'fire' },
      headers: csrfHeaders,
    });
    expect(react.status()).toBe(200);
    let list2 = await context.request.get('/api/board/posts');
    let post2 = (await list2.json()).find((p: any) => p.id === postId);
    expect(post2.reactions.fire).toBe(2); // 1 geseedet + 1 Admin
    expect(post2.my_reaction).toBe('fire');

    const reactOff = await context.request.post(`/api/board/posts/${postId}/react`, {
      data: { type: 'fire' },
      headers: csrfHeaders,
    });
    expect(reactOff.status()).toBe(200);
    list2 = await context.request.get('/api/board/posts');
    post2 = (await list2.json()).find((p: any) => p.id === postId);
    expect(post2.reactions.fire).toBe(1); // nur noch geseedet
    expect(post2.my_reaction).toBeNull();

    // --- 3. Kommentar mit parent_id (1 Ebene) → OK ---
    const replyOk = await context.request.post(`/api/board/posts/${postId}/comment`, {
      data: { content: 'Antwort via API', parent_id: topCommentId },
      headers: csrfHeaders,
    });
    expect(replyOk.status()).toBe(200);
    const replyBody = await replyOk.json();
    expect(replyBody.parent_id).toBe(topCommentId);

    // --- 4. Antwort auf Antwort (2. Ebene) → 400 ---
    const replyDeep = await context.request.post(`/api/board/posts/${postId}/comment`, {
      data: { content: 'zu tief', parent_id: replyCommentId },
      headers: csrfHeaders,
    });
    expect(replyDeep.status()).toBe(400);

    // --- 5. Unbekanntes parent_id → 400 ---
    const replyMissing = await context.request.post(`/api/board/posts/${postId}/comment`, {
      data: { content: 'kaputt', parent_id: 999999 },
      headers: csrfHeaders,
    });
    expect(replyMissing.status()).toBe(400);

    // --- 6. Unbekannter Reaktions-Typ → 400 ---
    const badReact = await context.request.post(`/api/board/posts/${postId}/react`, {
      data: { type: 'lol' },
      headers: csrfHeaders,
    });
    expect(badReact.status()).toBe(400);
  });
});
