export const SHOP_ITEM_TYPES = ['title', 'calling_card', 'theme'] as const;

export type ShopItemType = (typeof SHOP_ITEM_TYPES)[number];

// Seltenheits-Stufen — visuell sichtbar als Badge, sortier-relevant im Catalog.
export const SHOP_RARITIES = ['common', 'rare', 'epic', 'legendary'] as const;
export type ShopRarity = (typeof SHOP_RARITIES)[number];

// Optische Marker für die UI — Reihenfolge = schwächer → stärker.
export const RARITY_LABEL: Record<ShopRarity, string> = {
  common: 'Gewöhnlich',
  rare: 'Selten',
  epic: 'Episch',
  legendary: 'Legendär',
};

export const RARITY_TONE: Record<ShopRarity, { ring: string; chip: string; text: string }> = {
  common:    { ring: 'ring-rarity-common/40',    chip: 'bg-rarity-common/12 text-rarity-common border-rarity-common/35',          text: 'text-rarity-common' },
  rare:      { ring: 'ring-rarity-rare/45',      chip: 'bg-rarity-rare/12 text-rarity-rare border-rarity-rare/35',                text: 'text-rarity-rare' },
  epic:      { ring: 'ring-rarity-epic/50',      chip: 'bg-rarity-epic/12 text-rarity-epic border-rarity-epic/35',                text: 'text-rarity-epic' },
  legendary: { ring: 'ring-rarity-legendary/60', chip: 'bg-rarity-legendary/12 text-rarity-legendary border-rarity-legendary/40', text: 'text-rarity-legendary' },
};

export type ShopItem = {
  id: string;
  type: ShopItemType;
  name: string;
  description: string;
  cost: number;
  levelRequired: number;
  templateKey: string;
  sortOrder: number;
  isActive: boolean;
  adminOnly?: boolean;
  rarity?: ShopRarity;
  resaleValuePercent?: number;
  isTradeable?: boolean;
  isGiftable?: boolean;
};

export type ShopTemplate = {
  key: string;
  type: ShopItemType;
  label: string;
  accent: 'neutral' | 'green' | 'bronze' | 'blue' | 'gold' | 'red';
  effectValue: string | null;
};

// Mystery-Box Item-Payload (Frontend-Typ), wird vom Server geliefert.
export type MysteryBoxItem = {
  itemId: string;
  name: string;
  rarity: ShopRarity;
  type: ShopItemType;
  description: string;
  cost: number;
  templateKey: string;
  weight: number;
  remaining: number | null;
};
export type MysteryBox = {
  sourceLabel: string;
  boxCost: number;
  maxPerUser: number;
  items: MysteryBoxItem[];
};

export type DropResult =
  | { hit: false; refundCoins: number; boxCost: number; sourceLabel: string }
  | { hit: true; itemId: string; itemName: string; rarity: ShopRarity; boxCost: number; sourceLabel: string };

// Trade-Request (Frontend-Typ), wird vom Server geliefert.
export interface TradeRequest {
  id: number;
  message: string | null;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  createdAt: string;
  // Sentinels je nach Richtung
  fromName?: string;
  fromUsername?: string;
  toName?: string;
  toUsername?: string;
  fromItemId: string;
  fromItemName: string;
  fromItemRarity: ShopRarity;
  toItemId: string;
  toItemName: string;
  toItemRarity: ShopRarity;
}

// Coin-Historie (Frontend-Typ). Server liefert die kanonische Liste.
export type CoinTransactionKind =
  | 'earn_login'
  | 'earn_rsvp'
  | 'earn_checkin'
  | 'earn_xp_milestone'
  | 'spend_purchase'
  | 'spend_box'
  | 'earn_drop'
  | 'earn_gift'
  | 'spend_gift'
  | 'earn_sell'
  | 'spend_trade';

export interface CoinTransaction {
  id: number;
  amount: number;       // delta: +positiv, −negativ
  kind: CoinTransactionKind;
  refItemId: string | null;
  refPersonId: number | null;
  refPersonName?: string | null;
  refItemName?: string | null;
  balanceAfter: number;
  note: string | null;
  createdAt: string;
}

