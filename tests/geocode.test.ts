/**
 * Tests for the multi-candidate geocoding strategy used by `fetchWeather`
 * in src/lib/weather.ts and mirrored by the Python cronjob
 * /root/.hermes/bin/weather-watch.
 *
 * We test the pure function `buildGeocodeCandidates` which generates the
 * ordered list of lookup strings. The fetch + dedup + population-sort
 * logic is also tested via `geocodeAndRank` which takes an injectable
 * fetcher (so we never need to hit the real Open-Meteo API in unit tests).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGeocodeCandidates,
  geocodeAndRank,
  type GeoFetcher,
} from '../src/lib/weather.ts';

// ---------------------------------------------------------------------------
// buildGeocodeCandidates — pure, no fetch
// ---------------------------------------------------------------------------

test('buildGeocodeCandidates: empty string returns empty array', () => {
  assert.deepEqual(buildGeocodeCandidates(''), []);
});

test('buildGeocodeCandidates: single word returned once (no dedup noise)', () => {
  const out = buildGeocodeCandidates('Berlin');
  assert.ok(out.includes('Berlin'), 'must include the full input');
  // dedup — "Berlin" only once
  assert.equal(out.filter((c) => c.toLowerCase() === 'berlin').length, 1);
});

test('buildGeocodeCandidates: "Treffpunkt: Spielplatz hinter REWE, Berlin" yields "Berlin" as last part', () => {
  // comma-split on the original input
  const out = buildGeocodeCandidates(
    'Treffpunkt: Spielplatz hinter REWE, Berlin'
  );
  assert.ok(
    out.includes('Berlin'),
    `Expected "Berlin" as fallback on last comma-part, got: ${JSON.stringify(out)}`
  );
  // The full input should also be tried first
  assert.equal(out[0], 'Treffpunkt: Spielplatz hinter REWE, Berlin');
});

test('buildGeocodeCandidates: "Bernau bei Berlin, Brandenburger Str. 5" yields "Bernau bei Berlin"', () => {
  // The relevant geocodable part is "Bernau bei Berlin" (last comma-part).
  // Open-Meteo resolves this correctly; a raw "Bernau" or "Berlin" should NOT
  // be the *first* geocode attempt because that picks the wrong city.
  const out = buildGeocodeCandidates('Bernau bei Berlin, Brandenburger Str. 5');
  assert.ok(
    out.includes('Bernau bei Berlin'),
    `Expected "Bernau bei Berlin" as a candidate, got: ${JSON.stringify(out)}`
  );
  // full string tried first
  assert.equal(out[0], 'Bernau bei Berlin, Brandenburger Str. 5');
});

test('buildGeocodeCandidates: duplicates are removed (case-insensitive)', () => {
  // "Berlin" already appears as the full input AND as a word; the
  // function must dedupe to avoid wasted fetches.
  const out = buildGeocodeCandidates('Berlin');
  const lowered = out.map((s) => s.toLowerCase());
  const firstBerlin = lowered.indexOf('berlin');
  const lastBerlin = lowered.lastIndexOf('berlin');
  assert.equal(firstBerlin, lastBerlin, `Duplicates present: ${JSON.stringify(out)}`);
});

test('buildGeocodeCandidates: no candidate shorter than 2 chars', () => {
  // A 1-char name is rejected by Open-Meteo — don't waste a request.
  const out = buildGeocodeCandidates('A B');
  for (const c of out) {
    assert.ok(c.length >= 2, `Found too-short candidate "${c}" in ${JSON.stringify(out)}`);
  }
});

test('buildGeocodeCandidates: pure function — same input gives same output', () => {
  const a = buildGeocodeCandidates('Brandenburger Str. 5, Bernau bei Berlin');
  const b = buildGeocodeCandidates('Brandenburger Str. 5, Bernau bei Berlin');
  assert.deepEqual(a, b);
});

test('buildGeocodeCandidates: "Potsdam, Berliner Str. 12" — full input first, last part second', () => {
  // The first two candidates MUST be:
  //   1. the full location string (best case: street + city resolves)
  //   2. the city "Potsdam" (last comma part — when street isn't in OSM)
  // Anything that returns "Berlin" as the primary candidate here would be wrong.
  const out = buildGeocodeCandidates('Potsdam, Berliner Str. 12');
  assert.equal(out[0], 'Potsdam, Berliner Str. 12');
  assert.ok(
    out.indexOf('Potsdam') < out.indexOf('Berlin') || !out.includes('Berlin'),
    `City fallback "Potsdam" must come before any "Berlin" word: ${JSON.stringify(out)}`
  );
});

test('buildGeocodeCandidates: 3-word input includes first-2-words and last-2-words', () => {
  const out = buildGeocodeCandidates('Bernau bei Berlin');
  assert.ok(out.includes('Bernau bei'), `Expected "Bernau bei", got: ${JSON.stringify(out)}`);
  assert.ok(out.includes('bei Berlin'), `Expected "bei Berlin", got: ${JSON.stringify(out)}`);
});

// ---------------------------------------------------------------------------
// geocodeAndRank — population ranking, mocked fetcher
// ---------------------------------------------------------------------------

test('geocodeAndRank: returns the candidate with the highest population', async () => {
  // Both "Berlin" and "Bernau bei Berlin" hit something; the higher-population
  // result must win. Population: Berlin ~3.6M, Bernau ~40k.
  const fetcher: GeoFetcher = async (name) => {
    if (name === 'Berlin') {
      return { latitude: 52.52, longitude: 13.405, population: 3_600_000, name };
    }
    if (name === 'Bernau bei Berlin') {
      return { latitude: 52.68, longitude: 13.59, population: 40_000, name };
    }
    return null;
  };
  const result = await geocodeAndRank(
    'Brandenburger Str. 5, Bernau bei Berlin',
    fetcher
  );
  assert.ok(result !== null);
  assert.equal(result!.name, 'Berlin');
  assert.equal(result!.population, 3_600_000);
});

test('geocodeAndRank: returns null when no candidate matches', async () => {
  const fetcher: GeoFetcher = async () => null;
  const result = await geocodeAndRank('UnbekannterOrt12345', fetcher);
  assert.equal(result, null);
});

test('geocodeAndRank: empty input returns null without calling fetcher', async () => {
  let calls = 0;
  const fetcher: GeoFetcher = async () => {
    calls += 1;
    return null;
  };
  const result = await geocodeAndRank('', fetcher);
  assert.equal(result, null);
  assert.equal(calls, 0, 'fetcher must not be called for empty input');
});

test('geocodeAndRank: fetches each deduped candidate in parallel', async () => {
  const seen: string[] = [];
  const fetcher: GeoFetcher = async (name) => {
    seen.push(name);
    return null;
  };
  await geocodeAndRank('Berlin, Berlin', fetcher);
  // "Berlin, Berlin" -> ["Berlin, Berlin", "Berlin"]; "Berlin" appears twice
  // in the raw list (last part, last word) but should be deduped before fetch.
  assert.equal(seen.filter((s) => s === 'Berlin').length, 1, 'Berlin must be fetched once');
  assert.ok(seen.includes('Berlin, Berlin'));
});
