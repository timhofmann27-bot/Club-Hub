import test from 'node:test';
import assert from 'node:assert/strict';
import { calcOrder, formatEuro } from '../src/lib/merchPricing.ts';

const shirt = { unit_price_cents: 2000, qty: 1 }; // 20 €
const sticker = { unit_price_cents: 150, qty: 4 }; // 6 €

test('ohne Coins: Summe = Gesamtbetrag', () => {
  const r = calcOrder([shirt, sticker], 0, 5000, 100, 50);
  assert.equal(r.subtotal_cents, 2600);
  assert.equal(r.coins_used, 0);
  assert.equal(r.discount_cents, 0);
  assert.equal(r.total_cents, 2600);
});

test('100 Coins = 1 €: 500 Coins geben 5 € Rabatt', () => {
  const r = calcOrder([shirt], 500, 5000, 100, 50);
  assert.equal(r.coins_used, 500);
  assert.equal(r.discount_cents, 500);
  assert.equal(r.total_cents, 1500);
});

test('Obergrenze 50 % greift', () => {
  const r = calcOrder([shirt], 999999, 999999, 100, 50);
  assert.equal(r.max_coins, 1000);
  assert.equal(r.coins_used, 1000);
  assert.equal(r.discount_cents, 1000);
  assert.equal(r.total_cents, 1000);
});

test('nicht mehr Coins als Guthaben', () => {
  const r = calcOrder([shirt], 800, 300, 100, 50);
  assert.equal(r.max_coins, 300);
  assert.equal(r.coins_used, 300);
  assert.equal(r.total_cents, 1700);
});

test('nur ganze Cent, keine überschüssigen Coins (Kurs 300 Coins = 1 €)', () => {
  const r = calcOrder([shirt], 1000, 1000, 300, 50);
  // 1000 Coins → 333,33 Cent → 333 Cent Rabatt, dafür nötig 999 Coins
  assert.equal(r.discount_cents, 333);
  assert.equal(r.coins_used, 999);
  assert.equal(r.total_cents, 1667);
});

test('Kurs 50 Coins = 1 €: 1 Coin = 2 Cent', () => {
  const r = calcOrder([sticker], 75, 75, 50, 100);
  assert.equal(r.discount_cents, 150);
  assert.equal(r.coins_used, 75);
  assert.equal(r.total_cents, 450);
});

test('ungültige Eingaben: nie negativ, nie mehr Rabatt als Summe', () => {
  assert.equal(calcOrder([shirt], -50, 1000, 100, 50).coins_used, 0);
  assert.equal(calcOrder([shirt], 500, 1000, 0, 50).discount_cents, 0);
  assert.equal(calcOrder([shirt], 500, 1000, 100, 0).discount_cents, 0);
  const all = calcOrder([shirt], 99999, 99999, 100, 250); // >100 % wird auf 100 % begrenzt
  assert.equal(all.total_cents, 0);
  assert.equal(all.coins_used, 2000);
  assert.equal(calcOrder([{ unit_price_cents: -100, qty: 3 }], 0, 0, 100, 50).total_cents, 0);
});

test('Euro-Format', () => {
  assert.match(formatEuro(1999), /19,99\s?€/);
});

import { parseEuroInput, centsToInput } from '../src/lib/merchPricing.ts';

test('Euro-Eingabe parsen', () => {
  assert.equal(parseEuroInput('12,50'), 1250);
  assert.equal(parseEuroInput('12.5'), 1250);
  assert.equal(parseEuroInput('12 €'), 1200);
  assert.equal(parseEuroInput(' 3 '), 300);
  assert.equal(parseEuroInput('0'), 0);
  assert.equal(parseEuroInput('0,99'), 99);
  assert.equal(parseEuroInput('-1'), null);
  assert.equal(parseEuroInput('abc'), null);
  assert.equal(parseEuroInput(''), null);
  assert.equal(parseEuroInput('1,234'), null);
  assert.equal(parseEuroInput('5000'), null);
  assert.equal(centsToInput(1250), '12,50');
});