// Heuristik (auch im Server benutzt, db/index.ts) — wenn der Server nichts liefert.
export function inferRarity(cost: number, levelRequired: number): ShopRarity {
  if (cost >= 700 || levelRequired >= 5) return 'legendary';
  if (cost >= 400 || levelRequired >= 4) return 'epic';
  if (cost >= 200 || levelRequired >= 3) return 'rare';
  return 'common';
}

export const SHOP_TEMPLATES: readonly ShopTemplate[] = [
  { key: 'shield', type: 'title', label: 'Wappenschild', accent: 'neutral', effectValue: null },
  { key: 'forest', type: 'title', label: 'Waldzeichen', accent: 'green', effectValue: null },
  { key: 'oak', type: 'title', label: 'Eichenzeichen', accent: 'bronze', effectValue: null },
  { key: 'mountain', type: 'title', label: 'Gipfelzeichen', accent: 'blue', effectValue: null },
  { key: 'eagle', type: 'title', label: 'Adlerzeichen', accent: 'gold', effectValue: null },
  { key: 'bergwacht', type: 'title', label: 'Bergwacht', accent: 'blue', effectValue: null },
  { key: 'sturmfalke', type: 'title', label: 'Sturmfalke', accent: 'gold', effectValue: null },
  {
    key: 'tricolor',
    type: 'calling_card',
    label: 'Schwarz-Rot-Gold',
    accent: 'red',
    effectValue: 'bg-gradient-to-r from-zinc-950 via-red-800 to-yellow-600 border-yellow-500/40 shadow-yellow-950/50 text-yellow-50',
  },
  {
    key: 'forest-banner',
    type: 'calling_card',
    label: 'Dunkler Wald',
    accent: 'green',
    effectValue: 'bg-gradient-to-r from-emerald-950 via-green-900 to-emerald-900 border-green-500/30 shadow-green-950/50 text-green-50',
  },
  {
    key: 'prussian-blue',
    type: 'calling_card',
    label: 'Preußisch Blau',
    accent: 'blue',
    effectValue: 'bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 border-blue-400/40 shadow-blue-950/50 text-blue-50',
  },
  {
    key: 'rhine-gold',
    type: 'calling_card',
    label: 'Rheingold',
    accent: 'gold',
    effectValue: 'bg-gradient-to-r from-amber-950 via-yellow-600 to-amber-700 border-yellow-400/60 shadow-yellow-950/80 text-black font-black',
  },
  {
    key: 'wolf-banner',
    type: 'calling_card',
    label: 'Wolfsbanner',
    accent: 'neutral',
    effectValue: 'bg-[url(/shop-banner-wolf.jpg)] bg-cover bg-center border-white/20 shadow-black/60 text-white',
  },
  {
    key: 'heimat-banner',
    type: 'calling_card',
    label: 'Heimat im Herzen',
    accent: 'red',
    effectValue: 'bg-gradient-to-r from-rose-950 via-red-900 to-rose-950 border-red-500/40 shadow-red-950/50 text-red-50',
  },
  {
    key: 'alpine-banner',
    type: 'calling_card',
    label: 'Alpenfrost',
    accent: 'blue',
    effectValue: 'bg-gradient-to-r from-slate-950 via-sky-950 to-cyan-900 border-sky-400/40 shadow-sky-950/60 text-sky-50',
  },
  {
    key: 'nachtwache-banner',
    type: 'calling_card',
    label: 'Nachtwache',
    accent: 'neutral',
    effectValue: 'bg-gradient-to-r from-zinc-950 via-indigo-950 to-purple-950 border-purple-500/40 shadow-purple-950/60 text-purple-100',
  },
  { key: 'stealth-dark', type: 'theme', label: 'Stealth Dark', accent: 'neutral', effectValue: 'stealth-dark' },
  { key: 'patriot-red', type: 'theme', label: 'Patriot Red', accent: 'red', effectValue: 'patriot-red' },
  { key: 'forest-green', type: 'theme', label: 'Forest Green', accent: 'green', effectValue: 'forest-green' },
  { key: 'alpine-frost', type: 'theme', label: 'Alpine Frost', accent: 'blue', effectValue: 'alpine-frost' },
  { key: 'obsidian-night', type: 'theme', label: 'Obsidian Nacht', accent: 'neutral', effectValue: 'obsidian-night' },
] as const;

