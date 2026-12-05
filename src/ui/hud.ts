import './styles.css';
import type {
  GamePhase,
  HudNotice,
  HudSnapshot,
  IconId,
  RoundUpgradeId,
} from '../types';
import { renderIcon } from './icons';

export interface HudCallbacks {
  onPlay: () => void;
  onRestart: () => void;
  onResume: () => void;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onPickUpgrade: (upgradeId: RoundUpgradeId) => void;
}

export interface JoystickVisualState {
  active: boolean;
  originX: number;
  originY: number;
  knobX: number;
  knobY: number;
}

interface ActiveNoticeState {
  notice: HudNotice;
  expiresAtMs: number;
}

const SLIDE_RING_RADIUS = 38;
const SLIDE_RING_CIRCUMFERENCE = 2 * Math.PI * SLIDE_RING_RADIUS;

export class GameHUD {
  private readonly root: HTMLDivElement;
  private readonly callbacks: HudCallbacks;

  // Stun vignette
  private readonly stunVignette: HTMLDivElement;

  // Top HUD elements
  private readonly topBar: HTMLDivElement;
  private readonly hpPill: HTMLDivElement;
  private readonly roundBadge: HTMLSpanElement;
  private readonly takedownText: HTMLSpanElement;
  private readonly takedownFill: HTMLDivElement;
  private readonly alliesPill: HTMLDivElement;
  private readonly alliesText: HTMLSpanElement;
  private readonly gearStrip: HTMLDivElement;
  private readonly gearStripIcon: HTMLSpanElement;
  private readonly gearStripName: HTMLSpanElement;
  private readonly gearStripFill: HTMLDivElement;
  private readonly scoreVal: HTMLSpanElement;
  private readonly comboBadge: HTMLSpanElement;
  private readonly comboText: HTMLSpanElement;
  private readonly comboBarFill: HTMLDivElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly pauseBtn: HTMLButtonElement;

  // Single-slot Priority Notification Director
  private readonly noticeSlot: HTMLDivElement;
  private readonly noticeIcon: HTMLSpanElement;
  private readonly noticeText: HTMLSpanElement;
  private activeNotice: ActiveNoticeState | null = null;

  // Boss / Mini-Boss HP bar
  private readonly bossBarWrap: HTMLDivElement;
  private readonly bossNameText: HTMLSpanElement;
  private readonly bossDizzyBadge: HTMLSpanElement;
  private readonly bossFill: HTMLDivElement;

  // Mobile Touch Controls Visuals
  private readonly joystickBase: HTMLDivElement;
  private readonly joystickKnob: HTMLDivElement;
  private readonly slideBtn: HTMLButtonElement;
  private readonly slideRingFg: SVGCircleElement;
  private readonly slideIconWrap: HTMLSpanElement;

  // Overlays
  private readonly titleOverlay: HTMLDivElement;
  private readonly titleBestPill: HTMLDivElement;
  private readonly titleBestVal: HTMLSpanElement;
  private readonly titleVersionTag: HTMLDivElement;
  private readonly playBtn: HTMLButtonElement;

  private readonly victoryOverlay: HTMLDivElement;
  private readonly victorySub: HTMLParagraphElement;
  private readonly draftGrid: HTMLDivElement;

  private readonly pauseOverlay: HTMLDivElement;
  private readonly resumeBtn: HTMLButtonElement;
  private readonly pauseMuteBtn: HTMLButtonElement;
  private readonly pauseRestartBtn: HTMLButtonElement;

  private readonly gameOverOverlay: HTMLDivElement;
  private readonly goScoreVal: HTMLSpanElement;
  private readonly goBestVal: HTMLSpanElement;
  private readonly goRoundVal: HTMLSpanElement;
  private readonly goComboVal: HTMLSpanElement;
  private readonly retryBtn: HTMLButtonElement;

