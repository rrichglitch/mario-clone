(() => {
'use strict';

// ===================================================================
// Super Mario — canvas clone of World 1-1
// Single-file IIFE. No external assets. All graphics are canvas draws.
// ===================================================================

// ---------- canvas / constants ----------
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = canvas.width;                       // 960
const H = canvas.height;                      // 540
const TILE = 36;                              // tile side in px
const GRAVITY = 2400;
const MAX_FALL = 1400;
const RUN_ACCEL = 700;
const RUN_DECEL = 1100;
const WALK_MAX = 220;
const RUN_MAX = 360;
const JUMP_VY_NORMAL = -820;
const JUMP_VY_RUN = -920;
const JUMP_HOLD_BOOST = 1.20;
const ENEMY_SPEED = 90;
const KOOPA_SPEED = 70;

// Level dimensions (in tiles)
const COLS = 218;                             // long world (~7800px) — World 1-1 style
const ROWS = 15;
const WORLD_W = COLS * TILE;

// Grid offset: bottom of last row sits at GROUND_Y
const GROUND_Y = H - 72;                      // visible grass top
const GRID_OFFSET_Y = GROUND_Y - (ROWS - 1) * TILE;  // top of row 0

// ---------- DOM refs ----------
const elScore = document.getElementById('score');
const elCoins = document.getElementById('coins');
const elTime  = document.getElementById('time');
const elLives = document.getElementById('lives');
const overlay = document.getElementById('overlay');
const titleEl = document.getElementById('title');
const subtitleEl = document.getElementById('subtitle');
const startBtn = document.getElementById('startBtn');

// ---------- game state ----------
let state = 'menu';                           // menu | playing | dying | dead | won | gameclear
let score = 0;
let coinCount = 0;
let lives = 3;
let timeLeft = 400;
let timeAccum = 0;
let deathTimer = 0;
let winTimer = 0;
let levelNumber = 1;

// ---------- input ----------
const keys = Object.create(null);
let pressed = Object.create(null);           // edge-trigger; MUST be let
const keyMap = {
  ArrowLeft: 'left', ArrowRight: 'right',
  ArrowUp: 'jump', Space: 'jump', KeyZ: 'run', KeyX: 'jump',
  KeyA: 'left', KeyD: 'right', KeyW: 'jump',
};

window.addEventListener('keydown', (e) => {
  const k = keyMap[e.code] || e.code.toLowerCase();
  if (!keys[k]) pressed[k] = true;
  keys[k] = true;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'Space'].includes(e.code)) e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  const k = keyMap[e.code] || e.code.toLowerCase();
  keys[k] = false;
});
// touch buttons → synthetic keys
const touchState = new Set();
document.querySelectorAll('.ctrl').forEach((b) => {
  const m = keyMap[b.dataset.key] || b.dataset.key.toLowerCase();
  const press = (e) => {
    e.preventDefault();
    if (touchState.has(m)) return;
    touchState.add(m);
    if (!keys[m]) pressed[m] = true;
    keys[m] = true;
  };
  const rel = (e) => { e.preventDefault(); touchState.delete(m); keys[m] = false; };
  b.addEventListener('touchstart', press, { passive: false });
  b.addEventListener('touchend', rel, { passive: false });
  b.addEventListener('touchcancel', rel, { passive: false });
  b.addEventListener('mousedown', press);
  b.addEventListener('mouseup', rel);
  b.addEventListener('mouseleave', rel);
});
window.addEventListener('touchcancel', () => {
  touchState.forEach((m) => { keys[m] = false; });
  touchState.clear();
});
canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

// ---------- entities ----------
const player = {
  x: 80, y: GROUND_Y - 56, w: 28, h: 48,
  vx: 0, vy: 0, onGround: false, facing: 1,
  big: false, dead: false, fire: false, invuln: 0, star: 0,
  anim: 0, walkPhase: 0, _landed: false, _hitWall: 0, _hitTile: null,
};
let camera = { x: 0, y: 0 };

const enemies = [];
const coins = [];
const particles = [];
const powerups = [];
const flagBand = [];                          // flag descent

// ---------- tile grid ----------
// legend: '.' empty | 'X' solid brick | '?' question block | 'B' used block
//        'P' pipe-top-left | 'p' pipe-top-right | 'L' pipe-body-left | 'R' pipe-body-right
//        'G' ground | 'g' ground-decor | 'H' hard brick (unbreakable)
//        'C' coin (static small) | 'o' brick-with-coin | 'M' brick-w-mushroom
//        'F' flagpole base | 'f' flagpole shaft | 'c' castle brick
const grid = [];
function buildLevel() {
  grid.length = 0;
  for (let r = 0; r < ROWS; r++) grid.push(new Array(COLS).fill('.'));

  // ground rows (only bottom row is physics ground, but visually two rows)
  for (let c = 0; c < COLS; c++) {
    // gaps at specific cols (World 1-1 style: two small gaps)
    const gaps = [[69, 70], [86, 88], [153, 155]];
    let isGap = false;
    for (const [a, b] of gaps) { if (c >= a && c <= b) { isGap = true; break; } }
    if (!isGap) {
      grid[ROWS - 1][c] = 'G';
      grid[ROWS - 2][c] = 'g';
    }
  }

  // ---- question blocks & bricks ----
  // first ? block ~(c=16, r=9) then coin row at r=5 around c=20-24
  setQ(16, 9); setQ(21, 5); setQ(23, 5); setQ(24, 5); setQ(22, 5);
  // floating brick platform around c=20 r=4
  grid[4][20] = 'X'; grid[4][21] = 'X'; grid[4][22] = 'X'; grid[4][23] = 'X'; grid[4][24] = 'X';
  // higher ? blocks
  setQ(22, 5, 'mushroom');                    // this one gives a mushroom
  setQ(78, 5);
  setQ(94, 5);

  // ---- pipes (2-tile-wide, various height) ----
  buildPipe(28, 4);   // 4 tiles tall above ground
  buildPipe(38, 5);
  buildPipe(46, 6);
  buildPipe(57, 7);

  // ---- stairs near end (World 1-1 has stepped pyramids before the flag) ----
  buildStairs(140, 8, 'up');
  buildStairs(148, 8, 'down');
  buildStairs(160, 8, 'up');
  buildStairs(168, 8, 'down');

  // ---- flagpole near end ----
  const flagCol = 180;
  grid[ROWS - 1][flagCol] = 'G';
  for (let r = 1; r <= 10; r++) grid[r][flagCol] = 'f';
  grid[0][flagCol] = 'F';                      // ball on top

  // castle after flag
  buildCastle(189);
}

