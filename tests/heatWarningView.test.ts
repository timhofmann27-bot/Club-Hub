import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHeatBannerContent,
  buildHeatInlineContent,
  type HeatWarningViewContent,
} from '../src/lib/heatWarningView.ts';

test('buildHeatBannerContent: gibt null zurück bei tempMax < 30', () => {
  assert.equal(buildHeatBannerContent({ tempMax: 25 }), null);
  assert.equal(buildHeatBannerContent({ tempMax: 29 }), null);
  assert.equal(buildHeatBannerContent({ tempMax: -5 }), null);
});

test('buildHeatBannerContent: liefert Level "warm" bei 30-32°C', () => {
  const result = buildHeatBannerContent({ tempMax: 30 });
  assert.ok(result, 'Banner muss für 30°C Inhalt liefern');
  assert.equal(result!.level, 'warm');
  assert.equal(result!.label, 'Wärme');
  assert.equal(result!.title, 'Warmes Wetter erwartet');
});

test('buildHeatBannerContent: liefert Level "hot" bei 33-35°C', () => {
  const result = buildHeatBannerContent({ tempMax: 35 });
  assert.ok(result);
  assert.equal(result!.level, 'hot');
  assert.equal(result!.label, 'Hitze');
  assert.equal(result!.title, 'Heißes Wetter erwartet');
});

test('buildHeatBannerContent: liefert Level "extreme" ab 36°C', () => {
  const result = buildHeatBannerContent({ tempMax: 36 });
  assert.ok(result);
  assert.equal(result!.level, 'extreme');
  assert.equal(result!.label, 'Extreme Hitze');
  assert.equal(result!.title, 'Extreme Hitze erwartet');
});

test('buildHeatBannerContent: nutzt HEAT_TIPS aus heatTips.ts für Tipps', () => {
  const extreme = buildHeatBannerContent({ tempMax: 40 });
  assert.ok(extreme);
  // HEAT_TIPS.extreme hat 3 Einträge — Banner muss alle zeigen (keine Kürzung).
  assert.ok(extreme!.tips.length >= 3, `extreme braucht ≥ 3 Tipps, bekam: ${extreme!.tips.length}`);
  assert.ok(
    extreme!.tips.some((t) => /Wasser/i.test(t)),
    'extreme-Tipps müssen Wasser erwähnen (aus HEAT_TIPS)'
  );

  const hot = buildHeatBannerContent({ tempMax: 34 });
  assert.ok(hot);
  assert.ok(
    hot!.tips.some((t) => /Wasser/i.test(t)),
    'hot-Tipps müssen Wasser erwähnen'
  );
});

test('buildHeatBannerContent: ergänzt UV-Hinweis bei warm/hot und rainProb < 20', () => {
  const warmDry = buildHeatBannerContent({ tempMax: 31, rainProb: 5 });
  assert.ok(warmDry);
  const hasUv = warmDry!.tips.some((t) => /sonnenschutz|sun|uv/i.test(t));
  assert.ok(hasUv, `Erwarte UV-Hinweis bei warm+trocken, bekam: ${JSON.stringify(warmDry!.tips)}`);

  const hotDry = buildHeatBannerContent({ tempMax: 34, rainProb: 10 });
  assert.ok(hotDry);
  assert.ok(
    hotDry!.tips.some((t) => /sonnenschutz|sun|uv/i.test(t)),
    'hot+trocken muss UV-Hinweis haben'
  );
});

test('buildHeatBannerContent: ergänzt KEINEN UV-Hinweis bei extreme (auch ohne Regen)', () => {
  const extremeDry = buildHeatBannerContent({ tempMax: 38, rainProb: 0 });
  assert.ok(extremeDry);
  const isExtremeFromSource =
    extremeDry!.level === 'extreme' &&
    !extremeDry!.tips.some((t) => /^Kaum Regen/i.test(t));
  assert.ok(
    isExtremeFromSource,
    'extreme darf den generischen "Kaum Regen"-Hinweis NICHT anhängen (Tipps dort sind explizit genug)'
  );
});