  // Cached-diff state to prevent unnecessary per-frame DOM mutations
  private lastPhase: GamePhase | null = null;
  private lastPaused: boolean | null = null;
  private lastHp = -1;
  private lastMaxHp = -1;
  private lastScore = -1;
  private lastBestScore = -1;
  private lastTakedowns = -1;
  private lastTakedownsForBoss = -1;
  private lastRound = -1;
  private lastAllies = -1;
  private lastCombo = -1;
  private lastComboPct = -1;
  private lastMuted: boolean | null = null;
  private lastEmbedded: boolean | null = null;
  private lastStunned: boolean | null = null;
  private lastVersion = '';
  private lastNextGearKey = '';
  private lastNextGearPct = -1;
  private lastSlideRatio = -1;
  private lastIsSliding: boolean | null = null;
  private lastActiveGearIcon: IconId | null = null;
  private lastActiveGearColor = '';
  private lastBossMode: 'none' | 'boss' | 'miniboss' = 'none';
  private lastBossName = '';
  private lastBossPct = -1;
  private lastBossDizzy: boolean | null = null;
  private lastDraftKey = '';

  // Run telemetry tracked for Game Over summary
  private bestComboInRun = 0;
  private lastElapsedSec = 0;

  // Joystick cached state
  private lastJoyActive = false;
  private lastJoyOriginX = -9999;
  private lastJoyOriginY = -9999;
  private lastJoyKnobX = -9999;
  private lastJoyKnobY = -9999;

  // Bound handlers for clean disposal
  private readonly onPlayClick: () => void;
  private readonly onRestartClick: () => void;
  private readonly onResumeClick: () => void;
  private readonly onPauseClick: () => void;
  private readonly onMuteClick: () => void;
  private readonly onDraftClick: (e: MouseEvent) => void;

