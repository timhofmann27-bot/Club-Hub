import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LOGIN_REWARD_COINS,
  CHECKIN_REWARD_COINS,
  COIN_EARN_HINT,
} from '../src/lib/coinRewards.ts';

test('Variante 1: Login 20/Tag, Check-in 60/Aktion', () => {
  assert.equal(LOGIN_REWARD_COINS, 20);
  assert.equal(CHECKIN_REWARD_COINS, 60);
});

test('5000 Coins (= 50 € Rabatt) in etwa 6 Monaten erreichbar', () => {
  const daysPerMonth = 30.4;
  const actionsPerMonth = 4.1; // gemessene Aktivität seit Mai 2026
  const perMonth = LOGIN_REWARD_COINS * daysPerMonth + CHECKIN_REWARD_COINS * actionsPerMonth;
  const months = 5000 / perMonth;
  assert.ok(months <= 6, `${months.toFixed(2)} Monate > 6`);
  assert.ok(months > 5, `${months.toFixed(2)} Monate — deutlich unter 6`);
});

test('Hinweistext im Shop zeigt die neue Vergütung', () => {
  assert.match(COIN_EARN_HINT, /\(\+20\)/);
  assert.match(COIN_EARN_HINT, /\(\+60\)/);
});
