# PRD — Slider Fighter (`slider-fighter`)

## 1. Identity & Portal Facts
- **Title:** Slider Fighter
- **Slug:** `slider-fighter`
- **Tagline:** Drop onto heavy knee pads, throw sparks, and rule the haunted midway.
- **Genre:** 3D Top-Down Action Arena / Arcade Brawler
- **Accent Hex:** `#ff6a1a` (Ferro Spark Orange) with `#22d3ee` (Midway Neon Cyan) & `#f43f5e` (Carnival Crimson)
- **Primary Platform:** Mobile Portrait (`390×844`, `9:16`, `DPR=3`) + Desktop (`1280×720+`)
- **Tech Stack:** Vite 6 + TypeScript (`strict: true`) + Three.js (`0.170+`, WebGL2) + Vanilla HTML/CSS HUD + Procedural Web Audio API + MXLVL SDK (`https://mxlvl.com/sdk.js`)

---

## 2. Visual Direction — Tactical Macabre & Ghost Town Haunted Midway
- **Player Character ("The Slider"):** Articulated 3D humanoid rig (`Torso`, `Head`, `ArmL`, `ArmR`, `LegL`, `LegR`, `GearRoot`) in **Tactical Macabre** attire: head-to-toe distressed charcoal-black hoodie, tactical chest vest, cargo pants, intricate skeletal/decayed airbrushed face with black respirator mask, matte-black combat boots, and heavy-duty knee pads.
  - **Sprint -> Knee-Slide Posture:** Smoothly transitions from aggressive forward-leaning sprint into a low **knee-pad drop slide** (`0.30s–0.38s`), trailing metal-plated gloved fingers and external steel-toed boots across wet asphalt, throwing orange/white-hot sparks and illuminating the ground with a dynamic player-attached spark point light.
  - **Visible Gear Progression:** Each of the 6 in-round gear milestones physically attaches/upgrades 3D parts on the character (UHMW white knee caps -> metallic conduit clacker fingers -> brushed steel boot toe caps -> glowing amber ferro palm pucks -> silver titanium skid plates -> white-hot magnesium pyro rig + 360° spin-slide flourish).
- **Arena ("Ghost Town Haunted Midway"):**
  - Circular cracked dark wet asphalt courtyard (`ARENA_RADIUS = 18m`) with procedural specular puddle texture, painted faded midway ring markings, and zero opaque foreground lips at the bottom of the screen.
  - Ringed outside the playable perimeter (`R = 18.6m–24m`) by caution-striped jersey barriers, rusted chain-link fence posts, weathered hay bales, flickering warm sodium-vapor streetlamps, carnival/Ghost Town booth silhouettes, neon "MIDWAY" accent rails, and drifting ground fog/embers.
  - **Lighting & Tone:** `ACESFilmicToneMapping`, subtle exponential night fog, hemisphere sky-to-ground bounce, tight player-tracking `1024×1024` `PCFSoftShadowMap` directional light, warm sodium rim lights, and dynamic slide spark point light.

---

## 3. Core Gameplay Loop & Authentic Haunt Sliding Mechanics
1. **Sprint -> Knee-Drop -> Carveable Slide:**
   - Moving builds sprint momentum (`baseSpeed = 8.4 m/s`).
   - Triggering **SLIDE** drops the player onto their knee pads at high velocity (`baseSlideSpeed = 23.5 m/s`, `baseSlideDuration = 0.28s`, `baseSlideCooldown = 0.70s`) with **invulnerability during slide + 0.14s recovery** and **carveable lateral steering** (`SLIDE_CARVE_RATE = 2.6 rad/s`) so players can curve around enemies, scrape sparks across asphalt, and chain takedowns.
   - Hitting enemies while sliding scores takedowns, triggers **38ms hitstop**, camera shake, metallic *CLACK* + spark burst VFX/SFX, and builds the **Combo Multiplier** (`comboWindow = 3.2s`).
2. **In-Round Gear Milestones (6 Visible 3D Upgrades per Round):**
   - Defeating targets fills the round takedown gauge (`22 + 6 * (round - 1)` targets to summon the Round Boss).
   - Crossing each of the 6 scaled thresholds unlocks authentic Haunt Sliding gear, heals `+1 HP`, updates the 3D character + mobile Slide button glow/icon, and fires a single-slot `P1` notification pill.