function setQ(c, r, kind /* 'coin' | 'mushroom' */) {
  if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return;
  grid[r][c] = '?';
  // store kind in a side table
  if (!blockKinds) blockKinds = {};
  blockKinds[c + ',' + r] = kind || 'coin';
}
let blockKinds = {};

function buildPipe(c, h) {
  // h = tiles tall above ground
  const baseR = ROWS - 2;                      // just above ground
  grid[baseR][c] = 'P'; grid[baseR][c + 1] = 'p';
  for (let i = 1; i < h; i++) {
    grid[baseR - i][c] = 'L'; grid[baseR - i][c + 1] = 'R';
  }
  // make pipe top walkable as solid
}

function buildStairs(startC, maxH, dir) {
  // dir: 'up' = ascending heights left→right; 'down' = descending
  for (let i = 0; i < maxH; i++) {
    const h = (dir === 'up') ? (i + 1) : (maxH - i);
    for (let j = 0; j < h && j < ROWS - 1; j++) {
      grid[ROWS - 2 - j][startC + i] = 'H';
    }
  }
}

function buildCastle(c) {
  // simple 6-wide × 5-tall castle
  const baseR = ROWS - 3;
  for (let r = baseR - 4; r <= baseR; r++) {
    for (let cc = 0; cc < 6; cc++) {
      if (r >= 0 && r < ROWS) grid[r][c + cc] = 'c';
    }
  }
  // door gap
  grid[baseR][c + 2] = '.'; grid[baseR][c + 3] = '.';
  grid[baseR - 1][c + 2] = '.'; grid[baseR - 1][c + 3] = '.';
  // battlements
  grid[baseR - 5][c] = '.'; grid[baseR - 5][c + 1] = 'c';
  grid[baseR - 5][c + 2] = '.'; grid[baseR - 5][c + 3] = 'c';
  grid[baseR - 5][c + 4] = '.'; grid[baseR - 5][c + 5] = 'c';
}

function tileAt(c, r) {
  if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return null;
  return grid[r][c];
}

function solidAt(c, r) {
  const t = tileAt(c, r);
  if (!t || t === '.') return false;
  // G g ground | X H ? B solid | P p L R pipe solid | F f flag NON-solid except F base
  if (t === 'f' || t === 'F') return false;
  return true;
}

function tilePxRect(c, r) {
  return { x: c * TILE, y: (r) * TILE + GRID_OFFSET_Y, w: TILE, h: TILE };
}

// ---------- collision ----------
function aabb(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function collideEntityWithWorld(e) {
  e._landed = false; e._hitHead = false; e._hitWall = 0; e._hitTile = null; e._hitDir = 0;
  // Position integration is done by the caller (update()) before this fn.
  // Here we only resolve overlaps: scan overlapping tiles and push out on min-axis.
  for (let pass = 0; pass < 2; pass++) {
    const c0 = Math.floor((e.x) / TILE);
    const c1 = Math.floor((e.x + e.w - 0.01) / TILE);
    const r0 = Math.floor((e.y - GRID_OFFSET_Y) / TILE);
    const r1 = Math.floor((e.y + e.h - 0.01 - GRID_OFFSET_Y) / TILE);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (!solidAt(c, r)) continue;
        const tr = tilePxRect(c, r);
        if (!aabb(e, tr)) continue;
        const ox = (e.x + e.w) - tr.x;
        const ox2 = (tr.x + tr.w) - e.x;
        const oy = (e.y + e.h) - tr.y;
        const oy2 = (tr.y + tr.h) - e.y;
        const m = Math.min(ox, ox2, oy, oy2);
        if (m === oy)  { e.y = tr.y - e.h; e.vy = 0; e._landed = true; }
        else if (m === oy2) { e.y = tr.y + tr.h; e.vy = 0; e._hitHead = true; e._hitTile = { c, r }; }
        else if (m === ox)  { e.x = tr.x - e.w; if (pass === 0) { e._hitWall = -1; e._hitDir = -1; } }
        else                { e.x = tr.x + tr.w; if (pass === 0) { e._hitWall = 1; e._hitDir = 1; } }
      }
    }
  }
}

// ---------- entity spawn ----------
function seedEntities() {
  enemies.length = 0; coins.length = 0; particles.length = 0; powerups.length = 0;
  blockKinds = {};
  // Goombas / Koopas placed in world coords (col → x)
  spawnGoomba(22 * TILE + 10, GROUND_Y - 44);
  spawnGoomba(40 * TILE, GROUND_Y - 44);
  spawnGoomba(50 * TILE + 10, GROUND_Y - 44);
  spawnKappa(51 * TILE + 10, GROUND_Y - 52);
  spawnGoomba(80 * TILE, GROUND_Y - 44);
  spawnGoomba(82 * TILE, GROUND_Y - 44);
  spawnKappa(96 * TILE, GROUND_Y - 52);
  spawnGoomba(120 * TILE, GROUND_Y - 44);
  spawnGoomba(122 * TILE, GROUND_Y - 44);
  spawnGoomba(170 * TILE, GROUND_Y - 44);
  // static coins
  for (const [cc, rr] of [[22, 3], [23, 3], [24, 3], [79, 4], [95, 4], [121, 4]]) {
    coins.push({ x: cc * TILE + 10, y: rr * TILE + GRID_OFFSET_Y + 6, w: 16, h: 22, dead: false, t: 0 });
  }
}

function spawnGoomba(x, y) {
  enemies.push({
    x, y, w: 32, h: 36, vx: -ENEMY_SPEED, vy: 0,
    type: 'goomba', dead: false, deadTimer: 0,
    onGround: false, facing: -1, walkPhase: 0,
    _landed: false, _hitWall: 0, _hitTile: null,
  });
}
function spawnKappa(x, y) {
  enemies.push({
    x, y, w: 34, h: 50, vx: -KOOPA_SPEED, vy: 0,
    type: 'koopa', dead: false, deadTimer: 0, shellMode: false, shellMoving: false,
    onGround: false, facing: -1, walkPhase: 0,
    _landed: false, _hitTile: null,
  });
}

