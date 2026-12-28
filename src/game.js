import { sound } from './audio.js';

const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

// UI Elements
const hud = document.getElementById('hud');
const controlsBar = document.getElementById('controls-bar');
const hudLevel = document.getElementById('hud-level');
const hudLevelName = document.getElementById('hud-level-name');
const hudObjective = document.getElementById('hud-objective');
const hudRatio = document.getElementById('hud-ratio');
const hudIntegrity = document.getElementById('hud-integrity');
const feedbackPill = document.getElementById('feedback-pill');

const screenTitle = document.getElementById('screen-title');
const screenVictory = document.getElementById('screen-victory');
const screenGameover = document.getElementById('screen-gameover');
const victoryTitle = document.getElementById('victory-title');
const victoryDesc = document.getElementById('victory-desc');
const gameoverReason = document.getElementById('gameover-reason');

const btnStart = document.getElementById('btn-start');
const btnNextLevel = document.getElementById('btn-next-level');
const btnReplayVictory = document.getElementById('btn-replay-victory');
const btnRetry = document.getElementById('btn-retry');
const btnRestartHud = document.getElementById('btn-restart-hud');
const btnMuteHud = document.getElementById('btn-mute-hud');
const btnPluck = document.getElementById('btn-pluck');

/**
 * @typedef {Object} LevelConfig
 * @property {number} id
 * @property {string} name
 * @property {string} objective
 * @property {number[]} targetPositions
 * @property {number} tolerance
 * @property {number[]} initialBridges
 * @property {boolean} windEnabled
 * @property {Array<Object>} sentries
 * @property {string} victoryDesc
 */
/** @type {LevelConfig[]} */
const LEVELS = [
  {
    id: 1,
    name: 'THE FIRST HARMONIC',
    objective: 'Divide the string into 1 : 1',
    targetPositions: [0.5],
    tolerance: 0.025,
    initialBridges: [0.28],
    windEnabled: false,
    sentries: [],
    victoryDesc: 'The twin monoliths hum in perfect unison. You are ready for the Shifting Sands.'
  },
  {
    id: 2,
    name: 'SHIFTING SANDS & SENTRIES',
    objective: 'Divide into 1 : 2 : 1 — avoid Sentries & Wind',
    targetPositions: [0.25, 0.75],
    tolerance: 0.025,
    initialBridges: [0.18, 0.82],
    windEnabled: true,
    sentries: [
      { xRatio: 0.3, yOffset: -125, speed: 0.14, dir: 1, range: [0.15, 0.85], coneWidth: 0.16 },
      { xRatio: 0.7, yOffset: 125, speed: 0.17, dir: -1, range: [0.15, 0.85], coneWidth: 0.16 }
    ],
    victoryDesc: 'You mastered the desert winds and silenced the ancient sentries. All harmonics restored!'
  }
];

// Game State
let state = {
  screen: 'title', // 'title' | 'playing' | 'victory' | 'gameover'
  levelIndex: 0,
  bridges: [], // normalized positions 0..1
  selectedBridge: 0,
  draggingBridge: -1,
  integrity: 3,
  maxIntegrity: 3,
  vibrationAmp: 0,
  vibrationPhase: 0,
  flashRed: 0,
  flashGold: 0,
  windForce: 0,
  windTimer: 0,
  sentries: [],
  particles: [],
  ambientMotes: [],
  keys: {}
};

// Geometry helpers
function getMonochordBounds() {
  const w = canvas.width;
  const h = canvas.height;
  const marginX = Math.max(90, w * 0.14);
  const leftX = marginX;
  const rightX = w - marginX;
  const y = h * 0.52;
  return { leftX, rightX, width: rightX - leftX, y };
}

function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  initAmbientMotes();
}