export const DEFAULT_SHOP_ITEMS: readonly ShopItem[] = [
  { id: 'heimat_waechter', type: 'title', name: 'Heimatschützer', cost: 60, levelRequired: 1, templateKey: 'shield', sortOrder: 10, isActive: true, description: 'Das erste sichtbare Rangabzeichen: solide, bodenständig und bewusst schlicht.' },
  { id: 'wald_jaeger', type: 'title', name: 'Waldläufer', cost: 130, levelRequired: 2, templateKey: 'forest', sortOrder: 20, isActive: true, description: 'Ein ruhiger Erfahrungsrang mit Naturbezug, der bereits nach echtem Einsatz wirkt.' },
  { id: 'titel_bergwacht', type: 'title', name: 'Bergwacht', cost: 190, levelRequired: 2, templateKey: 'bergwacht', sortOrder: 25, isActive: true, description: 'Felsfest, wachsam und verlässlich in jedem Gelände.' },
  { id: 'eichen_ritter', type: 'title', name: 'Eichenritter', cost: 260, levelRequired: 3, templateKey: 'oak', sortOrder: 30, isActive: true, description: 'Ein seltener Loyalitätsrang mit schwerer Eichenoptik und sichtbarer Profilwirkung.' },
  { id: 'alpen_gipfler', type: 'title', name: 'Gipfelstürmer', cost: 420, levelRequired: 4, templateKey: 'mountain', sortOrder: 40, isActive: true, description: 'Ein High-Tier-Titel für Mitglieder, die sich konstant einbringen.' },
  { id: 'titel_sturmfalke', type: 'title', name: 'Sturmfalke', cost: 550, levelRequired: 4, templateKey: 'sturmfalke', sortOrder: 45, isActive: true, description: 'Ein Schwingenschlag über den Wolken — meisterhafter Weitblick und Reaktionsschnelle.' },
  { id: 'adler_auge', type: 'title', name: 'Bundesadler', cost: 720, levelRequired: 5, templateKey: 'eagle', sortOrder: 50, isActive: true, description: 'Der Prestige-Titel der Sammlung: teuer, selten und als langfristiges Ziel gedacht.' },
  { id: 'bg_schwarzrotgold', type: 'calling_card', name: 'Schwarz-Rot-Gold', cost: 180, levelRequired: 2, templateKey: 'tricolor', sortOrder: 10, isActive: true, description: 'Die Vereinsfarben als edle Profilkarte mit sofort sichtbarer Außenwirkung.' },
  { id: 'bg_deutscher_wald', type: 'calling_card', name: 'Schwarzwald-Tanne', cost: 280, levelRequired: 3, templateKey: 'forest-banner', sortOrder: 20, isActive: true, description: 'Ein dunkles, heimatverbundenes Sammlerstück mit ruhigem Premium-Charakter.' },
  { id: 'bg_alpenfrost', type: 'calling_card', name: 'Alpenfrost', cost: 360, levelRequired: 3, templateKey: 'alpine-banner', sortOrder: 25, isActive: true, description: 'Kristallklare Bergluft und ewiges Eis als kühles Profilbanner.' },
  { id: 'bg_preussisch_blau', type: 'calling_card', name: 'Preußisch Blau', cost: 440, levelRequired: 4, templateKey: 'prussian-blue', sortOrder: 30, isActive: true, description: 'Seriös, kühl und selten: eine Profilkarte für einen bewusst erwachsenen Auftritt.' },
  { id: 'bg_nachtwache', type: 'calling_card', name: 'Nachtwache', cost: 600, levelRequired: 4, templateKey: 'nachtwache-banner', sortOrder: 35, isActive: true, description: 'Ein sternenklarer Wachtposten in tiefster Finsternis mit violettem Schimmer.' },
  { id: 'bg_rheingold', type: 'calling_card', name: 'Rheingold', cost: 820, levelRequired: 5, templateKey: 'rhine-gold', sortOrder: 40, isActive: true, description: 'Das teuerste Banner im Shop: ein goldenes Endgame-Ziel mit maximaler Signalwirkung.' },
  { id: 'bg_sport_frei', type: 'calling_card', name: 'Sport Frei Wolf', cost: 350, levelRequired: 3, templateKey: 'wolf-banner', sortOrder: 38, isActive: true, adminOnly: true, description: 'Der wilde Wolf mit "SPORT FREI" — rohe Kraft und nordische Tattoo-Kunst als Profilbanner.' },
  { id: 'theme_stealth', type: 'theme', name: 'Stealth Dark', cost: 320, levelRequired: 2, templateKey: 'stealth-dark', sortOrder: 10, isActive: true, description: 'Ein kompromisslos dunkler Fokusmodus für die gesamte App.' },
  { id: 'theme_patriot', type: 'theme', name: 'Patriot Red', cost: 520, levelRequired: 3, templateKey: 'patriot-red', sortOrder: 20, isActive: true, description: 'Ein sattes, rotes App-Design mit klarer Vereinsidentität.' },
  { id: 'theme_alpine_frost', type: 'theme', name: 'Alpine Frost', cost: 480, levelRequired: 3, templateKey: 'alpine-frost', sortOrder: 25, isActive: true, description: 'Eisblaues, kühles Kontrast-Design für klare Sicht bei Tag und Nacht.' },
  { id: 'theme_forest', type: 'theme', name: 'Forest Green', cost: 520, levelRequired: 4, templateKey: 'forest-green', sortOrder: 30, isActive: true, description: 'Ein ruhiges, organisches App-Design mit dunkler Waldtiefe.' },
  { id: 'theme_obsidian', type: 'theme', name: 'Obsidian Nacht', cost: 640, levelRequired: 4, templateKey: 'obsidian-night', sortOrder: 35, isActive: true, description: 'Tiefdunkles Vulkanglas mit dezentem, mystischem Violett-Akzent.' },
] as const;

