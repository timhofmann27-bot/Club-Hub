import type React from 'react';
import type { ProfileData } from '../types';

type ProfileBannerProps = {
  profile: Pick<ProfileData, 'name' | 'equipped_title' | 'equipped_calling_card'>;
  className?: string;
  /** Kleine Überschrift über dem Namen (Standard: „Dein Profilbanner") */
  eyebrow?: string;
  /** Zusätzlicher Inhalt in der unteren Leiste (z. B. Rang-Sticker im Profil) */
  children?: React.ReactNode;
};

export function getProfileBannerImageUrl(effect: string | null | undefined): string | null {
  const match = effect?.match(/bg-\[url\((\/[^)]+)\)\]/);
  return match?.[1] ?? null;
}

function getCardClasses(effect: string, hasImage: boolean): string {
  if (!hasImage) return effect;
  return effect
    .split(/\s+/)
    .filter((token) => !token.startsWith('bg-[url(') && token !== 'bg-cover' && token !== 'bg-center')
    .join(' ');
}

export default function ProfileBanner({ profile, className = '', eyebrow = 'Dein Profilbanner', children }: ProfileBannerProps) {
  if (!profile.equipped_calling_card) return null;

  const imageUrl = getProfileBannerImageUrl(profile.equipped_calling_card);
  const cardClasses = getCardClasses(profile.equipped_calling_card, Boolean(imageUrl));

  return (
    <section
      aria-label="Profilbanner"
      className={`relative aspect-[2/1] overflow-hidden rounded-lg border ${imageUrl ? 'bg-black' : ''} ${cardClasses} ${className}`}
    >
      {imageUrl && (
        <picture>
          {/* K2: responsive srcset (480/960/1330) — Banner wird nie breiter
              als der Seiteninhalt (~512px), kleine Screens laden 480w. */}
          {imageUrl.endsWith('.jpg') && (
            <source
              srcSet={[
                `${imageUrl.replace(/\.jpg$/, '-480.webp')} 480w`,
                `${imageUrl.replace(/\.jpg$/, '-960.webp')} 960w`,
                `${imageUrl.replace(/\.jpg$/, '-1330.webp')} 1330w`,
              ].join(', ')}
              sizes="(min-width: 640px) 512px, 100vw"
              type="image/webp"
            />
          )}
          <img
            src={imageUrl}
            srcSet={
              imageUrl.endsWith('.jpg')
                ? [
                    `${imageUrl.replace(/\.jpg$/, '-480.jpg')} 480w`,
                    `${imageUrl.replace(/\.jpg$/, '-960.jpg')} 960w`,
                    `${imageUrl.replace(/\.jpg$/, '-1330.jpg')} 1330w`,
                  ].join(', ')
                : undefined
            }
            sizes="(min-width: 640px) 512px, 100vw"
            alt=""
            aria-hidden="true"
            className="absolute inset-0 h-full w-full object-cover"
            loading="lazy"
            decoding="async"
          />
        </picture>
      )}
      {/* Schrift liegt immer auf einer dunklen Bildschicht (Banner sind
          Fotos/Verläufe in beliebigen Farben) – deshalb bewusst Weiß. */}
      <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-4 pb-4 pt-14">
        <p className="font-display text-micro font-bold uppercase tracking-[0.14em] text-white/80">{eyebrow}</p>
        <p className="mt-1 font-display text-xl font-bold leading-tight text-white">{profile.name || 'Mitglied'}</p>
        {profile.equipped_title && (
          <p className="mt-0.5 font-display text-micro font-bold uppercase tracking-[0.1em] text-white/85">{profile.equipped_title}</p>
        )}
        {children}
      </div>
    </section>
  );
}
