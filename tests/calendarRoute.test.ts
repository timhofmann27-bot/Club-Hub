import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import webpush from 'web-push';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

test('GET /api/calendar/events returns the split calendar payload', async () => {
  const originalCwd = process.cwd();
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'club-hub-calendar-route-'));
  const previousEnv = {
    JWT_SECRET: process.env.JWT_SECRET,
    DB_ENCRYPTION_KEY: process.env.DB_ENCRYPTION_KEY,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
    CLUB_HUB_ALLOW_DEV_KEY: process.env.CLUB_HUB_ALLOW_DEV_KEY,
  };
  let server: Server | undefined;

  process.env.JWT_SECRET='***';
  process.env.DB_ENCRYPTION_KEY = 'test-only-db-key-012345678901234567890123456789';
  process.env.ADMIN_PASSWORD='test-o...word';
  const vapidKeys = webpush.generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = vapidKeys.publicKey;
  process.env.VAPID_PRIVATE_KEY = vapidKeys.privateKey;
  process.env.CLUB_HUB_ALLOW_DEV_KEY = '1';
  process.chdir(temporaryRoot);

  try {
    const { apiRouter } = await import('../src/api/index.ts');
    const { getTeamDb } = await import('../src/db/index.ts');
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api', apiRouter);
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve, reject) => {
      server?.once('listening', () => resolve());
      server?.once('error', reject);
    });

    const address = server.address() as AddressInfo;
    const token = jwt.sign(
      { id: (getTeamDb('1').prepare('SELECT person_id AS id FROM admin_users').get() as { id: number }).id, type: 'person' },
      process.env.JWT_SECRET,
      { expiresIn: '5m' },
    );
    const response = await fetch(`http://127.0.0.1:${address.port}/api/calendar/events`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const payload = await response.json() as { single?: unknown; recurring?: unknown };

    assert.equal(response.status, 200);
    assert.ok(Array.isArray(payload.single));
    assert.ok(Array.isArray(payload.recurring));
  } finally {
    await new Promise<void>((resolve) => server?.close(() => resolve()) ?? resolve());
    process.chdir(originalCwd);
    rmSync(temporaryRoot, { recursive: true, force: true });
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