function initAmbientMotes() {
  state.ambientMotes = [];
  const count = canvas.width < 720 ? 24 : 45;
  for (let i = 0; i < count; i++) {
    state.ambientMotes.push({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      r: 1 + Math.random() * 2.2,
      vx: 8 + Math.random() * 14,
      vy: -4 + Math.random() * 8,
      alpha: 0.15 + Math.random() * 0.45
    });
  }
}

function spawnParticles(x, y, color, count = 18) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 40 + Math.random() * 140;
    state.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0.6 + Math.random() * 0.5,
      maxLife: 1.1,
      r: 2 + Math.random() * 3,
      color
    });
  }
}

function loadLevel(index) {
  state.levelIndex = index;
  const lvl = LEVELS[index];
  state.bridges = [...lvl.initialBridges];
  state.selectedBridge = 0;
  state.draggingBridge = -1;
  state.integrity = state.maxIntegrity;
  state.vibrationAmp = 0;
  state.flashRed = 0;
  state.flashGold = 0;
  state.windForce = 0;
  state.windTimer = 0;
  state.particles = [];
  state.sentries = lvl.sentries.map(s => ({ ...s, alert: 0 }));
  state.screen = 'playing';

  // Update UI
  screenTitle.classList.add('hidden');
  screenVictory.classList.add('hidden');
  screenGameover.classList.add('hidden');
  hud.classList.remove('hidden');
  controlsBar.classList.remove('hidden');

  hudLevel.textContent = `LEVEL ${lvl.id}`;
  hudLevelName.textContent = lvl.name;
  hudObjective.textContent = lvl.objective;
  updateHUD();
}

function getSegments() {
  const sorted = [...state.bridges].sort((a, b) => a - b);
  const pts = [0, ...sorted, 1];
  const segs = [];
  for (let i = 0; i < pts.length - 1; i++) {
    segs.push(pts[i + 1] - pts[i]);
  }
  return segs;
}

function isAligned() {
  const lvl = LEVELS[state.levelIndex];
  const sorted = [...state.bridges].sort((a, b) => a - b);
  return lvl.targetPositions.every((target, i) => Math.abs(sorted[i] - target) <= lvl.tolerance);
}

function updateHUD() {
  const segs = getSegments();
  const minSeg = Math.min(...segs);
  const ratioStr = segs.map(s => (s / Math.max(0.01, minSeg)).toFixed(2)).join(' : ');
  hudRatio.textContent = ratioStr;

  const diamonds = [];
  for (let i = 0; i < state.maxIntegrity; i++) {
    diamonds.push(i < state.integrity ? '♦' : '◇');
  }
  hudIntegrity.textContent = diamonds.join(' ');

  const aligned = isAligned();
  if (aligned) {
    feedbackPill.textContent = 'Harmonic Aligned! Press SPACE to Pluck';
    feedbackPill.className = 'feedback-pill aligned';
  } else if (LEVELS[state.levelIndex].windEnabled && Math.abs(state.windForce) > 0.015) {
    feedbackPill.textContent = 'Desert Wind Gusting! Stabilize bridges';
    feedbackPill.className = 'feedback-pill danger';
  } else {
    feedbackPill.textContent = 'Slide bridges to match target ratio';
    feedbackPill.className = 'feedback-pill';
  }
}

function pluckString() {
  if (state.screen !== 'playing') return;

  const lvl = LEVELS[state.levelIndex];
  const segs = getSegments();
  const aligned = isAligned();
  const bounds = getMonochordBounds();

  state.vibrationAmp = 24;
  state.vibrationPhase = 0;

  // Check sentry detection
  for (const s of state.sentries) {
    const sentryLeft = s.xRatio - s.coneWidth / 2;
    const sentryRight = s.xRatio + s.coneWidth / 2;
    // If sentry cone overlaps the central string area (0.15..0.85)
    if (sentryRight > 0.15 && sentryLeft < 0.85) {
      sound.playFail();
      triggerGameOver('A sound-sensitive sentry heard your pluck! Time your plucks when sentries patrol away.');
      return;
    }
  }

  sound.playPluck(segs, aligned);

  if (aligned) {
    state.flashGold = 1;
    for (const b of state.bridges) {
      spawnParticles(bounds.leftX + b * bounds.width, bounds.y, '#e6b85c', 26);
    }
    setTimeout(() => {
      if (state.screen === 'playing') {
        triggerVictory();
      }
    }, 650);
  } else {
    state.flashRed = 1;
    state.integrity -= 1;
    spawnParticles(bounds.leftX + bounds.width * 0.5, bounds.y, '#ef4444', 18);
    updateHUD();
    if (state.integrity <= 0) {
      sound.playFail();
      triggerGameOver('Dissonance shattered the monochord! Align the bridges to the exact target ratio before plucking.');
    }
  }
}