function spawnMushroom(cx, cy) {
  powerups.push({
    x: cx * TILE + 4, y: cy * TILE + GRID_OFFSET_Y, w: 32, h: 32,
    type: 'mushroom', vx: 90, vy: 0,
    emerged: false, _homeCol: cx, dead: false, deadTimer: 0,
    _landed: false, _hitWall: 0, _hitTile: null,
  });
}
function spawnFlower(cx, cy) {
  powerups.push({
    x: cx * TILE + 4, y: cy * TILE + GRID_OFFSET_Y, w: 32, h: 32,
    type: 'flower', vx: 0, vy: -40,
    emerged: false, _homeCol: cx, dead: false, deadTimer: 0,
    _landed: false, _hitWall: 0, _hitTile: null,
  });
}

function spawnCoinFromBlock(cx, cy) {
  coins.push({
    x: cx * TILE + 10, y: cy * TILE + GRID_OFFSET_Y - 20,
    w: 16, h: 22, dead: false, t: 0, vy: -460, grav: 1900, fromBlock: true,
  });
}

function spawnBrickShards(cx, cy) {
  for (let i = 0; i < 4; i++) {
    particles.push({
      x: cx * TILE + 8, y: cy * TILE + GRID_OFFSET_Y + 8,
      vx: (i % 2 === 0 ? -1 : 1) * (120 + Math.random() * 80),
      vy: -360 - Math.random() * 120,
      w: 10, h: 10, life: 0.8, t: 0, color: '#c8862e',
    });
  }
}
function spawnSparkle(x, y) {
  for (let i = 0; i < 6; i++) {
    particles.push({
      x, y, vx: (Math.random() - 0.5) * 200, vy: (Math.random() - 0.5) * 200 - 60,
      w: 4, h: 4, life: 0.4, t: 0, color: '#fff',
    });
  }
}

// ---------- power-up / block bump ----------
function bumpQuestion(c, r) {
  const t = tileAt(c, r);
  if (!t) return;
  if (t === '?') {
    const kind = blockKinds[c + ',' + r] || 'coin';
    grid[r][c] = 'B';
    if (kind === 'mushroom') {
      if (player.big) spawnFlower(c, r);
      else spawnMushroom(c, r);
      score += 100;
    } else {
      spawnCoinFromBlock(c, r);
      coinCount++;
      score += 200;
    }
  } else if (t === 'X') {
    if (player.big) { grid[r][c] = '.'; spawnBrickShards(c, r); score += 50; }
    // else: just bump visually (we add a small particle)
    spawnSparkle(c * TILE + TILE/2, r * TILE + GRID_OFFSET_Y);
  } else if (t === 'H') {
    // hard brick — just bounce, no break
    spawnSparkle(c * TILE + TILE/2, r * TILE + GRID_OFFSET_Y);
  }
}

// ---------- damage / death ----------
function hurtPlayer() {
  if (player.invuln > 0 || player.star > 0) return;
  if (player.big) {
    player.big = false; player.fire = false;
    player.h = 48; player.y += 16;   // shrink down
    player.invuln = 2.0;
  } else {
    killPlayer();
  }
}
function killPlayer() {
  if (player.dead) return;
  player.dead = true;
  player.vy = -700;
  state = 'dying';
  deathTimer = 2.2;
  lives--;
}

// ---------- main update ----------
function update(dt) {
  if (state === 'dying') {
    deathTimer -= dt;
    player.vy += GRAVITY * dt;
    player.y += player.vy * dt;
    if (deathTimer <= 0) {
      if (lives <= 0) {
        state = 'dead';
        showOverlay('GAME OVER', `Score ${pad6(score)}`, 'TRY AGAIN');
      } else {
        respawn();
      }
    }
    return;
  }

  if (state === 'won') {
    winTimer -= dt;
    // flag descent + walk to castle
    if (player.flagPhase === 'descend') {
      player.y += 120 * dt;
      if (player.y >= GROUND_Y - player.h) {
        player.y = GROUND_Y - player.h;
        player.flagPhase = 'walk';
        player.vx = 140;
      }
    } else if (player.flagPhase === 'walk') {
      player.vx = 140;
      player.x += player.vx * dt;
      player.walkPhase += dt * 8;
      // camera follows
      camera.x = clamp(player.x - W * 0.4, 0, WORLD_W - W);
      if (player.x > 192 * TILE) {
        state = 'gameclear';
        showOverlay('THANK YOU MARIO', `Score ${pad6(score)}`, 'PLAY AGAIN');
      }
    }
    return;
  }

  // ===== state === 'playing' =====
  // --- timer ---
  timeAccum += dt;
  if (timeAccum >= 0.4) { timeAccum -= 0.4; timeLeft = Math.max(0, timeLeft - 1); if (timeLeft <= 0) killPlayer(); }

  // --- player input ---
  const accel = keys.run ? RUN_ACCEL : 500;
  const maxV = keys.run ? RUN_MAX : WALK_MAX;
  if (keys.left && !keys.right) { player.vx -= accel * dt; player.facing = -1; }
  else if (keys.right && !keys.left) { player.vx += accel * dt; player.facing = 1; }
  else {
    // decel
    if (player.vx > 0) { player.vx -= RUN_DECEL * dt; if (player.vx < 0) player.vx = 0; }
    else if (player.vx < 0) { player.vx += RUN_DECEL * dt; if (player.vx > 0) player.vx = 0; }
  }
  player.vx = clamp(player.vx, -maxV, maxV);

  // --- jump (edge-trigger) ---
  if (pressed.jump && player.onGround && !player.dead) {
    player.vy = Math.abs(player.vx) > 250 ? JUMP_VY_RUN : JUMP_VY_NORMAL;
    player.onGround = false;
  }
  // variable height
  if (keys.jump && player.vy < 0) player.vy -= GRAVITY * (JUMP_HOLD_BOOST - 1) * dt;
  if (!keys.jump && player.vy < -280) player.vy = -280;
  pressed = Object.create(null);   // clear edge flags AFTER reading

  // --- gravity ---
  player.vy += GRAVITY * dt;
  if (player.vy > MAX_FALL) player.vy = MAX_FALL;
  if (player.invuln > 0) player.invuln -= dt;
  if (player.star > 0) player.star -= dt;

  // --- sweep X ---
  player.x += player.vx * dt;
  player._landed = false; player._hitWall = 0; player._hitTile = null; player._hitHead = false;
  collideEntityWithWorld(player);
  if (player._hitWall !== 0) player.vx = 0;
  // clamp left edge
  if (player.x < 0) { player.x = 0; player.vx = 0; }

  // --- sweep Y ---
  player.y += player.vy * dt;
  collideEntityWithWorld(player);
  if (player._landed) { player.vy = 0; player.onGround = true; }
  else player.onGround = false;
  if (player._hitHead && player.vy < 0) {
    const { c, r } = player._hitTile;
    bumpQuestion(c, r);
    player.vy = 80;
  }

  // --- animations ---
  if (Math.abs(player.vx) > 10 && player.onGround) player.walkPhase += dt * (Math.abs(player.vx) > 250 ? 16 : 10);
  else player.walkPhase = 0;

  // --- fell off the world ---
  if (player.y > H + 200) killPlayer();

  // --- reached flagpole ---
  checkFlagpole();

  // --- update enemies ---
  updateEnemies(dt);
  // --- update powerups ---
  updatePowerups(dt);
  // --- update coins ---
  updateCoins(dt);
  // --- update particles ---
  updateParticles(dt);

  // --- camera follows player ---
  camera.x = clamp(player.x - W * 0.4, 0, WORLD_W - W);
  camera.y = 0;

  // --- player ↔ enemy collision ---
  playerEnemyCollision();

  // --- player ↔ coin pickup ---
  for (const co of coins) {
    if (co.dead) continue;
    if (aabb(player, co)) {
      co.dead = true;
      coinCount++;
      score += 200;
    }
  }
  // --- player ↔ powerup pickup ---
  for (const p of powerups) {
    if (p.dead) continue;
    if (aabb(player, p)) {
      p.dead = true; p.deadTimer = 0;
      if (p.type === 'mushroom') {
        if (!player.big) {
          player.big = true;
          const oldH = player.h;
          player.h = 72;
          player.y -= (player.h - oldH);   // grow upward, feet stay
        }
        score += 1000;
      } else if (p.type === 'flower') {
        player.big = true; player.fire = true;
        const oldH = player.h;
        player.h = 72;
        player.y -= (player.h - oldH);
        score += 1000;
      }
    }
  }

  // --- HUD update ---
  elScore.textContent = pad6(score);
  elCoins.textContent = '\u00d7' + pad2(coinCount);
  elTime.textContent = '' + timeLeft;
  elLives.textContent = '\u00d7' + pad2(lives);

  // --- despawn bad entities (NaN guard) ---
  for (const en of enemies) {
    if (!Number.isFinite(en.x) || !Number.isFinite(en.y) || !Number.isFinite(en.vx) || !Number.isFinite(en.vy)) {
      en.dead = true; en.deadTimer = 99;
    }
  }
}

