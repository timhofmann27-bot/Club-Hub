import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HEAT_LEVEL_THRESHOLDS,
  HEAT_TIPS,
  getHeatLevel,
  getHeatTips,
} from '../src/lib/heatTips.ts';

test('HEAT_LEVEL_THRESHOLDS sind aufsteigend sortiert', () => {
  assert.deepEqual(HEAT_LEVEL_THRESHOLDS, [
    { level: 'warm', minTemp: 30 },
    { level: 'hot', minTemp: 33 },
    { level: 'extreme', minTemp: 36 },
  ]);
});

test('getHeatLevel: 25°C ist kein Hitze-Level', () => {
  assert.equal(getHeatLevel(25), null);
  assert.equal(getHeatLevel(29), null);
});

test('getHeatLevel: 30°C = warm', () => {
  assert.equal(getHeatLevel(30), 'warm');
  assert.equal(getHeatLevel(32), 'warm');
});

test('getHeatLevel: 33°C = hot', () => {
  assert.equal(getHeatLevel(33), 'hot');
  assert.equal(getHeatLevel(35), 'hot');
});

test('getHeatLevel: 36°C = extreme', () => {
  assert.equal(getHeatLevel(36), 'extreme');
  assert.equal(getHeatLevel(40), 'extreme');
});

test('HEAT_TIPS hat Einträge für alle drei Level', () => {
  assert.ok(Array.isArray(HEAT_TIPS.warm));
  assert.ok(Array.isArray(HEAT_TIPS.hot));
  assert.ok(Array.isArray(HEAT_TIPS.extreme));
  assert.ok(HEAT_TIPS.warm.length >= 1, 'warm braucht mindestens 1 Tipp');
  assert.ok(HEAT_TIPS.hot.length >= 2, 'hot braucht mindestens 2 Tipps');
  assert.ok(HEAT_TIPS.extreme.length >= 3, 'extreme braucht mindestens 3 Tipps');
});

test('getHeatTips("warm") bei 0% Regen enthält UV-Hinweis', () => {
  const tips = getHeatTips('warm', { rainProb: 0 });
  const hasUvHint = tips.some((t) => /sonnenschutz|sun|uv/i.test(t));
  assert.ok(hasUvHint, `Erwarte UV/Sonnenschutz-Hinweis bei warm+trocken, bekam: ${JSON.stringify(tips)}`);
});

test('getHeatTips("warm") bei 80% Regen enthält KEINEN UV-Hinweis', () => {
  const tips = getHeatTips('warm', { rainProb: 80 });
  const hasUvHint = tips.some((t) => /sonnenschutz|sun|uv/i.test(t));
  assert.ok(!hasUvHint, `Erwarte keinen UV-Hinweis bei warm+regen, bekam: ${JSON.stringify(tips)}`);
});

test('getHeatTips("hot") liefert mindestens Wasser+Tropf-Tipps', () => {
  const tips = getHeatTips('hot', { rainProb: 50 });
  const hasWater = tips.some((t) => /wasser/i.test(t));
  assert.ok(hasWater);
});

test('getHeatTips("extreme") nennt Sicherheits-Hinweise (Kreislauf/Hitzschlag)', () => {
  const tips = getHeatTips('extreme', { rainProb: 0 });
  const hasSafety = tips.some((t) => /kreislauf|hitzschlag|sofort|symptom/i.test(t));
  assert.ok(hasSafety, `Erwarte Sicherheits-Hinweis bei extreme, bekam: ${JSON.stringify(tips)}`);
});

test('getHeatTips gibt bei rainProb undefined keine Warnung', () => {
  const tips = getHeatTips('warm', {});
  assert.ok(Array.isArray(tips));
  assert.ok(tips.length >= 1);
});

test('getHeatTips default-Parameter rainProb=50 macht keine Sonderbehandlung', () => {
  const tipsWithDefault = getHeatTips('warm');
  const tipsWith50 = getHeatTips('warm', { rainProb: 50 });
  assert.deepEqual(tipsWithDefault, tipsWith50);
});