test('buildHeatBannerContent: ergänzt KEINEN UV-Hinweis bei rainProb >= 20', () => {
  const wet = buildHeatBannerContent({ tempMax: 34, rainProb: 80 });
  assert.ok(wet);
  assert.ok(
    !wet!.tips.some((t) => /^Kaum Regen/i.test(t)),
    `Bei 80% Regen kein Kaum-Regen-Hinweis, bekam: ${JSON.stringify(wet!.tips)}`
  );
});

test('buildHeatBannerContent: schließt location in den Titel ein', () => {
  const result = buildHeatBannerContent({ tempMax: 32, location: 'Berlin' });
  assert.ok(result);
  assert.match(result!.titleWithLocation!, /Berlin/);
});

test('buildHeatBannerContent: liefert colorTokens je Level', () => {
  for (const t of [30, 33, 36] as const) {
    const result = buildHeatBannerContent({ tempMax: t });
    assert.ok(result);
    assert.ok(result!.colorTokens, `colorTokens fehlt für tempMax=${t}`);
    assert.ok(typeof result!.colorTokens.bg === 'string');
    assert.ok(typeof result!.colorTokens.border === 'string');
    assert.ok(typeof result!.colorTokens.iconBg === 'string');
    assert.ok(typeof result!.colorTokens.title === 'string');
    assert.ok(typeof result!.colorTokens.tip === 'string');
  }
});

test('buildHeatBannerContent: berechnet roundedTempMax korrekt', () => {
  const result = buildHeatBannerContent({ tempMax: 34.6 });
  assert.ok(result);
  assert.equal(result!.roundedTempMax, 35);
});

test('buildHeatBannerContent: berechnet nightRecoveryHinweis bei tempMin >= 20', () => {
  const result = buildHeatBannerContent({ tempMax: 33, tempMin: 22 });
  assert.ok(result);
  assert.ok(result!.nightRecovery, 'nightRecovery-Hinweis muss vorhanden sein');
  assert.match(result!.nightRecovery!, /22/);
});

test('buildHeatBannerContent: KEIN nightRecovery-Hinweis bei tempMin < 20', () => {
  const result = buildHeatBannerContent({ tempMax: 33, tempMin: 15 });
  assert.ok(result);
  assert.equal(result!.nightRecovery, null);
});

test('buildHeatInlineContent: gibt null zurück bei tempMax < 30', () => {
  assert.equal(buildHeatInlineContent({ tempMax: 25 }), null);
});

test('buildHeatInlineContent: kompakte Darstellung mit reduzierten Tipps (max 3)', () => {
  const extreme = buildHeatInlineContent({ tempMax: 38 });
  assert.ok(extreme);
  // Inline-Variante darf Banner-Variante um nichts erweitern, aber max 3 sichtbar.
  assert.ok(extreme!.tips.length <= 3, `inline darf max 3 Tipps zeigen, bekam: ${extreme!.tips.length}`);
  // Aber: alle extrem-Tipps müssen mindestens enthalten sein (mind. Wasser).
  assert.ok(
    extreme!.tips.some((t) => /Wasser/i.test(t)),
    'inline muss Wasser-Tipp zeigen'
  );
});

test('buildHeatInlineContent: propagiert level und title aus buildHeatBannerContent', () => {
  const result = buildHeatInlineContent({ tempMax: 34 });
  assert.ok(result);
  assert.equal(result!.level, 'hot');
  assert.equal(result!.label, 'Hitze');
});

test('buildHeatInlineContent: kein titleWithLocation (Inline zeigt nur label+°C)', () => {
  const result = buildHeatInlineContent({ tempMax: 32, location: 'Hamburg' });
  assert.ok(result);
  assert.equal(result!.titleWithLocation, null);
});

test('buildHeatInlineContent: kein nightRecovery (nur Banner)', () => {
  const result = buildHeatInlineContent({ tempMax: 33, tempMin: 22 });
  assert.ok(result);
  assert.equal(result!.nightRecovery, null);
});

test('buildHeatInlineContent: hat eigenen ariaLive="polite" Token', () => {
  const result = buildHeatInlineContent({ tempMax: 32 });
  assert.ok(result);
  assert.equal(result!.ariaLive, 'polite');
});

test('buildHeatBannerContent: Banner hat ariaLive="assertive" für Screenreader', () => {
  const result = buildHeatBannerContent({ tempMax: 33 });
  assert.ok(result);
  assert.equal(result!.ariaLive, 'assertive');
});