function checkFlagpole() {
  const flagCol = 180;
  const flagPx = flagCol * TILE + TILE / 2;
  if (player.x + player.w > flagPx && player.x < flagPx + 10 && state === 'playing') {
    state = 'won';
    winTimer = 0;
    player.flagPhase = 'descend';
    player.x = flagPx - player.w;
    player.vx = 0; player.vy = 0;
    score += 5000;
  }
}

function playerEnemyCollision() {
  for (const en of enemies) {
    if (en.dead) continue;
    if (!aabb(player, en)) continue;
    if (player.star > 0) { en.dead = true; en.deadTimer = 0; score += 200; spawnSparkle(en.x, en.y); continue; }
    // stomp: player falling and above enemy
    if (player.vy > 100 && player.y + player.h - 12 < en.y + 8) {
      en.dead = true; en.deadTimer = (en.type === 'koopa' && !en.shellMode) ? 0 : 0.5;
      if (en.type === 'koopa' && !en.shellMode) {
        // koopa → shell (not dead, becomes shell)
        en.dead = false; en.shellMode = true; en.shellMoving = false;
        en.vx = 0; en.deadTimer = 0;
      }
      player.vy = -480;       // bounce
      score += 100;
      if (en.type === 'goomba') spawnSparkle(en.x + en.w/2, en.y);
    } else if (en.type === 'koopa' && en.shellMode && !en.shellMoving) {
      // kick shell
      en.shellMoving = true;
      en.vx = (player.x < en.x ? 1 : -1) * 380;
      en.facing = en.vx > 0 ? 1 : -1;
    } else {
      if (en.shellMode && en.shellMoving && en.type === 'koopa') {
        hurtPlayer();
      } else if (!en.shellMode || en.shellMoving || en.type === 'goomba') {
        hurtPlayer();
      }
    }
  }
}

function updateEnemies(dt) {
  for (const en of enemies) {
    if (en.dead) {
      en.deadTimer += dt;
      continue;
    }
    // gravity
    en.vy += GRAVITY * dt;
    if (en.vy > MAX_FALL) en.vy = MAX_FALL;

    // sweep X
    en.x += en.vx * dt;
    en._landed = false; en._hitWall = 0; en._hitTile = null; en._hitHead = false;
    collideEntityWithWorld(en);
    if (en._hitWall !== 0) { en.vx = -en.vx || ENEMY_SPEED; en.facing = en.vx > 0 ? 1 : -1; }

    // sweep Y
    en.y += en.vy * dt;
    collideEntityWithWorld(en);
    if (en._landed) en.vy = 0;

    // goomba reverse at ledge? keep simple: just reverse on wall
    en.walkPhase += dt * 6;
    // despawn if fell
    if (en.y > H + 300) en.dead = true;

    // shell collision with other enemies
    if (en.type === 'koopa' && en.shellMode && en.shellMoving) {
      for (const other of enemies) {
        if (other === en || other.dead) continue;
        if (aabb(en, other)) {
          other.dead = true; other.deadTimer = 0.4;
          score += 200; spawnSparkle(other.x, other.y);
        }
      }
    }
  }
  // cull dead > 1s and off-screen-behind
  enemies.splice(0, enemies.length, ...enemies.filter((e) =>
    !(e.dead && e.deadTimer > 1.0) && e.x > camera.x - 300 && e.x < camera.x + W + 400));
}