export function getShopTemplate(type: ShopItemType, templateKey: string): ShopTemplate | undefined {
  return SHOP_TEMPLATES.find(template => template.type === type && template.key === templateKey);
}

// ── Tages-Angebot (Perfektions-Plan F1) ────────────────────────────────
// Ein deterministisches Angebot pro Tag (stabil über alle Requests des Tages):
// 1 zufällig wirkendes, aktives, nicht-adminOnly-Item mit Rabatt.
// Bewusst keine DB/Tabelle — der Tag wird über das Datum geseedet.

export const DAILY_OFFER_DISCOUNT_PERCENT = 20;

export function dailyOfferDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Deterministischer Hash (djb2) über das Datum → Index in die Kandidaten.
export function dailyOfferIndex(date: Date, candidateCount: number): number {
  if (candidateCount <= 0) return -1;
  const key = dailyOfferDateKey(date);
  let hash = 5381;
  for (let i = 0; i < key.length; i++) {
    hash = ((hash << 5) + hash + key.charCodeAt(i)) >>> 0;
  }
  return hash % candidateCount;
}

/** Rabatt auf ganze, „runde" Preise abrunden (mindestens 1). */
export function applyDiscount(cost: number, percent: number): number {
  const discounted = Math.round((cost * (100 - percent)) / 100);
  return Math.max(1, Math.round(discounted / 5) * 5);
}

/**
 * Heutiges Angebot für eine Person: Kandidaten sind aktive, nicht-adminOnly
 * und noch nicht gekaufte Items. Bereits gekaufte Items fliegen raus, damit
 * das Angebot nie ein Besitz zeigt.
 */
export function computeDailyOffer(
  items: readonly ShopItem[],
  date: Date,
  ownedItemIds: ReadonlySet<string>,
): ShopItem | null {
  const candidates = items.filter(item => item.isActive && !item.adminOnly && !ownedItemIds.has(item.id));
  if (candidates.length === 0) return null;
  const index = dailyOfferIndex(date, candidates.length);
  return candidates[index] ?? null;
}

export function getShopEffectValue(type: ShopItemType, templateKey: string, name: string): string | null {
  if (type === 'title') return name;
  return getShopTemplate(type, templateKey)?.effectValue ?? null;
}

export function getTemplatesForType(type: ShopItemType): ShopTemplate[] {
  return SHOP_TEMPLATES.filter(template => template.type === type);
}
