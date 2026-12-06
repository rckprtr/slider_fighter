# Slider Fighter

A **Haunt Sliding / Tactical Macabre** 3D arcade brawler built with Three.js, TypeScript, and Vite for [MXLVL](https://mxlvl.com). Drop into a fog-drenched Haunted Midway Plaza, carve steel-and-spark knee slides through waves of rival sliders and midway monsters, upgrade your authentic Haunt Sliding rig mid-round, and take down the midway bosses in front of a roaring crowd.

- **Play Live:** https://slider-fighter-mxlvl.web.app
- **MXLVL Portal:** https://mxlvl.com/play/slider-fighter

## Controls

### Desktop
| Action | Input |
| --- | --- |
| Move / Steer Carve | `WASD` or Arrow Keys |
| Knee-Slide Attack | `Space`, `Shift`, `Enter`, or Left Click |
| Pause | `P` or `Esc` |
| Mute / Unmute Audio | `M` |

### Mobile (9:16 Portrait)
| Action | Input |
| --- | --- |
| Move / Steer Carve | Floating follow-thumb virtual joystick (left 68% of screen) |
| Knee-Slide Attack | Dedicated **SLIDE** thumb button (bottom right) |

> **Tip:** You can steer laterally mid-slide to carve around enemies and chain combo takedowns.

## Authentic Haunt Sliding Gear Tiers

Rack up takedowns each round to automatically equip 6 authentic Haunt Sliding gear milestones and unlock the round boss:

| Tier | Takedowns | Gear | Slot | Effect |
| :---: | :---: | --- | --- | --- |
| 1 | 3 | **187 Killer Pads + UHMW** | Knees | +22% Speed & Carve |
| 2 | 6 | **Conduit Clacker Gloves** | Gloves | +35% Slide Reach |
| 3 | 10 | **External Steel-Toe Caps** | Boots | +28% Slide Distance |
| 4 | 14 | **Ferrocerium Spark Pucks** | Palms | -30% Slide Cooldown |
| 5 | 18 | **Titanium Skid Plates** | Armor | Clack & Spark Shockwave |
| 6 | 22 | **Magnesium Pyro Rig** | Full Kit | Boss Ready — 360° Pyro Slide |

## Local Development, Build & Deploy

Requires Node.js 18+.

```bash
# Install dependencies
npm install

# Start local Vite dev server
npm run dev

# Type-check and build production bundle to dist/
npm run build

# Preview production build locally
npm run preview

# Build and deploy to Firebase Hosting (slider-fighter-mxlvl.web.app)
npm run deploy
```

`npm run deploy` runs `scripts/deploy_hosting.mjs`, which authenticates via `gcloud auth print-access-token` and publishes `dist/` to Firebase Hosting (`FIREBASE_PROJECT=mxlvl-246900`, `FIREBASE_SITE=slider-fighter-mxlvl`).