function triggerVictory() {
  state.screen = 'victory';
  sound.playVictory();
  const lvl = LEVELS[state.levelIndex];
  victoryTitle.textContent = `LEVEL ${lvl.id} COMPLETE`;
  victoryDesc.textContent = lvl.victoryDesc;
  if (state.levelIndex >= LEVELS.length - 1) {
    btnNextLevel.classList.add('hidden');
  } else {
    btnNextLevel.classList.remove('hidden');
  }
  screenVictory.classList.remove('hidden');
}

function triggerGameOver(reason) {
  state.screen = 'gameover';
  gameoverReason.textContent = reason;
  screenGameover.classList.remove('hidden');
}

// Input Handling
window.addEventListener('keydown', e => {
  if (e.code === 'Space') e.preventDefault();
  state.keys[e.code] = true;
  if (state.screen === 'playing') {
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      pluckString();
    } else if (e.code === 'Tab') {
      e.preventDefault();
      state.selectedBridge = (state.selectedBridge + 1) % state.bridges.length;
    } else if (e.code === 'Digit1' && state.bridges.length >= 1) {
      state.selectedBridge = 0;
    } else if (e.code === 'Digit2' && state.bridges.length >= 2) {
      state.selectedBridge = 1;
    } else if (e.code === 'KeyR') {
      loadLevel(state.levelIndex);
    } else if (e.code === 'KeyM') {
      const muted = sound.toggleMute();
      btnMuteHud.textContent = muted ? '🔇' : '🔊';
      btnMuteHud.classList.toggle('muted', muted);
    }
  } else if (state.screen === 'gameover' && e.code === 'KeyR') {
    loadLevel(state.levelIndex);
  }
});

window.addEventListener('keyup', e => {
  state.keys[e.code] = false;
});

canvas.addEventListener('mousedown', e => {
  if (state.screen !== 'playing') return;
  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;
  const bounds = getMonochordBounds();

  // Check if clicking a bridge
  for (let i = 0; i < state.bridges.length; i++) {
    const bx = bounds.leftX + state.bridges[i] * bounds.width;
    const by = bounds.y;
    if (Math.hypot(mx - bx, my - by) < 34) {
      state.draggingBridge = i;
      state.selectedBridge = i;
      return;
    }
  }

  // Otherwise if clicking near the string, pluck
  if (Math.abs(my - bounds.y) < 36 && mx >= bounds.leftX && mx <= bounds.rightX) {
    pluckString();
  }
});

window.addEventListener('mousemove', e => {
  if (state.draggingBridge === -1 || state.screen !== 'playing') return;
  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const bounds = getMonochordBounds();
  let norm = (mx - bounds.leftX) / bounds.width;
  norm = Math.max(0.08, Math.min(0.92, norm));
  if (Math.abs(state.bridges[state.draggingBridge] - norm) > 0.012) {
    sound.playSlide();
  }
  state.bridges[state.draggingBridge] = norm;
  updateHUD();
});

window.addEventListener('mouseup', () => {
  state.draggingBridge = -1;
});