function updatePowerups(dt) {
  for (const p of powerups) {
    if (p.dead) { p.deadTimer += dt; continue; }
    if (!p.emerged) {
      p.y -= 40 * dt;   // rise out of block
      if (p.y < (Math.floor((p.y - GRID_OFFSET_Y) / TILE)) * TILE + GRID_OFFSET_Y - p.h + 4) {
        p.emerged = true;
      }
      // alt: emerge fully in 0.4s
      p._emergeT = (p._emergeT || 0) + dt;
      if (p._emergeT > 0.5) p.emerged = true;
    } else {
      if (p.type === 'mushroom') {
        p.vy += GRAVITY * dt; if (p.vy > MAX_FALL) p.vy = MAX_FALL;
        p.x += p.vx * dt; p._landed = false; p._hitWall = 0; p._hitTile = null; p._hitHead = false;
        collideEntityWithWorld(p);
        if (p._hitWall !== 0) { p.vx = -p.vx; p.x += p._hitWall * 2; }
        p.y += p.vy * dt;
        collideEntityWithWorld(p);
        if (p._landed) p.vy = 0;
      } else if (p.type === 'flower') {
        // stays in place, slight bob
        p.y = p.y + Math.sin(Date.now() / 200) * 0.5;
      }
    }
  }
  powerups.splice(0, powerups.length, ...powerups.filter((p) =>
    !(p.dead && p.deadTimer > 0.5) && p.x > camera.x - 200 && p.x < camera.x + W + 200));
}

function updateCoins(dt) {
  for (const co of coins) {
    if (co.dead) continue;
    co.t += dt;
    if (co.fromBlock) {
      co.vy += (co.grav || 1900) * dt;
      co.y += co.vy * dt;
      if (co.y > GROUND_Y - 120) { co.dead = true; }
    }
  }
}

function updateParticles(dt) {
  for (const pa of particles) {
    pa.t += dt;
    pa.vy += 900 * dt;
    pa.x += pa.vx * dt;
    pa.y += pa.vy * dt;
  }
  particles.splice(0, particles.length, ...particles.filter((p) => p.t < p.life));
}

// ---------- respawn / start / overlay ----------
function respawn() {
  player.x = 80; player.y = GROUND_Y - 56; player.vx = 0; player.vy = 0;
  player.big = false; player.fire = false; player.h = 48; player.dead = false;
  player.invuln = 2.0; player.facing = 1;
  camera.x = 0;
  seedEntities();
  buildLevel();
  state = 'playing';
  hideOverlay();
}

function startGame() {
  score = 0; coinCount = 0; lives = 3; timeLeft = 400; timeAccum = 0;
  buildLevel();
  seedEntities();
  player.x = 80; player.y = GROUND_Y - 56; player.vx = 0; player.vy = 0;
  player.big = false; player.fire = false; player.h = 48; player.dead = false;
  player.invuln = 0; player.facing = 1; player.star = 0;
  camera.x = 0;
  state = 'playing';
  hideOverlay();
}

function showOverlay(t, sub, btn) {
  titleEl.textContent = t;
  subtitleEl.textContent = sub;
  startBtn.textContent = btn;
  overlay.classList.add('show');
}
function hideOverlay() { overlay.classList.remove('show'); }

startBtn.addEventListener('click', () => { startGame(); });
// also allow Enter/Space from overlay
window.addEventListener('keydown', (e) => {
  if (overlay.classList.contains('show') && (e.code === 'Enter' || e.code === 'Space')) {
    e.preventDefault();
    startGame();
  }
});

// ---------- helpers ----------
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function pad6(n) { return String(Math.max(0, Math.floor(n))).padStart(6, '0'); }
function pad2(n) { return String(Math.max(0, Math.floor(n))).padStart(2, '0'); }
function roundRect(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------- RENDER ----------
function render(dt) {
  // sky gradient
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#5c94fc');
  g.addColorStop(1, '#9bc4ff');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // parallax clouds + hills
  drawParallax();

  // tiles
  drawTiles();

  // flag
  drawFlag();

  // coins
  for (const co of coins) { if (!co.dead) drawCoin(co); }

  // powerups
  for (const p of powerups) { if (!p.dead) drawPowerup(p); }

  // enemies
  for (const en of enemies) { drawEnemy(en); }

  // particles
  for (const pa of particles) drawParticle(pa);

  // player
  drawPlayer();

  // vignette-ish darken on edges (optional)
}

function drawParallax() {
  // clouds — move slower than camera
  const cloudOffset = -camera.x * 0.3;
  ctx.fillStyle = '#fff';
  for (let i = 0; i < 6; i++) {
    const bx = (i * 480 + cloudOffset) % (W + 400) - 200;
    drawCloud(bx, 60 + (i % 3) * 30);
  }
  // hills far back
  const hillOffset = -camera.x * 0.5;
  ctx.fillStyle = '#3a8a3a';
  for (let i = 0; i < 8; i++) {
    const bx = (i * 520 + hillOffset) % (W + 600) - 300;
    ctx.beginPath();
    ctx.ellipse(bx + 200, GROUND_Y, 200, 100, 0, Math.PI, 0);
    ctx.fill();
  }
}

function drawCloud(x, y) {
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.ellipse(x, y, 36, 22, 0, 0, Math.PI * 2);
  ctx.ellipse(x + 30, y + 6, 28, 18, 0, 0, Math.PI * 2);
  ctx.ellipse(x - 30, y + 6, 24, 16, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawTiles() {
  // determine visible columns
  const c0 = Math.max(0, Math.floor(camera.x / TILE) - 1);
  const c1 = Math.min(COLS - 1, Math.floor((camera.x + W) / TILE) + 1);
  for (let c = c0; c <= c1; c++) {
    for (let r = 0; r < ROWS; r++) {
      const t = grid[r][c];
      if (!t || t === '.') continue;
      drawTile(c, r, t);
    }
  }
}

function drawTile(c, r, t) {
  const px = c * TILE - camera.x;
  const py = r * TILE + GRID_OFFSET_Y;
  if (px < -TILE - 4 || px > W + 4) return;
  switch (t) {
    case 'G': drawGround(px, py, c, r); break;
    case 'g': drawGroundTop(px, py, c, r); break;
    case 'X': drawBrick(px, py); break;
    case 'H': drawHardBrick(px, py); break;
    case '?': drawQuestion(px, py); break;
    case 'B': drawUsedBlock(px, py); break;
    case 'P': case 'p': drawPipeTop(px, py, t === 'P'); break;
    case 'L': case 'R': drawPipeBody(px, py, t === 'L'); break;
    case 'F': drawFlagBall(px, py); break;
    case 'f': drawFlagShaft(px, py); break;
    case 'c': drawCastleBrick(px, py); break;
  }
}

function drawGround(x, y, c, r) {
  ctx.fillStyle = '#c8862e';
  roundRect(x, y, TILE, TILE, 3); ctx.fill();
  ctx.fillStyle = '#a06820';
  ctx.fillRect(x, y + TILE - 4, TILE, 4);
  // texture
  ctx.fillStyle = 'rgba(0,0,0,0.15)';
  ctx.fillRect(x + 4, y + 8, 4, 4);
  ctx.fillRect(x + 20, y + 16, 4, 4);
}
function drawGroundTop(x, y, c, r) {
  ctx.fillStyle = '#2db84b';
  roundRect(x, y, TILE, TILE, 3); ctx.fill();
  ctx.fillStyle = '#1da33a';
  ctx.fillRect(x, y + TILE - 6, TILE, 6);
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(x + 4, y + 4, TILE - 8, 3);
}

function drawBrick(x, y) {
  ctx.fillStyle = '#d99030';
  roundRect(x, y, TILE, TILE, 2); ctx.fill();
  ctx.strokeStyle = '#8a5a18'; ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, TILE - 2, TILE - 2);
  // brick lines
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y + TILE / 2); ctx.lineTo(x + TILE, y + TILE / 2);
  ctx.moveTo(x + TILE / 2, y); ctx.lineTo(x + TILE / 2, y + TILE / 2);
  ctx.moveTo(x + TILE / 4, y + TILE / 2); ctx.lineTo(x + TILE / 4, y + TILE);
  ctx.moveTo(x + 3 * TILE / 4, y + TILE / 2); ctx.lineTo(x + 3 * TILE / 4, y + TILE);
  ctx.stroke();
}

function drawHardBrick(x, y) {
  ctx.fillStyle = '#9a8a6a';
  roundRect(x, y, TILE, TILE, 3); ctx.fill();
  ctx.strokeStyle = '#5a4a30'; ctx.lineWidth = 2;
  ctx.strokeRect(x + 2, y + 2, TILE - 4, TILE - 4);
  // X pattern
  ctx.strokeStyle = 'rgba(0,0,0,0.2)';
  ctx.beginPath();
  ctx.moveTo(x + 4, y + 4); ctx.lineTo(x + TILE - 4, y + TILE - 4);
  ctx.moveTo(x + TILE - 4, y + 4); ctx.lineTo(x + 4, y + TILE - 4);
  ctx.stroke();
}

function drawQuestion(x, y) {
  // pulsing
  const phase = (sin01(Date.now() / 400)) * 0.2 + 0.8;
  ctx.fillStyle = `rgba(251,188,40,${phase})`;
  roundRect(x, y, TILE, TILE, 4); ctx.fill();
  ctx.strokeStyle = '#8a5a18'; ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, TILE - 2, TILE - 2);
  // rivets
  ctx.fillStyle = '#fff';
  for (const [dx, dy] of [[6,6],[TILE-8,6],[6,TILE-8],[TILE-8,TILE-8]]) {
    ctx.beginPath(); ctx.arc(x + dx + 1, y + dy + 1, 2, 0, Math.PI * 2); ctx.fill();
  }
  // ?
  ctx.fillStyle = '#fff'; ctx.font = 'bold 22px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('?', x + TILE / 2, y + TILE / 2 + 1);
}