  constructor(container: HTMLElement, callbacks: HudCallbacks) {
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.className = 'sf-hud-root';
    this.root.innerHTML = `
      <div class="sf-stun-vignette" data-role="stun-vignette"></div>

      <div class="sf-top-bar sf-hidden" data-role="top-bar">
        <div class="sf-top-row-main">
          <div class="sf-top-left">
            <div class="sf-pill sf-hp-pill" data-role="hp-pill"></div>
            <span class="sf-round-badge" data-role="round-badge">R1</span>
          </div>

          <div class="sf-top-right">
            <div class="sf-pill sf-score-pill">
              <div class="sf-score-row">
                <span class="sf-score-val" data-role="score-val">0</span>
                <span class="sf-combo-badge sf-hidden" data-role="combo-badge">
                  ${renderIcon('combo_flame')}
                  <span data-role="combo-text">x2</span>
                </span>
              </div>
              <div class="sf-combo-bar"><div class="sf-combo-bar-fill" data-role="combo-fill"></div></div>
            </div>
            <button type="button" class="sf-icon-btn" data-role="mute-btn" aria-label="Toggle Mute">
              ${renderIcon('sound_on')}
            </button>
            <button type="button" class="sf-icon-btn" data-role="pause-btn" aria-label="Pause Game">
              ${renderIcon('pause')}
            </button>
          </div>
        </div>

        <div class="sf-top-row-sub">
          <div class="sf-pill sf-pill--sub sf-takedown-pill">
            ${renderIcon('skull')}
            <span data-role="takedown-text">0/22</span>
            <div class="sf-mini-bar"><div class="sf-mini-bar-fill" data-role="takedown-fill"></div></div>
          </div>
          <div class="sf-pill sf-pill--sub sf-allies-pill sf-hidden" data-role="allies-pill">
            ${renderIcon('crew_skull')}
            <span data-role="allies-text">0</span>
          </div>
          <div class="sf-gear-strip sf-hidden" data-role="gear-strip">
            <span data-role="gear-strip-icon"></span>
            <span class="sf-gear-strip-name" data-role="gear-strip-name"></span>
            <div class="sf-gear-strip-bar"><div class="sf-gear-strip-fill" data-role="gear-strip-fill"></div></div>
          </div>
        </div>
      </div>

      <div class="sf-notice-slot" data-role="notice-slot" role="status" aria-live="polite">
        <span class="sf-notice-icon" data-role="notice-icon"></span>
        <span class="sf-notice-text" data-role="notice-text"></span>
      </div>

      <div class="sf-boss-bar-wrap sf-hidden" data-role="boss-bar-wrap">
        <div class="sf-boss-header">
          <span class="sf-boss-name">
            ${renderIcon('boss_warning')}
            <span data-role="boss-name">BOSS</span>
          </span>
          <span class="sf-boss-status sf-hidden" data-role="boss-dizzy">DIZZY 2X DMG</span>
        </div>
        <div class="sf-boss-track">
          <div class="sf-boss-fill" data-role="boss-fill"></div>
        </div>
      </div>

      <div class="sf-joystick-layer">
        <div class="sf-joystick-base" data-role="joy-base"></div>
        <div class="sf-joystick-knob" data-role="joy-knob"></div>
      </div>

      <button type="button" class="sf-slide-btn sf-hidden" data-role="slide-btn" aria-label="Knee Slide">
        <svg class="sf-slide-ring" viewBox="0 0 84 84" aria-hidden="true">
          <circle class="sf-slide-ring-bg" cx="42" cy="42" r="${SLIDE_RING_RADIUS}" />
          <circle
            class="sf-slide-ring-fg"
            data-role="slide-ring-fg"
            cx="42"
            cy="42"
            r="${SLIDE_RING_RADIUS}"
            stroke-dasharray="${SLIDE_RING_CIRCUMFERENCE.toFixed(2)}"
            stroke-dashoffset="0"
          />
        </svg>
        <span class="sf-slide-icon" data-role="slide-icon">${renderIcon('slide_bolt')}</span>
        <span class="sf-slide-label">SLIDE</span>
      </button>

      <!-- TITLE OVERLAY -->
      <div class="sf-overlay sf-overlay--title" data-role="title-overlay">
        <div class="sf-title-top">
          <span class="sf-title-kicker">${renderIcon('ferro_spark')} HAUNTED MIDWAY</span>
          <h1 class="sf-title-logo">SLIDER<br />FIGHTER</h1>
          <p class="sf-title-sub">Drop onto heavy knee pads, throw sparks, and rule the haunted midway.</p>
        </div>

        <div class="sf-title-bottom">
          <div class="sf-best-pill sf-hidden" data-role="title-best-pill">
            ${renderIcon('skull')}
            <span>BEST <span data-role="title-best-val">0</span></span>
          </div>
          <button type="button" class="sf-primary-btn" data-testid="play-btn" data-role="play-btn">
            ${renderIcon('play')}
            <span>DROP IN!</span>
          </button>
          <div class="sf-control-hint">
            <span class="sf-hint-desktop">WASD / Arrows to Sprint &bull; Space / Click to Knee-Slide</span>
            <span class="sf-hint-touch">Left Thumb to Sprint &bull; Right Button to Knee-Slide</span>
          </div>
          <div class="sf-version-tag" data-role="version-tag"></div>
        </div>
      </div>

      <!-- VICTORY / ROGUELITE UPGRADE DRAFT OVERLAY -->
      <div class="sf-overlay sf-overlay--modal sf-hidden" data-role="victory-overlay">
        <div class="sf-modal-card sf-modal-card--wide">
          <h2 class="sf-modal-title sf-modal-title--victory">BOSS WIPED!</h2>
          <p class="sf-modal-sub" data-role="victory-sub">Choose 1 Permanent Gear Mod for Next Round</p>
          <div class="sf-draft-grid" data-role="draft-grid"></div>
        </div>
      </div>

      <!-- PAUSE OVERLAY -->
      <div class="sf-overlay sf-overlay--modal sf-hidden" data-role="pause-overlay">
        <div class="sf-modal-card">
          <h2 class="sf-modal-title">PAUSED</h2>
          <p class="sf-modal-sub">Catch your breath before dropping back in.</p>
          <div class="sf-btn-stack">
            <button type="button" class="sf-primary-btn" data-role="resume-btn">
              ${renderIcon('play')}
              <span>RESUME</span>
            </button>
            <button type="button" class="sf-secondary-btn" data-role="pause-mute-btn">
              ${renderIcon('sound_on')}
              <span>AUDIO: ON</span>
            </button>
            <button type="button" class="sf-secondary-btn" data-role="pause-restart-btn">
              ${renderIcon('slide_bolt')}
              <span>RESTART RUN</span>
            </button>
          </div>
        </div>
      </div>

      <!-- GAME OVER / RUN SUMMARY OVERLAY -->
      <div class="sf-overlay sf-overlay--modal sf-hidden" data-role="gameover-overlay">
        <div class="sf-modal-card">
          <h2 class="sf-modal-title sf-modal-title--gameover">WIPED OUT</h2>
          <p class="sf-modal-sub">The midway claimed another slider.</p>
          <div class="sf-stats-grid">
            <div class="sf-stat-box">
              <span class="sf-stat-label">Score</span>
              <span class="sf-stat-value sf-stat-value--accent" data-role="go-score">0</span>
            </div>
            <div class="sf-stat-box">
              <span class="sf-stat-label">Best Score</span>
              <span class="sf-stat-value" data-role="go-best">0</span>
            </div>
            <div class="sf-stat-box">
              <span class="sf-stat-label">Round</span>
              <span class="sf-stat-value" data-role="go-round">1</span>
            </div>
            <div class="sf-stat-box">
              <span class="sf-stat-label">Best Combo</span>
              <span class="sf-stat-value" data-role="go-combo">x1</span>
            </div>
          </div>
          <button type="button" class="sf-primary-btn" data-testid="retry-btn" data-role="retry-btn">
            ${renderIcon('slide_bolt')}
            <span>SLIDE AGAIN</span>
          </button>
        </div>
      </div>
    `;

    container.appendChild(this.root);

    // Query references
    this.stunVignette = this.query('[data-role="stun-vignette"]');
    this.topBar = this.query('[data-role="top-bar"]');
    this.hpPill = this.query('[data-role="hp-pill"]');
    this.roundBadge = this.query('[data-role="round-badge"]');
    this.takedownText = this.query('[data-role="takedown-text"]');
    this.takedownFill = this.query('[data-role="takedown-fill"]');
    this.alliesPill = this.query('[data-role="allies-pill"]');
    this.alliesText = this.query('[data-role="allies-text"]');
    this.gearStrip = this.query('[data-role="gear-strip"]');
    this.gearStripIcon = this.query('[data-role="gear-strip-icon"]');
    this.gearStripName = this.query('[data-role="gear-strip-name"]');
    this.gearStripFill = this.query('[data-role="gear-strip-fill"]');
    this.scoreVal = this.query('[data-role="score-val"]');
    this.comboBadge = this.query('[data-role="combo-badge"]');
    this.comboText = this.query('[data-role="combo-text"]');
    this.comboBarFill = this.query('[data-role="combo-fill"]');
    this.muteBtn = this.query('[data-role="mute-btn"]');
    this.pauseBtn = this.query('[data-role="pause-btn"]');

    this.noticeSlot = this.query('[data-role="notice-slot"]');
    this.noticeIcon = this.query('[data-role="notice-icon"]');
    this.noticeText = this.query('[data-role="notice-text"]');

    this.bossBarWrap = this.query('[data-role="boss-bar-wrap"]');
    this.bossNameText = this.query('[data-role="boss-name"]');
    this.bossDizzyBadge = this.query('[data-role="boss-dizzy"]');
    this.bossFill = this.query('[data-role="boss-fill"]');

    this.joystickBase = this.query('[data-role="joy-base"]');
    this.joystickKnob = this.query('[data-role="joy-knob"]');
    this.slideBtn = this.query('[data-role="slide-btn"]');
    this.slideRingFg = this.query('[data-role="slide-ring-fg"]');
    this.slideIconWrap = this.query('[data-role="slide-icon"]');

    this.titleOverlay = this.query('[data-role="title-overlay"]');
    this.titleBestPill = this.query('[data-role="title-best-pill"]');
    this.titleBestVal = this.query('[data-role="title-best-val"]');
    this.titleVersionTag = this.query('[data-role="version-tag"]');
    this.playBtn = this.query('[data-role="play-btn"]');

    this.victoryOverlay = this.query('[data-role="victory-overlay"]');
    this.victorySub = this.query('[data-role="victory-sub"]');
    this.draftGrid = this.query('[data-role="draft-grid"]');

    this.pauseOverlay = this.query('[data-role="pause-overlay"]');
    this.resumeBtn = this.query('[data-role="resume-btn"]');
    this.pauseMuteBtn = this.query('[data-role="pause-mute-btn"]');
    this.pauseRestartBtn = this.query('[data-role="pause-restart-btn"]');

    this.gameOverOverlay = this.query('[data-role="gameover-overlay"]');
    this.goScoreVal = this.query('[data-role="go-score"]');
    this.goBestVal = this.query('[data-role="go-best"]');
    this.goRoundVal = this.query('[data-role="go-round"]');
    this.goComboVal = this.query('[data-role="go-combo"]');
    this.retryBtn = this.query('[data-role="retry-btn"]');

    // Wire events
    this.onPlayClick = () => this.callbacks.onPlay();
    this.onRestartClick = () => this.callbacks.onRestart();
    this.onResumeClick = () => this.callbacks.onResume();
    this.onPauseClick = () => this.callbacks.onTogglePause();
    this.onMuteClick = () => this.callbacks.onToggleMute();
    this.onDraftClick = (e: MouseEvent) => {
      const target = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>(
        '[data-upgrade-id]',
      );
      if (!target) return;
      const upgradeId = target.dataset.upgradeId as RoundUpgradeId | undefined;
      if (upgradeId) {
        this.callbacks.onPickUpgrade(upgradeId);
      }
    };

    this.playBtn.addEventListener('click', this.onPlayClick);
    this.retryBtn.addEventListener('click', this.onRestartClick);
    this.resumeBtn.addEventListener('click', this.onResumeClick);
    this.pauseRestartBtn.addEventListener('click', this.onRestartClick);
    this.pauseBtn.addEventListener('click', this.onPauseClick);
    this.muteBtn.addEventListener('click', this.onMuteClick);
    this.pauseMuteBtn.addEventListener('click', this.onMuteClick);
    this.draftGrid.addEventListener('click', this.onDraftClick);
  }