canvas.addEventListener('touchstart', e => {
  if (state.screen !== 'playing' || !e.touches.length) return;
  const rect = canvas.getBoundingClientRect();
  const mx = e.touches[0].clientX - rect.left;
  const my = e.touches[0].clientY - rect.top;
  const bounds = getMonochordBounds();
  for (let i = 0; i < state.bridges.length; i++) {
    const bx = bounds.leftX + state.bridges[i] * bounds.width;
    if (Math.hypot(mx - bx, my - bounds.y) < 42) {
      state.draggingBridge = i;
      state.selectedBridge = i;
      e.preventDefault();
      return;
    }
  }
}, { passive: false });

canvas.addEventListener('touchmove', e => {
  if (state.draggingBridge === -1 || state.screen !== 'playing' || !e.touches.length) return;
  const rect = canvas.getBoundingClientRect();
  const mx = e.touches[0].clientX - rect.left;
  const bounds = getMonochordBounds();
  let norm = Math.max(0.08, Math.min(0.92, (mx - bounds.leftX) / bounds.width));
  state.bridges[state.draggingBridge] = norm;
  updateHUD();
  e.preventDefault();
}, { passive: false });

canvas.addEventListener('touchend', () => {
  state.draggingBridge = -1;
});

// UI Buttons
btnStart.addEventListener('click', () => {
  sound.init();
  loadLevel(0);
});
btnNextLevel.addEventListener('click', () => loadLevel(state.levelIndex + 1));
btnReplayVictory.addEventListener('click', () => loadLevel(state.levelIndex));
btnRetry.addEventListener('click', () => loadLevel(state.levelIndex));
btnRestartHud.addEventListener('click', () => loadLevel(state.levelIndex));
btnMuteHud.addEventListener('click', () => {
  const muted = sound.toggleMute();
  btnMuteHud.textContent = muted ? '🔇' : '🔊';
  btnMuteHud.classList.toggle('muted', muted);
});
btnPluck.addEventListener('click', () => pluckString());

// Main Update Loop
let lastTime = performance.now();
function update(dt) {
  // Ambient motes
  for (const m of state.ambientMotes) {
    m.x += (m.vx + state.windForce * 900) * dt;
    m.y += m.vy * dt;
    if (m.x > canvas.width + 10) m.x = -10;
    if (m.x < -10) m.x = canvas.width + 10;
    if (m.y > canvas.height + 10) m.y = -10;
    if (m.y < -10) m.y = canvas.height + 10;
  }

  // Particles
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
    if (p.life <= 0) state.particles.splice(i, 1);
  }

  if (state.screen !== 'playing') return;

  const lvl = LEVELS[state.levelIndex];

  // Keyboard bridge movement
  const fine = state.keys['ShiftLeft'] || state.keys['ShiftRight'] ? 0.08 : 0.28;
  let moved = false;
  if (state.keys['ArrowLeft'] || state.keys['KeyA']) {
    state.bridges[state.selectedBridge] = Math.max(0.08, state.bridges[state.selectedBridge] - fine * dt);
    moved = true;
  }
  if (state.keys['ArrowRight'] || state.keys['KeyD']) {
    state.bridges[state.selectedBridge] = Math.min(0.92, state.bridges[state.selectedBridge] + fine * dt);
    moved = true;
  }

  // Desert Wind (Level 2)
  if (lvl.windEnabled) {
    state.windTimer += dt;
    state.windForce = Math.sin(state.windTimer * 0.9) * 0.028;
    if (state.draggingBridge === -1) {
      for (let i = 0; i < state.bridges.length; i++) {
        state.bridges[i] = Math.max(0.08, Math.min(0.92, state.bridges[i] + state.windForce * dt));
      }
      moved = true;
    }
  }

  // Sentries patrol
  for (const s of state.sentries) {
    s.xRatio += s.speed * s.dir * dt;
    if (s.xRatio > s.range[1]) {
      s.xRatio = s.range[1];
      s.dir = -1;
    } else if (s.xRatio < s.range[0]) {
      s.xRatio = s.range[0];
      s.dir = 1;
    }
  }

  // Clamp bridge spacing so bridges never overlap
  if (state.bridges.length === 2) {
    const minGap = 0.06;
    if (Math.abs(state.bridges[0] - state.bridges[1]) < minGap) {
      if (state.selectedBridge === 0) {
        state.bridges[0] = Math.max(0.08, state.bridges[1] - minGap);
      } else {
        state.bridges[1] = Math.min(0.92, state.bridges[0] + minGap);
      }
    }
  }

  if (moved) updateHUD();

  // Vibration decay
  if (state.vibrationAmp > 0.1) {
    state.vibrationAmp *= Math.pow(0.08, dt);
    state.vibrationPhase += dt * 48;
  } else {
    state.vibrationAmp = 0;
  }

  if (state.flashRed > 0) state.flashRed = Math.max(0, state.flashRed - dt * 2.5);
  if (state.flashGold > 0) state.flashGold = Math.max(0, state.flashGold - dt * 1.5);
}