function drawUsedBlock(x, y) {
  ctx.fillStyle = '#9a6a20';
  roundRect(x, y, TILE, TILE, 4); ctx.fill();
  ctx.strokeStyle = '#5a3a10'; ctx.lineWidth = 2;
  ctx.strokeRect(x + 2, y + 2, TILE - 4, TILE - 4);
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.fillRect(x + 6, y + 6, TILE - 12, 4);
}

function drawPipeTop(x, y, isLeft) {
  // one tile of the pipe top
  const wHalf = TILE;
  ctx.fillStyle = '#2db84b';
  if (isLeft) {
    roundRect(x, y, wHalf + 2, TILE, 4); ctx.fill();
    ctx.fillStyle = '#1da33a';
    ctx.fillRect(x + wHalf - 4, y, 6, TILE);
    ctx.fillStyle = '#7af08a';
    ctx.fillRect(x + 4, y + 4, 4, TILE - 12);
  } else {
    roundRect(x - 2, y, wHalf + 2, TILE, 4); ctx.fill();
    ctx.fillStyle = '#1da33a';
    ctx.fillRect(x, y, 6, TILE);
    ctx.fillStyle = '#7af08a';
    ctx.fillRect(x + wHalf - 10, y + 4, 4, TILE - 12);
  }
  ctx.strokeStyle = '#0a6a20'; ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, TILE - 2, TILE - 2);
}
function drawPipeBody(x, y, isLeft) {
  ctx.fillStyle = '#2db84b';
  ctx.fillRect(x, y, TILE, TILE);
  ctx.strokeStyle = '#1da33a'; ctx.lineWidth = 2;
  ctx.strokeRect(x, y, TILE, TILE);
  if (isLeft) { ctx.fillStyle = '#7af08a'; ctx.fillRect(x + 4, y, 4, TILE); }
  else        { ctx.fillStyle = '#1da33a'; ctx.fillRect(x + TILE - 8, y, 4, TILE); }
}

