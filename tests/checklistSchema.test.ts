import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checklistSchema } from '../src/api/schemas.ts';

test('checklistSchema akzeptiert gültige Items mit Standard-Menge 1', () => {
  const result = checklistSchema.parse({
    item_name: 'Biertischgarnitur',
  });
  assert.equal(result.item_name, 'Biertischgarnitur');
  assert.equal(result.quantity, 1);
});

test('checklistSchema übernimmt angegebene Menge', () => {
  const result = checklistSchema.parse({
    item_name: 'Kästen Wasser',
    notes: 'Still und Sprudel',
    quantity: 4,
  });
  assert.equal(result.item_name, 'Kästen Wasser');
  assert.equal(result.notes, 'Still und Sprudel');
  assert.equal(result.quantity, 4);
});

test('checklistSchema bereinigt HTML im Namen und in den Notizen', () => {
  const result = checklistSchema.parse({
    item_name: '<script>alert(1)</script>Grillkohle',
    notes: '<b>2x 10kg</b>',
    quantity: 2,
  });
  assert.equal(result.item_name, 'Grillkohle');
  assert.equal(result.notes, '2x 10kg');
  assert.equal(result.quantity, 2);
});

test('checklistSchema lehnt ungültige Mengen ab', () => {
  assert.throws(() => {
    checklistSchema.parse({
      item_name: 'Zelt',
      quantity: 0,
    });
  });

  assert.throws(() => {
    checklistSchema.parse({
      item_name: 'Zelt',
      quantity: 1000,
    });
  });
});