// Rendering
function drawBackground(w, h) {
  const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
  skyGrad.addColorStop(0, '#0c0806');
  skyGrad.addColorStop(0.55, '#1f140d');
  skyGrad.addColorStop(1, '#332013');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  // Sun / Moon disc
  const sunX = w * 0.5;
  const sunY = h * 0.24;
  const sunGrad = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 130);
  sunGrad.addColorStop(0, 'rgba(230, 184, 92, 0.35)');
  sunGrad.addColorStop(0.5, 'rgba(201, 138, 50, 0.1)');
  sunGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = sunGrad;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 130, 0, Math.PI * 2);
  ctx.fill();

  // Inner sun disc
  ctx.fillStyle = 'rgba(245, 210, 130, 0.22)';
  ctx.beginPath();
  ctx.arc(sunX, sunY, 38, 0, Math.PI * 2);
  ctx.fill();

  // Distant Dunes
  ctx.fillStyle = '#24160d';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.78);
  ctx.quadraticCurveTo(w * 0.25, h * 0.68, w * 0.55, h * 0.76);
  ctx.quadraticCurveTo(w * 0.8, h * 0.83, w, h * 0.72);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fill();

  // Ambient dust motes
  for (const m of state.ambientMotes) {
    ctx.fillStyle = `rgba(230, 184, 92, ${m.alpha})`;
    if (Math.abs(state.windForce) > 0.015) {
      ctx.fillRect(m.x, m.y, m.r * 5, 1.5);
    } else {
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawMonolith(x, y, isLeft) {
  const mw = 48;
  const mh = 220;
  const mx = isLeft ? x - mw : x;
  const my = y - mh / 2;

  const grad = ctx.createLinearGradient(mx, my, mx + mw, my + mh);
  grad.addColorStop(0, '#593d25');
  grad.addColorStop(1, '#2b1b0f');
  ctx.fillStyle = grad;
  ctx.strokeStyle = 'rgba(230, 184, 92, 0.45)';
  ctx.lineWidth = 2;

  ctx.beginPath();
  ctx.roundRect(mx, my, mw, mh, 6);
  ctx.fill();
  ctx.stroke();

  // Etched glowing glyphs
  ctx.fillStyle = 'rgba(230, 184, 92, 0.65)';
  ctx.font = '16px Cinzel, serif';
  ctx.textAlign = 'center';
  const glyphs = ['☥', '𓂀', '◈', '☥'];
  glyphs.forEach((g, idx) => {
    ctx.fillText(g, mx + mw / 2, my + 42 + idx * 44);
  });
}

function draw() {
  const w = canvas.width;
  const h = canvas.height;
  drawBackground(w, h);

  if (state.screen === 'title') return;

  const bounds = getMonochordBounds();
  const lvl = LEVELS[state.levelIndex];

  // Draw Monoliths
  drawMonolith(bounds.leftX, bounds.y, true);
  drawMonolith(bounds.rightX, bounds.y, false);

  // Wind indicator (Level 2)
  if (lvl.windEnabled) {
    const dir = state.windForce >= 0 ? '→' : '←';
    const strength = Math.min(100, Math.round((Math.abs(state.windForce) / 0.028) * 100));
    ctx.fillStyle = 'rgba(230, 184, 92, 0.75)';
    ctx.font = '13px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`DESERT WIND ${dir} ${strength}%`, w / 2, bounds.y - 175);
  }

  // Draw Target Ratio Markers (subtle etched ticks)
  for (const t of lvl.targetPositions) {
    const tx = bounds.leftX + t * bounds.width;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(tx, bounds.y - 36);
    ctx.lineTo(tx, bounds.y + 36);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.7)';
    ctx.font = '11px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.round(t * 100)}%`, tx, bounds.y + 52);
  }

  // Draw Vibrating String Segments
  const sorted = [...state.bridges].sort((a, b) => a - b);
  const pts = [0, ...sorted, 1];
  const aligned = isAligned();

  for (let i = 0; i < pts.length - 1; i++) {
    const x1 = bounds.leftX + pts[i] * bounds.width;
    const x2 = bounds.leftX + pts[i + 1] * bounds.width;
    const segLen = x2 - x1;

    ctx.strokeStyle = state.flashRed > 0.1
      ? '#ef4444'
      : aligned
      ? '#34d399'
      : '#e6b85c';
    ctx.lineWidth = 3;
    ctx.shadowColor = ctx.strokeStyle;
    ctx.shadowBlur = aligned ? 14 : 8;

    ctx.beginPath();
    const steps = 32;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const sx = x1 + t * segLen;
      const wave = Math.sin(t * Math.PI) * Math.sin(state.vibrationPhase * (1 + i * 0.4)) * state.vibrationAmp;
      const sy = bounds.y + wave;
      if (s === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // Draw Bridges
  state.bridges.forEach((b, idx) => {
    const bx = bounds.leftX + b * bounds.width;
    const by = bounds.y;
    const isSelected = idx === state.selectedBridge;

    if (isSelected) {
      ctx.shadowColor = '#e6b85c';
      ctx.shadowBlur = 16;
    }
    ctx.fillStyle = isSelected ? '#e6b85c' : '#8c6239';
    ctx.strokeStyle = isSelected ? '#fff3d6' : '#d4a359';
    ctx.lineWidth = 2;

    ctx.beginPath();
    ctx.moveTo(bx, by - 22);
    ctx.lineTo(bx + 14, by);
    ctx.lineTo(bx, by + 22);
    ctx.lineTo(bx - 14, by);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  // Draw Sentries (Level 2)
  for (const s of state.sentries) {
    const sx = bounds.leftX + s.xRatio * bounds.width;
    const sy = bounds.y + s.yOffset;
    const coneHalfW = (s.coneWidth * bounds.width) / 2;

    // Hearing/Detection Cone
    const coneGrad = ctx.createLinearGradient(sx, sy, sx, bounds.y);
    coneGrad.addColorStop(0, 'rgba(239, 68, 68, 0.28)');
    coneGrad.addColorStop(1, 'rgba(239, 68, 68, 0.04)');
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx - coneHalfW, bounds.y);
    ctx.lineTo(sx + coneHalfW, bounds.y);
    ctx.closePath();
    ctx.fill();

    // Sentry Body
    ctx.shadowColor = '#ef4444';
    ctx.shadowBlur = 10 + Math.sin(performance.now() * 0.006) * 5;
    ctx.fillStyle = '#2b1b0f';
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ef4444';
    ctx.font = '16px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('👁', sx, sy + 1);
    ctx.shadowBlur = 0;
  }

  // Draw Particles
  for (const p of state.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Subtle vignette
  const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);
}

function loop(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  update(dt);
  draw();
  requestAnimationFrame(loop);
}

window.addEventListener('resize', resize);
resize();
requestAnimationFrame(loop);
