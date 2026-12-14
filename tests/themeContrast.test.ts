import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { SHOP_THEME_CLASSES } from '../src/lib/shopTheme.ts';

/**
 * Wächter für das Farbsystem (JT Broadcast 2.0).
 *
 * Liest die Tokens direkt aus src/index.css und prüft für den Standard
 * (Ember) und jedes Shop-Theme:
 *  1. Vollständigkeit — jedes Theme setzt ALLE Farb-Tokens. Früher fehlten
 *     z. B. text-dim oder accent-hover, dann schlug die Ember-Farbe durch
 *     (oranger Hover in jedem Theme, AA-Verstöße bei Forest/Alpine).
 *  2. WCAG AA (4.5:1) für Text-Tokens auf allen drei Flächen und für die
 *     Schrift auf gefüllten Akzent-/Status-Blöcken.
 *  3. Unterscheidbarkeit — Akzent darf keiner Status-/Typfarbe gleichen.
 */

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');

const REQUIRED = [
  'surface', 'surface-muted', 'surface-elevated',
  'border', 'border-strong',
  'text', 'text-muted', 'text-dim',
  'accent', 'accent-hover', 'accent-foreground', 'accent-muted',
  'success', 'on-success', 'warning', 'on-warning', 'danger', 'on-danger', 'info', 'on-info',
  'sport',
] as const;

type Palette = Record<string, string>;

function blockBody(source: string, openIndex: number): string {
  let depth = 0;
  for (let i = openIndex; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') {
      depth--;
      if (depth === 0) return source.slice(openIndex + 1, i);
    }
  }
  throw new Error('Unbalanced CSS block');
}

function colorTokens(body: string): Palette {
  const tokens: Palette = {};
  // Verschachtelte Blöcke (z. B. @keyframes im @theme) ignorieren
  const flat = body.replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  for (const m of flat.matchAll(/--color-([a-z-]+)\s*:\s*([^;]+);/g)) tokens[m[1]] = m[2].trim();
  return tokens;
}

function themeBlock(selector: string): Palette {
  const idx = css.search(new RegExp(`(^|\\n)${selector.replace('.', '\\.')}\\s*\\{`));
  assert.ok(idx >= 0, `Block ${selector} fehlt in index.css`);
  return colorTokens(blockBody(css, css.indexOf('{', idx)));
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  assert.match(h, /^[0-9a-fA-F]{6}$/, `Erwarte #rrggbb, bekam ${hex}`);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

function luminance(hex: string): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const defaults = colorTokens(blockBody(css, css.indexOf('{', css.indexOf('@theme'))));
const palettes: Array<[string, Palette]> = [
  ['Vereinsrunde (hell)', defaults],
  ...SHOP_THEME_CLASSES.map((cls): [string, Palette] => [cls, themeBlock(`.${cls}`)]),
];

for (const [name, palette] of palettes) {
  test(`${name}: definiert alle Farb-Tokens`, () => {
    const missing = REQUIRED.filter((token) => !palette[token]);
    assert.deepEqual(missing, [], `${name} fehlen: ${missing.join(', ')}`);
  });

  test(`${name}: Text-Tokens erfüllen WCAG AA auf allen Flächen`, () => {
    const failures: string[] = [];
    for (const fg of ['text', 'text-muted', 'text-dim', 'accent', 'success', 'warning', 'danger', 'info', 'sport']) {
      for (const bg of ['surface', 'surface-muted', 'surface-elevated']) {
        const ratio = contrast(palette[fg], palette[bg]);
        if (ratio < 4.5) failures.push(`${fg} auf ${bg}: ${ratio.toFixed(2)}`);
      }
    }
    assert.deepEqual(failures, []);
  });

  test(`${name}: Schrift auf gefüllten Blöcken erfüllt WCAG AA`, () => {
    const pairs: Array<[string, string]> = [
      ['accent-foreground', 'accent'],
      ['accent-foreground', 'accent-hover'],
      ['on-success', 'success'],
      ['on-warning', 'warning'],
      ['on-danger', 'danger'],
      ['on-info', 'info'],
    ];
    const failures = pairs
      .map(([fg, bg]) => [fg, bg, contrast(palette[fg], palette[bg])] as const)
      .filter(([, , ratio]) => ratio < 4.5)
      .map(([fg, bg, ratio]) => `${fg} auf ${bg}: ${ratio.toFixed(2)}`);
    assert.deepEqual(failures, []);
  });

  test(`${name}: Akzent unterscheidet sich von Status- und Typfarben`, () => {
    for (const other of ['success', 'warning', 'danger', 'sport']) {
      assert.notEqual(palette.accent.toLowerCase(), palette[other].toLowerCase(), `${name}: accent == ${other}`);
    }
  });
}