  private query<T extends Element>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) {
      throw new Error(`GameHUD: missing element for selector ${selector}`);
    }
    return el;
  }

  public getSlideButtonElement(): HTMLButtonElement {
    return this.slideBtn;
  }

  public showNotice(notice: HudNotice): void {
    const now = performance.now();
    if (
      this.activeNotice &&
      now < this.activeNotice.expiresAtMs &&
      notice.priority > this.activeNotice.notice.priority
    ) {
      // Lower priority (higher number) does not preempt active higher-priority notice
      return;
    }

    const durationMs = Math.max(800, notice.durationSec * 1000);
    this.activeNotice = {
      notice,
      expiresAtMs: now + durationMs,
    };

    this.noticeSlot.style.borderColor = notice.color;
    this.noticeSlot.style.boxShadow = `0 6px 22px rgba(0, 0, 0, 0.55), 0 0 16px ${notice.color}44`;
    this.noticeIcon.style.color = notice.color;
    this.noticeIcon.innerHTML = notice.icon
      ? renderIcon(notice.icon)
      : renderIcon('boss_warning');
    this.noticeText.textContent = notice.text;

    // Retrigger subtle entrance pop cleanly
    this.noticeSlot.classList.remove('is-visible');
    void this.noticeSlot.offsetWidth;
    this.noticeSlot.classList.add('is-visible');
  }

  public clearNotices(): void {
    this.activeNotice = null;
    this.noticeSlot.classList.remove('is-visible');
  }

  public updateJoystick(state: JoystickVisualState): void {
    if (state.active !== this.lastJoyActive) {
      this.lastJoyActive = state.active;
      this.joystickBase.classList.toggle('is-active', state.active);
      this.joystickKnob.classList.toggle('is-active', state.active);
    }

    if (!state.active) return;

    const ox = Math.round(state.originX);
    const oy = Math.round(state.originY);
    if (ox !== this.lastJoyOriginX || oy !== this.lastJoyOriginY) {
      this.lastJoyOriginX = ox;
      this.lastJoyOriginY = oy;
      this.joystickBase.style.transform = `translate3d(${ox}px, ${oy}px, 0)`;
    }

    const kx = Math.round(state.knobX);
    const ky = Math.round(state.knobY);
    if (kx !== this.lastJoyKnobX || ky !== this.lastJoyKnobY) {
      this.lastJoyKnobX = kx;
      this.lastJoyKnobY = ky;
      this.joystickKnob.style.transform = `translate3d(${kx}px, ${ky}px, 0)`;
    }
  }

  public update(snapshot: HudSnapshot): void {
    // 1. Auto-expire single-slot notice
    if (this.activeNotice && performance.now() >= this.activeNotice.expiresAtMs) {
      this.clearNotices();
    }

    // Track best combo per run
    if (
      snapshot.phase === 'title' ||
      (snapshot.phase === 'playing' && snapshot.elapsedSec < this.lastElapsedSec)
    ) {
      this.bestComboInRun = 0;
    }
    this.lastElapsedSec = snapshot.elapsedSec;
    if (snapshot.combo > this.bestComboInRun) {
      this.bestComboInRun = snapshot.combo;
    }

    // 2. Embedded flag & version
    if (snapshot.isEmbedded !== this.lastEmbedded) {
      this.lastEmbedded = snapshot.isEmbedded;
      this.root.classList.toggle('is-embedded', snapshot.isEmbedded);
    }

    if (snapshot.version !== this.lastVersion) {
      this.lastVersion = snapshot.version;
      this.titleVersionTag.textContent = snapshot.version ? `v${snapshot.version}` : '';
    }

    // 3. Stun vignette
    if (snapshot.stunned !== this.lastStunned) {
      this.lastStunned = snapshot.stunned;
      this.stunVignette.classList.toggle('is-active', snapshot.stunned);
    }

    // 4. Phase & Pause visibility transitions
    const phaseChanged = snapshot.phase !== this.lastPhase;
    const pauseChanged = snapshot.paused !== this.lastPaused;
    if (phaseChanged || pauseChanged) {
      this.lastPhase = snapshot.phase;
      this.lastPaused = snapshot.paused;

      const inActiveGameplay =
        snapshot.phase === 'playing' ||
        snapshot.phase === 'boss_intro' ||
        snapshot.phase === 'boss';

      this.topBar.classList.toggle('sf-hidden', !inActiveGameplay);
      this.slideBtn.classList.toggle(
        'sf-hidden',
        !inActiveGameplay || snapshot.paused,
      );

      this.titleOverlay.classList.toggle('sf-hidden', snapshot.phase !== 'title');
      this.victoryOverlay.classList.toggle('sf-hidden', snapshot.phase !== 'victory');
      this.gameOverOverlay.classList.toggle('sf-hidden', snapshot.phase !== 'gameover');
      this.pauseOverlay.classList.toggle(
        'sf-hidden',
        !(inActiveGameplay && snapshot.paused),
      );

      if (!inActiveGameplay) {
        this.updateJoystick({
          active: false,
          originX: 0,
          originY: 0,
          knobX: 0,
          knobY: 0,
        });
      }

      if (snapshot.phase === 'gameover') {
        this.goScoreVal.textContent = snapshot.score.toLocaleString();
        this.goBestVal.textContent = snapshot.bestScore.toLocaleString();
        this.goRoundVal.textContent = String(snapshot.round);
        this.goComboVal.textContent = `x${Math.max(1, this.bestComboInRun)}`;
      }
    }

    // 5. Title Best Score
    if (snapshot.bestScore !== this.lastBestScore) {
      this.lastBestScore = snapshot.bestScore;
      this.titleBestPill.classList.toggle('sf-hidden', snapshot.bestScore <= 0);
      this.titleBestVal.textContent = snapshot.bestScore.toLocaleString();
    }

    // 6. Audio Mute state
    if (snapshot.muted !== this.lastMuted) {
      this.lastMuted = snapshot.muted;
      const iconHtml = renderIcon(snapshot.muted ? 'sound_off' : 'sound_on');
      this.muteBtn.innerHTML = iconHtml;
      this.pauseMuteBtn.innerHTML = `${iconHtml}<span>AUDIO: ${snapshot.muted ? 'OFF' : 'ON'}</span>`;
    }

    // 7. HP Pips
    if (snapshot.hp !== this.lastHp || snapshot.maxHp !== this.lastMaxHp) {
      this.lastHp = snapshot.hp;
      this.lastMaxHp = snapshot.maxHp;
      this.renderHp(snapshot.hp, snapshot.maxHp);
    }

    // 8. Round & Takedown Progress
    if (snapshot.round !== this.lastRound) {
      this.lastRound = snapshot.round;
      this.roundBadge.textContent = `R${snapshot.round}`;
      this.victorySub.textContent = `Round ${snapshot.round} Cleared — Pick 1 Permanent Gear Mod`;
    }

    if (
      snapshot.takedowns !== this.lastTakedowns ||
      snapshot.takedownsForBoss !== this.lastTakedownsForBoss
    ) {
      this.lastTakedowns = snapshot.takedowns;
      this.lastTakedownsForBoss = snapshot.takedownsForBoss;
      const clamped = Math.min(snapshot.takedowns, snapshot.takedownsForBoss);
      this.takedownText.textContent = `${clamped}/${snapshot.takedownsForBoss}`;
      const pct =
        snapshot.takedownsForBoss > 0
          ? Math.min(100, Math.round((clamped / snapshot.takedownsForBoss) * 100))
          : 100;
      this.takedownFill.style.width = `${pct}%`;
    }

    // 9. Wingman Allies Badge
    if (snapshot.alliesCount !== this.lastAllies) {
      this.lastAllies = snapshot.alliesCount;
      this.alliesPill.classList.toggle('sf-hidden', snapshot.alliesCount <= 0);
      this.alliesText.textContent = String(snapshot.alliesCount);
    }

    // 10. Next Gear Micro-Strip
    const nextGearKey = snapshot.nextGear ? snapshot.nextGear.id : 'MAX';
    const nextGearPct = Math.max(0, Math.min(100, Math.round(snapshot.nextGearProgress * 100)));
    if (nextGearKey !== this.lastNextGearKey) {
      this.lastNextGearKey = nextGearKey;
      if (snapshot.nextGear) {
        this.gearStrip.classList.remove('sf-hidden');
        this.gearStripIcon.innerHTML = renderIcon(snapshot.nextGear.icon);
        this.gearStripIcon.style.color = snapshot.nextGear.color;
        this.gearStripName.textContent = snapshot.nextGear.shortName;
        this.gearStripFill.style.background = snapshot.nextGear.color;
      } else {
        this.gearStrip.classList.add('sf-hidden');
      }
    }
    if (snapshot.nextGear && nextGearPct !== this.lastNextGearPct) {
      this.lastNextGearPct = nextGearPct;
      this.gearStripFill.style.width = `${nextGearPct}%`;
    }

    // 11. Score & Combo
    if (snapshot.score !== this.lastScore) {
      this.lastScore = snapshot.score;
      this.scoreVal.textContent = snapshot.score.toLocaleString();
    }

    if (snapshot.combo !== this.lastCombo) {
      this.lastCombo = snapshot.combo;
      this.comboBadge.classList.toggle('sf-hidden', snapshot.combo < 2);
      if (snapshot.combo >= 2) {
        this.comboText.textContent = `x${snapshot.combo}`;
      }
    }

    const comboPct =
      snapshot.combo >= 2
        ? Math.max(0, Math.min(100, Math.round(snapshot.comboTimerRatio * 100)))
        : 0;
    if (comboPct !== this.lastComboPct) {
      this.lastComboPct = comboPct;
      this.comboBarFill.style.width = `${comboPct}%`;
    }

    // 12. Boss / Mini-Boss HP Bar
    const showBoss = snapshot.phase === 'boss' || snapshot.phase === 'boss_intro';
    const showMiniBoss = !showBoss && snapshot.phase === 'playing' && snapshot.miniBossActive;
    const bossMode: 'none' | 'boss' | 'miniboss' = showBoss
      ? 'boss'
      : showMiniBoss
        ? 'miniboss'
        : 'none';

    if (bossMode !== this.lastBossMode) {
      this.lastBossMode = bossMode;
      this.bossBarWrap.classList.toggle('sf-hidden', bossMode === 'none');
      this.bossBarWrap.classList.toggle('is-miniboss', bossMode === 'miniboss');
    }

    if (bossMode !== 'none') {
      const name = bossMode === 'boss' ? snapshot.bossName : snapshot.miniBossName;
      const curHp = bossMode === 'boss' ? snapshot.bossHp : snapshot.miniBossHp;
      const maxHp = bossMode === 'boss' ? snapshot.bossMaxHp : snapshot.miniBossMaxHp;
      const dizzy = bossMode === 'boss' ? snapshot.bossDizzy : false;

      if (name !== this.lastBossName) {
        this.lastBossName = name;
        this.bossNameText.textContent = name;
      }

      const pct = maxHp > 0 ? Math.max(0, Math.min(100, Math.round((curHp / maxHp) * 100))) : 0;
      if (pct !== this.lastBossPct) {
        this.lastBossPct = pct;
        this.bossFill.style.width = `${pct}%`;
      }

      if (dizzy !== this.lastBossDizzy) {
        this.lastBossDizzy = dizzy;
        this.bossDizzyBadge.classList.toggle('sf-hidden', !dizzy);
      }
    }

    // 13. Slide Action Button (radial cooldown ring + active gear tier glow)
    const clampedRatio = Math.max(0, Math.min(1, snapshot.slideCooldownRatio));
    const quantizedRatio = Math.round(clampedRatio * 100) / 100;
    if (quantizedRatio !== this.lastSlideRatio) {
      this.lastSlideRatio = quantizedRatio;
      const offset = SLIDE_RING_CIRCUMFERENCE * (1 - quantizedRatio);
      this.slideRingFg.style.strokeDashoffset = offset.toFixed(2);
      this.slideBtn.classList.toggle('is-cooling', quantizedRatio < 0.99);
    }

    if (snapshot.isSliding !== this.lastIsSliding) {
      this.lastIsSliding = snapshot.isSliding;
      this.slideBtn.classList.toggle('is-sliding', snapshot.isSliding);
    }

    if (snapshot.activeGearIcon !== this.lastActiveGearIcon) {
      this.lastActiveGearIcon = snapshot.activeGearIcon;
      this.slideIconWrap.innerHTML = renderIcon(snapshot.activeGearIcon);
    }

    if (snapshot.activeGearColor !== this.lastActiveGearColor) {
      this.lastActiveGearColor = snapshot.activeGearColor;
      this.slideBtn.style.setProperty('--sf-slide-color', snapshot.activeGearColor);
      this.slideBtn.style.setProperty('--sf-slide-glow', `${snapshot.activeGearColor}77`);
    }

    // 14. Victory 3-Card Roguelite Draft
    if (snapshot.phase === 'victory') {
      const draftKey = snapshot.upgradeChoices
        .map((c) => `${c.id}:${snapshot.roundUpgrades[c.id] ?? 0}`)
        .join('|');
      if (draftKey !== this.lastDraftKey) {
        this.lastDraftKey = draftKey;
        this.renderDraftCards(snapshot);
      }
    }
  }

  private renderHp(hp: number, maxHp: number): void {
    const safeMax = Math.max(1, maxHp);
    const safeHp = Math.max(0, Math.min(safeMax, hp));

    if (safeMax > 8) {
      this.hpPill.innerHTML = `
        <span class="sf-hp-compact">
          ${renderIcon('heart')}
          <span>${safeHp}/${safeMax}</span>
        </span>
      `;
      return;
    }

    let html = '';
    for (let i = 0; i < safeMax; i++) {
      const emptyClass = i < safeHp ? '' : ' is-empty';
      html += `<span class="sf-hp-pip${emptyClass}">${renderIcon('heart')}</span>`;
    }
    this.hpPill.innerHTML = html;
  }

  private renderDraftCards(snapshot: HudSnapshot): void {
    const cardsHtml = snapshot.upgradeChoices
      .map((card) => {
        const stacks = snapshot.roundUpgrades[card.id] ?? 0;
        const badgeLabel = stacks > 0 ? `LV.${stacks + 1}` : 'NEW';
        return `
          <button
            type="button"
            class="sf-draft-card"
            data-upgrade-id="${card.id}"
            style="--card-accent: ${card.color};"
          >
            <div class="sf-draft-icon-wrap">${renderIcon(card.icon)}</div>
            <div class="sf-draft-body">
              <div class="sf-draft-top">
                <span class="sf-draft-name">${card.name}</span>
                <span class="sf-draft-stack">${badgeLabel}</span>
              </div>
              <div class="sf-draft-desc">${card.description}</div>
            </div>
          </button>
        `;
      })
      .join('');

    this.draftGrid.innerHTML = cardsHtml;
  }

  public dispose(): void {
    this.playBtn.removeEventListener('click', this.onPlayClick);
    this.retryBtn.removeEventListener('click', this.onRestartClick);
    this.resumeBtn.removeEventListener('click', this.onResumeClick);
    this.pauseRestartBtn.removeEventListener('click', this.onRestartClick);
    this.pauseBtn.removeEventListener('click', this.onPauseClick);
    this.muteBtn.removeEventListener('click', this.onMuteClick);
    this.pauseMuteBtn.removeEventListener('click', this.onMuteClick);
    this.draftGrid.removeEventListener('click', this.onDraftClick);
    this.root.remove();
  }
}
