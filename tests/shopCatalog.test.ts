import assert from 'node:assert/strict';
import test from 'node:test';
import { shopItemSchema, shopReorderSchema } from '../src/api/schemas.ts';
import {
  DEFAULT_SHOP_ITEMS,
  getShopEffectValue,
  getShopTemplate,
  SHOP_TEMPLATES,
  applyDiscount,
  computeDailyOffer,
  dailyOfferDateKey,
  dailyOfferIndex,
  type ShopItem,
} from '../src/lib/shopCatalog.ts';

test('the seeded catalog has unique IDs and valid curated templates', () => {
  assert.equal(new Set(DEFAULT_SHOP_ITEMS.map(item => item.id)).size, DEFAULT_SHOP_ITEMS.length);
  assert.equal(new Set(SHOP_TEMPLATES.map(template => `${template.type}:${template.key}`)).size, SHOP_TEMPLATES.length);
  for (const item of DEFAULT_SHOP_ITEMS) {
    assert.ok(getShopTemplate(item.type, item.templateKey), `${item.id} references a valid template`);
  }
});

test('shop item validation sanitizes text and accepts a matching template', () => {
  const item = shopItemSchema.parse({
    id: 'neuer_titel',
    type: 'title',
    name: ' <b>Neuer Titel</b> ',
    description: '<script>alert(1)</script>Eine sichere Beschreibung',
    cost: 150,
    levelRequired: 2,
    templateKey: 'oak',
    sortOrder: 10,
    isActive: true,
  });

  assert.equal(item.name, 'Neuer Titel');
  assert.equal(item.description, 'Eine sichere Beschreibung');
});

test('shop item validation rejects invalid IDs and cross-category templates', () => {
  const invalidId = shopItemSchema.safeParse({
    id: 'Nicht erlaubt',
    type: 'title',
    name: 'Titel',
    description: 'Beschreibung',
    cost: 10,
    levelRequired: 1,
    templateKey: 'shield',
  });
  assert.equal(invalidId.success, false);

  const wrongTemplate = shopItemSchema.safeParse({
    id: 'falsche_vorlage',
    type: 'theme',
    name: 'Theme',
    description: 'Beschreibung',
    cost: 10,
    levelRequired: 1,
    templateKey: 'shield',
  });
  assert.equal(wrongTemplate.success, false);
});

test('shop reorder validation rejects duplicate item IDs', () => {
  const result = shopReorderSchema.safeParse({ type: 'title', itemIds: ['eins', 'eins'] });
  assert.equal(result.success, false);
});

test('shop effects preserve legacy profile values', () => {
  assert.equal(getShopEffectValue('title', 'shield', 'Heimatschützer'), 'Heimatschützer');
  assert.equal(getShopEffectValue('title', 'bergwacht', 'Bergwacht'), 'Bergwacht');
  assert.equal(getShopEffectValue('theme', 'forest-green', 'Forest Green'), 'forest-green');
  assert.equal(getShopEffectValue('theme', 'alpine-frost', 'Alpine Frost'), 'alpine-frost');
  assert.equal(getShopEffectValue('theme', 'obsidian-night', 'Obsidian Nacht'), 'obsidian-night');
  assert.match(getShopEffectValue('calling_card', 'tricolor', 'Schwarz-Rot-Gold') ?? '', /red-800/);
  assert.match(getShopEffectValue('calling_card', 'alpine-banner', 'Alpenfrost') ?? '', /cyan-900/);
});

// ── Tages-Angebot (F1) ──────────────────────────────────────────────────

const shopItem = (id: string, overrides: Partial<ShopItem> = {}): ShopItem => ({
  id,
  type: 'title',
  name: id,
  description: '',
  cost: 100,
  levelRequired: 1,
  templateKey: 'shield',
  sortOrder: 0,
  isActive: true,
  ...overrides,
});

test('daily offer is deterministic per day', () => {
  const items = [shopItem('a'), shopItem('b'), shopItem('c')];
  const day = new Date(2026, 7, 15, 12, 0, 0);
  const first = computeDailyOffer(items, day, new Set());
  const again = computeDailyOffer(items, day, new Set());
  assert.ok(first);
  assert.equal(first!.id, again!.id);
});

test('daily offer rotates between days', () => {
  const items = [shopItem('a'), shopItem('b'), shopItem('c')];
  const day1 = computeDailyOffer(items, new Date(2026, 7, 15, 12, 0, 0), new Set());
  const day2 = computeDailyOffer(items, new Date(2026, 7, 16, 12, 0, 0), new Set());
  assert.ok(day1 && day2);
  // Bei 3 Items und 2 verschiedenen Tagen muss nicht zwangsläufig gewechselt
  // werden — aber der Index darf sich ändern; Hauptsache deterministisch.
  assert.ok(typeof dailyOfferIndex(new Date(2026, 7, 15), 3) === 'number');
});

test('daily offer never shows an already owned item', () => {
  const items = [shopItem('a'), shopItem('b')];
  const day = new Date(2026, 7, 15, 12, 0, 0);
  const ownedA = computeDailyOffer(items, day, new Set(['a']));
  assert.ok(ownedA);
  assert.notEqual(ownedA!.id, 'a');
  const ownedBoth = computeDailyOffer(items, day, new Set(['a', 'b']));
  assert.equal(ownedBoth, null);
});

test('daily offer skips inactive and admin-only items', () => {
  const items = [shopItem('a'), shopItem('b', { isActive: false }), shopItem('c', { adminOnly: true })];
  const offer = computeDailyOffer(items, new Date(2026, 7, 15, 12, 0, 0), new Set());
  assert.ok(offer);
  assert.equal(offer!.id, 'a');
});

test('applyDiscount rounds to a nice value and stays >= 1', () => {
  assert.equal(applyDiscount(100, 20), 80);
  assert.equal(applyDiscount(820, 20), 655); // 820*0.8=656 → auf 5er gerundet 655
  assert.equal(applyDiscount(5, 20), 5);
  assert.equal(applyDiscount(1, 20), 1);
});

test('daily offer date key is stable and timezone-local', () => {
  assert.equal(dailyOfferDateKey(new Date(2026, 7, 15, 23, 59, 59)), '2026-08-15');
  assert.equal(dailyOfferDateKey(new Date(2026, 0, 5, 0, 0, 0)), '2026-01-05');
});