3. **Mid-Round Rival Crew Captains (Mini-Bosses) & Brigade Wingman Allies:**
   - Round 1 spawns 1 Mini-Boss (at 50% progress); Round 2 spawns 2 (35%, 70%); Round 3+ spawns 3 (25%, 50%, 75%).
   - Defeating a Rival Crew Captain recruits an autonomous **Brigade Wingman Slider** (up to 3 active allies) that sprints, knee-slides with spark trails, and damages enemies and bosses.
4. **Round Boss Showdown:**
   - Reaching `takedownsForBoss` triggers a dramatic **Boss Intro** (`1.9s` camera zoom) and spawns the Round Boss.
   - Boss cycles between **Stomp Shockwave** (R4+ leaves brief shock puddle; R5+ radial ember burst), **Velocity-Leading Charge-Slide** (crashing into the arena rim stuns the boss into a **Dizzy** window taking **2x slide damage**), and **Summon Minions** (defeating minions drops `+1 HP` recovery).
5. **Victory Draft & Endless Escalation:**
   - Defeating the Boss opens the **Victory Roguelite Draft** (choose 1 of 3 stackable between-round upgrades), awards score + MXLVL milestone, and launches Round `N + 1`.

---

## 4. Controls (Mobile-First 9:16 Portrait + Desktop)
- **Mobile Portrait (`390×844`, Touch):**
  - **Left Thumb:** Floating follow-thumb virtual joystick anywhere on the left 60% of the canvas (`pointerId` + `setPointerCapture`, `6px` deadzone, origin follows past `52px` for instant reversals).
  - **Right Thumb:** Chunky `86×86px` bottom-right **SLIDE** action button (`≥ 44×44px`, safe-area padded) with radial SVG cooldown ring, active gear icon & color glow, and hold-to-auto-slide.
  - **Top-Right Clearance:** Critical HUD and Pause/Mute buttons stay clear of the top-right corner so iOS Safari's `EXIT` button never overlaps.
- **Desktop (`1280×720+`):**
  - **Move:** `WASD` or Arrow Keys
  - **Knee Slide:** `Space`, `Shift`, `Enter`, or Left Click
  - **Pause / Mute:** `Escape`/`P` and `M`
- **Fast Start & Capture Mode:**
  - Title screen exposes `[data-testid="play-btn"]` ("DROP IN!") launching active gameplay in `<1s`.
  - `?demo=1` auto-starts kinetic AI-piloted demo gameplay immediately for automated preview capture.

---

## 5. Authentic Haunt Sliding Upgrade Catalog

### A. In-Round Gear Milestones (6 Tiers, Reset/Re-earned Each Round)
| Tier | ID | Gear Name | Real-World Inspiration | Base Takedowns | Gameplay Effect | Visual / Audio Sync |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `knees_uhmw` | **187 Killer Pads + UHMW** | 187 Pro skate pads w/ UHMW polyethylene caps | 3 | `+22%` sprint & slide speed, tighter carve turn | White UHMW knee caps; slick plastic glide hiss |
| 2 | `gloves_clackers` | **Conduit Clacker Gloves** | Mechanix gloves + 90° EMT conduit tips & washers | 6 | `+35%` slide hit radius | Metallic finger caps; sharp metallic *CLACK* on drop |
| 3 | `boots_steel` | **External Steel-Toe Caps** | Epoxied/bolted steel toe plates on combat boots | 10 | `+28%` slide duration & crisp toe-drag brake | Brushed steel boot toes; orange spark rooster-tail |
| 4 | `gloves_ferro` | **Ferrocerium Spark Pucks** | Pyrophoric ferrocerium blocks embedded in palms | 14 | `-30%` slide cooldown + hot ember trail | Glowing amber palm pucks; dense gold-orange sparks |
| 5 | `knees_titanium` | **Titanium Skid Plates** | Grade-5 titanium plates (white sparks + screech) | 18 | Slide hits emit Clack & Spark Shockwave AoE (`3.4m`) | Silver titanium plates; blinding white sparks + ring |
| 6 | `rig_magnesium` | **Magnesium Pyro Rig** | Decayed Brigade magnesium flash strips + heel plates | 22 | **BOSS READY!** `27.5+ m/s` turbo slide, 360° spin-slide flourish | White-hot magnesium flash bursts + bright ground light |