function drawFlagBall(x, y) {
  ctx.fillStyle = '#2db84b';
  ctx.beginPath(); ctx.arc(x + TILE / 2, y + TILE / 2, 10, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#1da33a'; ctx.lineWidth = 2; ctx.stroke();
}
function drawFlagShaft(x, y) {
  ctx.fillStyle = '#cccccc';
  ctx.fillRect(x + TILE / 2 - 3, y, 6, TILE);
}

function drawFlag() {
  const flagCol = 180;
  const wx = flagCol * TILE + TILE / 2 - camera.x;
  if (wx < -50 || wx > W + 50) return;
  // pole
  ctx.fillStyle = '#cccccc';
  ctx.fillRect(wx - 3, 1 * TILE + GRID_OFFSET_Y, 6, 10 * TILE);
  // ball
  ctx.fillStyle = '#2db84b';
  ctx.beginPath(); ctx.arc(wx, 1 * TILE + GRID_OFFSET_Y - 6, 10, 0, Math.PI * 2); ctx.fill();
  // flag cloth — slides down when won
  let flagY = 2 * TILE + GRID_OFFSET_Y;
  if (state === 'won' || state === 'gameclear') {
    flagY = clamp(player.y, 2 * TILE + GRID_OFFSET_Y, GROUND_Y - 40);
  }
  ctx.fillStyle = '#e52521';
  ctx.beginPath();
  ctx.moveTo(wx, flagY);
  ctx.lineTo(wx - 36, flagY + 10);
  ctx.lineTo(wx, flagY + 24);
  ctx.closePath(); ctx.fill();
}

function drawCastleBrick(x, y) {
  ctx.fillStyle = '#c8862e';
  roundRect(x, y, TILE, TILE, 2); ctx.fill();
  ctx.strokeStyle = '#8a5a18'; ctx.lineWidth = 1;
  ctx.strokeRect(x + 1, y + 1, TILE - 2, TILE - 2);
}

function drawPlayer() {
  if (player.invuln > 0 && Math.floor(player.invuln * 12) % 2 === 0 && state !== 'dying') return;
  const x = player.x - camera.x;
  const y = player.y;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const h = player.h;
  const w = player.w;
  const facing = player.facing;

  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.scale(facing, 1);
  ctx.translate(-w / 2, -h / 2);

  if (player.fire) drawFireMario(0, 0, w, h);
  else if (player.big) drawBigMario(0, 0, w, h);
  else drawSmallMario(0, 0, w, h);

  ctx.restore();
}

function drawSmallMario(x, y, w, h) {
  // hat
  ctx.fillStyle = '#e52521';
  roundRect(x + 2, y, w - 4, 8, 3); ctx.fill();
  ctx.fillRect(x - 2, y + 6, w + 4, 5);
  // face
  ctx.fillStyle = '#fcb985';
  roundRect(x + 4, y + 8, w - 8, 12, 2); ctx.fill();
  // mustache + eye
  ctx.fillStyle = '#3a1a0a';
  ctx.fillRect(x + 6, y + 12, 3, 3);
  ctx.fillRect(x + 8, y + 16, 10, 4);
  // body
  ctx.fillStyle = '#1565c0';
  roundRect(x + 2, y + 20, w - 4, h - 24, 3); ctx.fill();
  // arms swinging
  const swing = Math.sin(player.walkPhase) * 4;
  ctx.fillStyle = '#fcb985';
  ctx.fillRect(x - 1, y + 22 + swing, 5, 8);
  ctx.fillRect(x + w - 4, y + 22 - swing, 5, 8);
  // legs
  const legSwing = Math.sin(player.walkPhase) * 6;
  ctx.fillStyle = '#0d47a1';
  ctx.fillRect(x + 4, y + h - 8 + legSwing, 8, 8);
  ctx.fillRect(x + w - 12, y + h - 8 - legSwing, 8, 8);
  // shoes
  ctx.fillStyle = '#3a1a0a';
  ctx.fillRect(x + 4, y + h - 4 + legSwing, 10, 4);
  ctx.fillRect(x + w - 14, y + h - 4 - legSwing, 10, 4);
}

function drawBigMario(x, y, w, h) {
  // hat
  ctx.fillStyle = '#e52521';
  roundRect(x + 2, y, w - 4, 12, 3); ctx.fill();
  ctx.fillRect(x - 2, y + 8, w + 4, 6);
  // face
  ctx.fillStyle = '#fcb985';
  roundRect(x + 4, y + 12, w - 8, 16, 2); ctx.fill();
  ctx.fillStyle = '#3a1a0a';
  ctx.fillRect(x + 6, y + 16, 4, 4);
  ctx.fillRect(x + 10, y + 22, 12, 5);
  // body (overalls)
  ctx.fillStyle = '#1565c0';
  roundRect(x + 2, y + 28, w - 4, h - 40, 3); ctx.fill();
  ctx.fillStyle = '#0d47a1';
  ctx.fillRect(x + 6, y + 34, w - 12, h - 44);
  // arms
  const swing = Math.sin(player.walkPhase) * 5;
  ctx.fillStyle = '#fcb985';
  ctx.fillRect(x - 1, y + 30 + swing, 6, 12);
  ctx.fillRect(x + w - 5, y + 30 - swing, 6, 12);
  // legs
  const legSwing = Math.sin(player.walkPhase) * 7;
  ctx.fillStyle = '#0d47a1';
  ctx.fillRect(x + 4, y + h - 14 + legSwing, 9, 14);
  ctx.fillRect(x + w - 13, y + h - 14 - legSwing, 9, 14);
  ctx.fillStyle = '#3a1a0a';
  ctx.fillRect(x + 4, y + h - 6 + legSwing, 11, 6);
  ctx.fillRect(x + w - 15, y + h - 6 - legSwing, 11, 6);
}

function drawFireMario(x, y, w, h) {
  // like big mario but white overalls
  ctx.fillStyle = '#e52521';
  roundRect(x + 2, y, w - 4, 12, 3); ctx.fill();
  ctx.fillRect(x - 2, y + 8, w + 4, 6);
  ctx.fillStyle = '#fcb985';
  roundRect(x + 4, y + 12, w - 8, 16, 2); ctx.fill();
  ctx.fillStyle = '#3a1a0a';
  ctx.fillRect(x + 6, y + 16, 4, 4);
  ctx.fillRect(x + 10, y + 22, 12, 5);
  ctx.fillStyle = '#fff';
  roundRect(x + 2, y + 28, w - 4, h - 40, 3); ctx.fill();
  ctx.fillStyle = '#e52521';
  ctx.fillRect(x + 6, y + 34, w - 12, h - 44);
  const swing = Math.sin(player.walkPhase) * 5;
  ctx.fillStyle = '#fcb985';
  ctx.fillRect(x - 1, y + 30 + swing, 6, 12);
  ctx.fillRect(x + w - 5, y + 30 - swing, 6, 12);
  const legSwing = Math.sin(player.walkPhase) * 7;
  ctx.fillStyle = '#e52521';
  ctx.fillRect(x + 4, y + h - 14 + legSwing, 9, 14);
  ctx.fillRect(x + w - 13, y + h - 14 - legSwing, 9, 14);
  ctx.fillStyle = '#3a1a0a';
  ctx.fillRect(x + 4, y + h - 6 + legSwing, 11, 6);
  ctx.fillRect(x + w - 15, y + h - 6 - legSwing, 11, 6);
}

function drawEnemy(en) {
  const x = en.x - camera.x;
  const y = en.y;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  if (x < -80 || x > W + 80) return;
  if (en.type === 'goomba') drawGoomba(x, y, en);
  else if (en.type === 'koopa') drawKoopa(x, y, en);
}

function drawGoomba(x, y, en) {
  if (en.dead) {
    // squashed
    ctx.fillStyle = '#8a4a18';
    roundRect(x - 2, y + en.h - 8, en.w + 4, 10, 4); ctx.fill();
    return;
  }
  // body mushroom-like
  ctx.fillStyle = '#8a4a18';
  ctx.beginPath();
  ctx.ellipse(x + en.w / 2, y + en.h / 2 - 4, en.w / 2, en.h / 2 - 2, 0, 0, Math.PI * 2);
  ctx.fill();
  // eyes
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.ellipse(x + 10, y + 14, 6, 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(x + en.w - 10, y + 14, 6, 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#000';
  ctx.beginPath(); ctx.arc(x + 10 + en.facing * 2, y + 14, 2.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x + en.w - 10 + en.facing * 2, y + 14, 2.5, 0, Math.PI * 2); ctx.fill();
  // angry brows
  ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x + 4, y + 8); ctx.lineTo(x + 14, y + 12); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + en.w - 4, y + 8); ctx.lineTo(x + en.w - 14, y + 12); ctx.stroke();
  // feet
  const wobble = Math.sin(en.walkPhase) * 4;
  ctx.fillStyle = '#3a1a0a';
  ctx.fillRect(x, y + en.h - 6 + wobble, 12, 6);
  ctx.fillRect(x + en.w - 12, y + en.h - 6 - wobble, 12, 6);
}

function drawKoopa(x, y, en) {
  if (en.dead && !en.shellMode) {
    // shell only
    ctx.fillStyle = '#2db84b';
    roundRect(x + 2, y + en.h - 18, en.w - 4, 18, 6); ctx.fill();
    return;
  }
  if (en.shellMode) {
    // shell
    ctx.fillStyle = '#2db84b';
    roundRect(x + 2, y + en.h - 20, en.w - 4, 20, 8); ctx.fill();
    ctx.fillStyle = '#1da33a';
    ctx.beginPath(); ctx.ellipse(x + en.w / 2, y + en.h - 10, en.w / 2 - 4, 8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#0a6a20'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(x + en.w / 2, y + en.h - 10, en.w / 2 - 4, 8, 0, 0, Math.PI * 2); ctx.stroke();
    if (en.shellMoving) {
      // motion lines
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x - 8, y + en.h - 10); ctx.lineTo(x - 2, y + en.h - 10); ctx.stroke();
    }
    return;
  }
  // walking koopa — green shell + body
  ctx.fillStyle = '#2db84b';
  roundRect(x + 2, y + 8, en.w - 4, en.h - 20, 5); ctx.fill();
  ctx.fillStyle = '#fcb985';
  roundRect(x + 6, y, en.w - 12, 14, 3); ctx.fill();
  // eye
  ctx.fillStyle = '#000';
  ctx.beginPath(); ctx.arc(x + en.w / 2 + en.facing * 4, y + 5, 2.5, 0, Math.PI * 2); ctx.fill();
  // feet
  const wob = Math.sin(en.walkPhase) * 3;
  ctx.fillStyle = '#fcb985';
  ctx.fillRect(x + 4, y + en.h - 6 + wob, 8, 6);
  ctx.fillRect(x + en.w - 12, y + en.h - 6 - wob, 8, 6);
}

function drawPowerup(p) {
  const x = p.x - camera.x;
  const y = p.y;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  if (p.type === 'mushroom') drawMushroom(x, y);
  else if (p.type === 'flower') drawFlower(x, y);
}

function drawMushroom(x, y) {
  // cap
  const g = ctx.createRadialGradient(x + 6, y + 4, 2, x + 16, y + 14, 22);
  g.addColorStop(0, '#ff7a6e');
  g.addColorStop(1, '#c41a18');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(x + 16, y + 14, 16, 12, 0, Math.PI, 0);
  ctx.lineTo(x + 32, y + 22);
  ctx.lineTo(x, y + 22);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(x + 9, y + 8, 3, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x + 22, y + 7, 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x + 16, y + 12, 2.5, 0, Math.PI * 2); ctx.fill();
  // stem
  ctx.fillStyle = '#fde8c4';
  roundRect(x + 8, y + 20, 16, 12, 4); ctx.fill();
  ctx.fillStyle = '#000';
  ctx.beginPath(); ctx.arc(x + 12, y + 25, 1.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x + 20, y + 25, 1.5, 0, Math.PI * 2); ctx.fill();
}

function drawFlower(x, y) {
  // fire flower
  const cx = x + 16, cy = y + 16;
  ctx.fillStyle = '#1da33a';
  roundRect(x + 4, y + 16, 24, 16, 3); ctx.fill();
  // petals
  const phase = Date.now() / 200;
  for (let i = 0; i < 5; i++) {
    const a = i * (Math.PI * 2 / 5) + phase * 0.2;
    ctx.fillStyle = i % 2 === 0 ? '#ff5500' : '#ffaa00';
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * 8, cy - 4 + Math.sin(a) * 8, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#fff200';
  ctx.beginPath(); ctx.arc(cx, cy - 4, 4, 0, Math.PI * 2); ctx.fill();
}

function drawCoin(co) {
  const x = co.x - camera.x;
  const y = co.y;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  if (x < -30 || x > W + 30) return;
  // spinning: vary width
  const w = Math.max(2, Math.abs(Math.cos(co.t * 6)) * 14);
  ctx.fillStyle = '#ffd000';
  ctx.beginPath();
  ctx.ellipse(x + 8, y + 8, w, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#b8860b'; ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#ffea66';
  ctx.fillRect(x + 8 - w / 3, y + 4, w * 2 / 3, 8);
}

function drawParticle(pa) {
  const alpha = 1 - pa.t / pa.life;
  if (alpha <= 0) return;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = pa.color;
  ctx.fillRect(pa.x - camera.x, pa.y, pa.w, pa.h);
  ctx.globalAlpha = 1;
}

function sin01(t) { return (Math.sin(t) + 1) / 2; }

// ---------- bootstrap / loop ----------
let last = performance.now();
function loop(now) {
  const dt = Math.max(0, Math.min(0.033, (now - last) / 1000));
  last = now;
  if (state === 'playing' || state === 'dying' || state === 'won') update(dt);
  try { render(dt); } catch (e) { console.error('Render error:', e.message); }
  requestAnimationFrame(loop);
}

// ---------- bootstrap ----------
buildLevel();
seedEntities();
camera.x = 0;
requestAnimationFrame(loop);

// ---------- export harness hook ----------
globalThis.__GAME = {
  startGame, respawn, killPlayer, hurtPlayer,
  get state() { return state; }, set state(v) { state = v; },
  player, camera, enemies, coins, powerups, particles,
  update, render, buildLevel, seedEntities,
  level: grid, COLS, ROWS, TILE, GROUND_Y, GRID_OFFSET_Y, W, H,
};

})();   // end IIFE
