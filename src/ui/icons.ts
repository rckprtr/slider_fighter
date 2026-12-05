import type { IconId } from '../types';

const ICON_PATHS: Record<IconId, string> = {
  // 187 Killer Pads + UHMW Knee Pad
  knee_pad: `
    <path d="M7 4h10l2 4v8l-3 4H8l-3-4V8l2-4z" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <rect x="8.5" y="7.5" width="7" height="9" rx="2.5" stroke="currentColor" stroke-width="1.8"/>
    <path d="M5 10h2M17 10h2M5 14h2M17 14h2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
  `,

  // Conduit Clacker Gloves
  clacker_glove: `
    <path d="M6 12V6.5a1.5 1.5 0 0 1 3 0V11m0-5.5a1.5 1.5 0 0 1 3 0V11m0-4.5a1.5 1.5 0 0 1 3 0V11m0-3a1.5 1.5 0 0 1 3 0v6.5c0 3.5-2.5 5.5-6 5.5H10c-2.5 0-4-1.8-4-4.5V12z" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M6.5 6.5h2M9.5 5.5h2M12.5 6.5h2M15.5 8h2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
  `,

  // External Steel-Toe Boot
  steel_boot: `
    <path d="M6 4h6v7l5.5 2.2A3.5 3.5 0 0 1 20 16.5V19H5v-3.5L6 4z" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M14.5 13.5c2.2.5 4.2 1.8 5.5 3.2V19h-5.5v-5.5z" fill="currentColor" fill-opacity="0.45" stroke="currentColor" stroke-width="1.5"/>
    <path d="M5 19h15" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
  `,

  // Ferrocerium Spark Pucks
  ferro_spark: `
    <path d="M12 2l2.1 5.6L20 6l-3.6 4.8L22 14l-6.2.8L17 21l-5-3.8L7 21l1.2-6.2L2 14l5.6-3.2L4 6l5.9 1.6L12 2z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
    <circle cx="12" cy="12" r="2.4" fill="currentColor"/>
  `,

  // Titanium Skid Plates
  titanium_plate: `
    <path d="M12 3l8 3.5v5.5c0 4.6-3.2 7.8-8 9.5-4.8-1.7-8-4.9-8-9.5V6.5L12 3z" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M8.5 9.5l7 5M15.5 9.5l-7 5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
    <circle cx="12" cy="7" r="1" fill="currentColor"/>
    <circle cx="12" cy="17" r="1" fill="currentColor"/>
  `,

  // Magnesium Pyro Rig (Full Kit)
  magnesium_rig: `
    <path d="M12 2.5c2.8 3.1 5 5.8 5 9.3a5 5 0 0 1-10 0c0-2 1-4.1 2.2-5.6.2 1.5 1 2.4 2 2.8-.6-2.4.1-4.7.8-6.5z" fill="currentColor" fill-opacity="0.26" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M4.5 15.5L8 14m11.5 1.5L16 14M6 20l4-2.5M18 20l-4-2.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
  `,

  // Roguelite: Titanium Strike Plates
  strike_plate: `
    <path d="M4 17L17 4l3 3L7 20l-4 1 1-4z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M13 8l3 3M9.5 11.5l3 3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
  `,

  // Roguelite: Delrin Slick Caps
  delrin_cap: `
    <path d="M3 16c4-6 9-9 17-9-3 4-5.5 6.5-7.5 9H3z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M3 19.5h12M17 19.5h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
  `,

  // Roguelite: Kevlar Riot Vest
  riot_vest: `
    <path d="M8 4h8l2 3v12H6V7l2-3z" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M9 4v3a3 3 0 0 0 6 0V4" stroke="currentColor" stroke-width="1.7"/>
    <path d="M8.5 11.5h7M8.5 15h7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
  `,

  // Roguelite: Acoustic Clack Shockwave
  shockwave: `
    <circle cx="12" cy="12" r="2.6" fill="currentColor"/>
    <circle cx="12" cy="12" r="6.2" stroke="currentColor" stroke-width="1.8" stroke-dasharray="3.5 2.5"/>
    <circle cx="12" cy="12" r="9.6" stroke="currentColor" stroke-width="1.6" stroke-opacity="0.75"/>
  `,

  // Roguelite: Decayed Brigade Crew
  crew_skull: `
    <path d="M12 3.5c-4.4 0-7.5 3-7.5 6.8 0 2.4 1.3 4.3 3 5.4V18a1.5 1.5 0 0 0 1.5 1.5h6a1.5 1.5 0 0 0 1.5-1.5v-2.3c1.7-1.1 3-3 3-5.4 0-3.8-3.1-6.8-7.5-6.8z" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
    <circle cx="9.2" cy="10.5" r="1.4" fill="currentColor"/>
    <circle cx="14.8" cy="10.5" r="1.4" fill="currentColor"/>
    <path d="M10 16v3M12 16v3M14 16v3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
  `,

  // Roguelite: 360 Spark Vortex
  vortex: `
    <path d="M12 4a8 8 0 0 1 7.6 5.5M20 12a8 8 0 0 1-5.5 7.6M12 20a8 8 0 0 1-7.6-5.5M4 12A8 8 0 0 1 9.5 4.4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
    <path d="M12 7.5a4.5 4.5 0 0 1 4.2 3M16.5 12a4.5 4.5 0 0 1-3 4.2M12 16.5a4.5 4.5 0 0 1-4.2-3M7.5 12a4.5 4.5 0 0 1 3-4.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
    <circle cx="12" cy="12" r="1.6" fill="currentColor"/>
  `,

  // Slide Action Bolt
  slide_bolt: `
    <path d="M14.5 2.5L5.5 13h5.5l-1.5 8.5 9-10.5H13l1.5-8.5z" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
  `,

  // HP Heart
  heart: `
    <path d="M12 20.5s-7.5-4.7-9.2-9.2C1.6 8 3.6 4.5 7.2 4.5c2 0 3.7 1.1 4.8 2.7 1.1-1.6 2.8-2.7 4.8-2.7 3.6 0 5.6 3.5 4.4 6.8-1.7 4.5-9.2 9.2-9.2 9.2z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
  `,

  // Takedown Skull
  skull: `
    <path d="M12 3.5C7.6 3.5 4.5 6.4 4.5 10.2c0 2.3 1.2 4.1 2.8 5.2v2.4c0 .9.7 1.7 1.7 1.7h6c1 0 1.7-.8 1.7-1.7v-2.4c1.6-1.1 2.8-2.9 2.8-5.2 0-3.8-3.1-6.7-7.5-6.7z" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <circle cx="9.2" cy="10.4" r="1.4" fill="currentColor"/>
    <circle cx="14.8" cy="10.4" r="1.4" fill="currentColor"/>
    <path d="M10.2 16.5v2.5M13.8 16.5v2.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
  `,

  // Sound On
  sound_on: `
    <path d="M4.5 9.5H8l4.5-4v13L8 14.5H4.5a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M16 9a4.5 4.5 0 0 1 0 6M18.6 6.5a8 8 0 0 1 0 11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
  `,

  // Sound Off
  sound_off: `
    <path d="M4.5 9.5H8l4.5-4v13L8 14.5H4.5a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M16 9.5l5 5M21 9.5l-5 5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
  `,

  // Pause
  pause: `
    <rect x="6" y="4.5" width="4.2" height="15" rx="1.2" fill="currentColor"/>
    <rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2" fill="currentColor"/>
  `,

  // Play
  play: `
    <path d="M6.5 4.5l13 7.5-13 7.5V4.5z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
  `,
};

const EXTRA_ICONS = {
  boss_warning: `
    <path d="M12 3L2.5 19.5h19L12 3z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
    <path d="M12 9v4.8" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/>
    <circle cx="12" cy="16.6" r="1.15" fill="currentColor"/>
  `,
  combo_flame: `
    <path d="M12.5 2.5c2.6 2.8 5 5.6 5 9.5a5.5 5.5 0 0 1-11 0c0-2.3 1.1-4.6 2.6-6.2.1 1.5.9 2.5 2 3-.6-2.3.2-4.6 1.4-6.3z" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
  `,
} as const;

export type ExtraIconId = keyof typeof EXTRA_ICONS;

export function renderIcon(id: IconId | ExtraIconId, className = 'sf-icon'): string {
  const path = id in ICON_PATHS
    ? ICON_PATHS[id as IconId]
    : EXTRA_ICONS[id as ExtraIconId];
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" aria-hidden="true">${path}</svg>`;
}