### B. Between-Round Stackable Upgrades (Pick 1 of 3 After Each Boss)
| ID | Name | Effect per Stack |
| :--- | :--- | :--- |
| `heavy_impact` | **Titanium Strike Plates** | `+1` Boss & Mini-Boss slide damage |
| `delrin_glide` | **Delrin Slick Caps** | `+16%` move/slide speed & `-12%` slide cooldown |
| `riot_vest` | **Kevlar Riot Rig** | `+2` Max HP & Full Heal |
| `clack_shockwave` | **Acoustic Clack Boom** | Every slide drop triggers an expanding Clack Shockwave (`+0.9m` radius/stack) |
| `brigade_crew` | **Decayed Brigade Crew** | Wingman allies slide `+22%` faster & deal `+1` bonus damage |
| `spark_vortex` | **360° Spark Vortex** | Sliding pulls nearby targets inward (`4.8m` radius) into your spark fan |

---

## 6. Enemy, Mini-Boss, Boss & Scoring Progression

### Escalating Enemies (Novice/Casual Roaming AI -> Winnable Escalation)
- **Round 1:** `crawler` (Rookie Haunter — steady pursuer), `sprinter` (Frenzied Runner — fast flanker), `brute` (Lantern Brute — heavy, larger radius).
- **Round 2+:** `rival_slider` (Rival Slider — telegraphs & knee-slides across asphalt).
- **Round 3+:** `pyro_jester` (Carnival Fire-Spitter — fires predictive ember flares).
- **Round 4+:** `taser_warden` (Tesla Warden — telegraphed AoE shockwave & shock puddles; enables R4+ stun with **3.5s anti-chain-stun immunity**).

### Round Scaling (`getRoundConfig(round)`)
| Round | Targets for Boss | Mini-Bosses | Mini-Boss HP | Boss Name | Boss HP | Stun Active |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | 22 | 1 (50%) | 4 | **THE BUTCHER OF GHOST TOWN** | 12 | No |
| 2 | 28 | 2 (35%, 70%) | 5 | **SPARK-KING VEX** | 17 | No |
| 3 | 34 | 3 (25%, 50%, 75%) | 6 | **IRON-JAW WARDEN** | 22 | No |
| 4+ | `22 + 6*(r-1)` | 3 | `3 + r` | **DECAYED OVERLORD MK.r** | `12 + 5*(r-1)` | Yes |

### Scoring & MXLVL Milestones
- Enemy takedown: `100 * comboMultiplier` pts (combo multiplier caps at `5x`).
- Rival Crew Captain (Mini-Boss) takedown: `750` pts.
- Round Boss defeat: `2500 * round` pts.
- MXLVL Milestones: `first_slide_takedown`, `gear_tier_3`, `gear_tier_6_brigade_pro`, `miniboss_recruited`, `boss_defeated_r1`, `boss_defeated_r3`, `combo_10x`.

---

## 7. HUD Budget, Performance & Technical Guardrails
- **`<10%` Top-HUD Budget:** Compact top-left HP + Score/Round/Combo pills; single-slot **Priority Notification Director** (`28–48px` pill, `P1 > P2 > P3`, never stacks); Boss HP bar only during Mini-Boss/Boss encounters; top-right clear for iOS `EXIT`.
- **Inline SVG Icons Only:** Zero raw emoji glyphs in HUD/cards/buttons.
- **Performance Targets:** `50–60 FPS` on mobile (`390×844`), `≤ 40` draw calls, DPR capped at `2.0` desktop / `1.5` mobile, `dt ≤ 0.05s`, zero hot-loop GC allocations, `ParticleSystem` capped at `260` active particles with shared geometry/materials, dirty-checked DOM HUD updates.
- **MXLVL SDK & Cache-Busting:** Full 6 hooks (`ready`, `runStart`, `score`, `milestone`, `death`, `runEnd`) + `onMute`/`onPause`, `dist/version.json` + `__APP_VERSION__`, `startAutoUpdateCheck()`, clean `pagehide`/`beforeunload` WebGL + Audio teardown.
