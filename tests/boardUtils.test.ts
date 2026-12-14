import test from 'node:test';
import assert from 'node:assert/strict';
import {
  timeAgo,
  parseMarkdownCached,
  getCategoryChipStyle,
  BOARD_CATEGORIES,
  CATEGORY_LABELS,
} from '../src/lib/boardUtils.tsx';

test('boardUtils: BOARD_CATEGORIES und CATEGORY_LABELS sind vollständig synchron', () => {
  assert.equal(BOARD_CATEGORIES.length, 5);
  for (const cat of BOARD_CATEGORIES) {
    assert.equal(CATEGORY_LABELS[cat.key], cat.label);
  }
});

test('boardUtils: getCategoryChipStyle nutzt Theme-Tokens und unterscheidet die Kategorien', () => {
  assert.match(getCategoryChipStyle('info').chipClass, /text-info/);
  assert.match(getCategoryChipStyle('sport').chipClass, /text-sport/);
  assert.match(getCategoryChipStyle('sport').dotClass, /bg-sport/);
  assert.match(getCategoryChipStyle('demo').chipClass, /text-danger/);
  assert.match(getCategoryChipStyle('orga').chipClass, /text-accent/);
  assert.match(getCategoryChipStyle('sonstiges').chipClass, /text-text-muted/);
  assert.match(getCategoryChipStyle('unbekannt').chipClass, /text-accent/);

  // Keine rohen Tailwind-Paletten mehr (würden Shop-Themes ignorieren)
  for (const cat of ['info', 'sport', 'demo', 'orga', 'sonstiges']) {
    const { chipClass, dotClass } = getCategoryChipStyle(cat);
    assert.doesNotMatch(`${chipClass} ${dotClass}`, /(emerald|amber|purple|zinc|rgba)/);
  }
  const distinct = new Set(['info', 'sport', 'demo', 'orga', 'sonstiges'].map((c) => getCategoryChipStyle(c).chipClass));
  assert.equal(distinct.size, 5);
});

test('boardUtils: timeAgo formatiert relative Zeitabstände verständlich', () => {
  const now = Date.now();
  assert.equal(timeAgo(new Date(now - 10 * 1000).toISOString()), 'Gerade eben');
  assert.equal(timeAgo(new Date(now - 5 * 60 * 1000).toISOString()), 'vor 5 Min.');
  assert.equal(timeAgo(new Date(now - 2 * 3600 * 1000).toISOString()), 'vor 2 Std.');
  assert.equal(timeAgo(new Date(now - 3 * 86400 * 1000).toISOString()), 'vor 3 Tagen');
});

test('boardUtils: parseMarkdownCached parst Markdown und cached das Ergebnis', () => {
  const md = '**Wichtig:** Bitte pünktlich sein!\n- Handschuhe\n- Bandagen';
  const nodes1 = parseMarkdownCached(md);
  const nodes2 = parseMarkdownCached(md);
  assert.equal(nodes1, nodes2); // Referenzidentität aus Cache
  assert.ok(Array.isArray(nodes1));
  assert.ok(nodes1.length > 0);
});
