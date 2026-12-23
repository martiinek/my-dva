// ============================================================================
//  VZPOMÍNKOVÁ CESTA — průchod světem vzpomínek (bez textů)
//  Third-person kamera za postavou (styl It Takes Two), lineární pouť šesti
//  zastaveními. Každé zastavení se po příchodu samo „přehraje" jako vzpomínka
//  (filmové pruhy, kamera, světla, částice, hudba) a otevře cestu dál.
// ============================================================================
import * as THREE from '../vendor/three.module.min.js';
import { CONFIG, ZONES, HINTS } from './config.js';

const SAVE_KEY = 'vzpominkova-cesta-v1';
const START_X = -13;
const ISLAND_R = 10.5;
const MOUNTAIN_H = 5.4;
const PATH_HALF = 2.3;
const SPEED = 5.2;
const GATE_OFFSET = 17;
const $ = (id) => document.getElementById(id);
// testovací přepínače přes URL (SwiftShader je pomalý)
const __qs = new URLSearchParams(location.search);
if (__qs.has('norender')) window.__noRender = true;
if (__qs.has('manual')) window.__manualRender = true;

// ---------------------------------------------------------------------------
//  UTILS
// ---------------------------------------------------------------------------
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const clamp01 = (v) => clamp(v, 0, 1);
const easeInOut = (t) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const easeOut = (t) => 1 - Math.pow(1 - clamp01(t), 3);
const smooth01 = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function pxTexture(w, h, draw, opts = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = opts.mip ? THREE.NearestMipmapNearestFilter : THREE.NearestFilter;
  tex.generateMipmaps = !!opts.mip;
  tex.colorSpace = THREE.SRGBColorSpace;
  if (opts.repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  return tex;
}
function noiseTexture(base, spots, size = 32, seed = 1) {
  return pxTexture(size, size, (ctx, w, h) => {
    ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
    const r = rng(seed);
    for (let i = 0; i < w * h * 0.22; i++) {
      ctx.fillStyle = spots[(r() * spots.length) | 0];
      ctx.fillRect((r() * w) | 0, (r() * h) | 0, 1 + ((r() * 2) | 0), 1 + ((r() * 2) | 0));
    }
  }, { repeat: [1, 1] });
}
const glowTexCache = {};
function glowTexture(color = '#ffd98a') {
  return glowTexCache[color] || (glowTexCache[color] = pxTexture(32, 32, (ctx) => {
    const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 16);
    g.addColorStop(0, color);
    g.addColorStop(0.35, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
  }));
}
function makeGlowSprite(color, size = 3, opacity = 0.85) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture(color), transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, opacity,
  }));
  sp.scale.set(size, size, 1);
  return sp;
}
function particleTex(kind) {
  return pxTexture(16, 16, (ctx) => {
    if (kind === 'snow') { ctx.fillStyle = '#ffffff'; ctx.fillRect(6, 6, 4, 4); ctx.fillStyle = '#cfe2ff'; ctx.fillRect(6, 6, 2, 2); }
    else if (kind === 'rain') { ctx.fillStyle = '#9fd0ff'; ctx.fillRect(7, 2, 2, 12); }
    else if (kind === 'note') {
      ctx.fillStyle = '#ffe9a6'; ctx.fillRect(4, 2, 3, 10); ctx.fillRect(7, 2, 3, 2);
      ctx.fillRect(9, 4, 2, 2); ctx.fillRect(3, 11, 4, 3);
    } else if (kind === 'firefly') {
      ctx.fillStyle = 'rgba(255,230,120,0.35)'; ctx.fillRect(2, 2, 12, 12);
      ctx.fillStyle = '#ffe27a'; ctx.fillRect(6, 6, 4, 4);
    } else if (kind === 'leaf') {
      ctx.fillStyle = '#d98b3f'; ctx.fillRect(4, 4, 8, 5); ctx.fillRect(6, 2, 4, 10); ctx.fillStyle = '#8a4f22'; ctx.fillRect(7, 7, 2, 2);
    } else if (kind === 'heart') {
      ctx.fillStyle = '#ff8fab'; ctx.fillRect(3, 5, 10, 5); ctx.fillRect(4, 10, 8, 3); ctx.fillRect(6, 13, 4, 2);
      ctx.fillStyle = '#ffd1de'; ctx.fillRect(4, 5, 2, 2);
    } else if (kind === 'star') {
      ctx.fillStyle = '#fff2b0'; ctx.fillRect(7, 1, 2, 14); ctx.fillRect(1, 7, 14, 2); ctx.fillRect(5, 5, 6, 6);
    } else { // sparkle
      ctx.fillStyle = '#ffe27a'; ctx.fillRect(7, 2, 2, 12); ctx.fillRect(2, 7, 12, 2); ctx.fillRect(6, 6, 4, 4);
    }
  });
}

// --- Adélka & Martin (pixel sprity) -----------------------------------------
function drawCharacter(kind, frame, back = false) {
  if (back) return drawCharacterBack(kind, frame);
  return pxTexture(48, 64, (ctx) => {
    const S = 2;
    const R = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x * S, y * S, w * S, h * S); };
    const bob = frame === 2 ? -1 : 0;
    const legL = frame === 1 ? -1 : (frame === 3 ? 1 : 0);
    const legR = frame === 1 ? 1 : (frame === 3 ? -1 : 0);
    const isM = kind === 'martin';
    if (!isM) {
      // ADÉLKA — dlouhé blondaté vlnité vlasy, černá pletená čepice, vínový kabát, smetanová šála
      const hairL = '#f6dc9a', hair = '#e8c26a', hairD = '#c99a45';
      R(5, 8, 14, 8, hairD);
      R(4, 12, 3, 9, hair); R(17, 12, 3, 9, hair);
      R(3, 19, 3, 6, hairD); R(18, 19, 3, 6, hairD);
      R(4, 24, 2, 4, hair); R(18, 24, 2, 4, hair);
      R(5, 10, 2, 6, hairL); R(17, 13, 1, 7, hair);
      R(9, 25, 3, 4, '#2d3a5c'); R(12, 25, 3, 4, '#2d3a5c');
      R(8, 27 + legL, 4, 2, '#4a3020'); R(12, 27 + legR, 4, 2, '#4a3020');
      R(8 + (legL > 0 ? 1 : 0), 29 + legL, 4, 2, '#2e1d12');
      R(12 + (legR > 0 ? 1 : 0), 29 + legR, 4, 2, '#2e1d12');
      R(7, 16 + bob, 10, 10, '#b85267');
      R(7, 16 + bob, 2, 10, '#8f3c50'); R(15, 16 + bob, 2, 10, '#8f3c50');
      R(11, 18 + bob, 2, 8, '#e6b7c0');
      R(8, 25 + bob, 8, 1, '#f0e2c8');
      R(5, 17 + bob + (frame === 1 ? 1 : 0), 2, 6, '#b85267');
      R(17, 17 + bob + (frame === 3 ? 1 : 0), 2, 6, '#b85267');
      R(5, 23 + bob + (frame === 1 ? 1 : 0), 2, 2, '#f6d2b0');
      R(17, 23 + bob + (frame === 3 ? 1 : 0), 2, 2, '#f6d2b0');
      R(8, 15 + bob, 8, 2, '#f0e2c8');
      R(14, 17 + bob, 2, 4, '#f0e2c8');
      R(14, 20 + bob, 2, 1, '#cfc0a4');
      R(7, 6 + bob, 10, 4, '#262b3a');
      R(6, 9 + bob, 12, 1, '#3c4358');
      R(8, 5 + bob, 8, 1, '#343a4e');
      R(11, 3 + bob, 2, 2, '#262b3a');
      R(7, 10 + bob, 2, 2, hairL); R(10, 10 + bob, 1, 1, hair); R(15, 10 + bob, 2, 2, hairL);
      R(8, 10 + bob, 8, 6, '#f7d6bc');
      R(8, 15 + bob, 8, 1, '#e6bfa2');
      R(10, 12 + bob, 1, 2, '#3d5a6e'); R(14, 12 + bob, 1, 2, '#3d5a6e');
      R(10, 12 + bob, 1, 1, '#ffffff'); R(14, 12 + bob, 1, 1, '#ffffff');
      R(9, 13 + bob, 1, 1, '#e8a985'); R(15, 13 + bob, 1, 1, '#e8a985');
      R(7, 14 + bob, 1, 1, '#f2a3a3'); R(16, 14 + bob, 1, 1, '#f2a3a3');
      R(12, 14 + bob, 2, 1, '#c4657a');
      return;
    }
    // MARTIN — tmavé kudrnaté vlasy, tmavá péřovka, hořčicová šála
    const hair = '#4a3520', hairD = '#332416', hairL = '#6b4e2f';
    R(5, 5, 14, 11, hair);
    R(4, 8, 3, 9, hairD); R(17, 8, 3, 9, hairD);
    R(6, 4, 3, 2, hair); R(10, 3, 3, 2, hair); R(14, 4, 3, 2, hair);
    R(8, 6, 2, 1, hairL); R(13, 7, 2, 1, hairL);
    R(9, 25, 3, 4, '#263049'); R(12, 25, 3, 4, '#263049');
    R(8, 27 + legL, 4, 2, '#3a2a1c'); R(12, 27 + legR, 4, 2, '#3a2a1c');
    R(8 + (legL > 0 ? 1 : 0), 29 + legL, 4, 2, '#20160e');
    R(12 + (legR > 0 ? 1 : 0), 29 + legR, 4, 2, '#20160e');
    R(7, 16 + bob, 10, 10, '#2f3749');
    R(7, 16 + bob, 2, 10, '#1f2533'); R(15, 16 + bob, 2, 10, '#1f2533');
    R(8, 18 + bob, 8, 1, '#3e485e'); R(8, 21 + bob, 8, 1, '#3e485e'); R(8, 24 + bob, 8, 1, '#3e485e');
    R(11, 17 + bob, 2, 9, '#8a8f9c');
    R(5, 17 + bob + (frame === 1 ? 1 : 0), 2, 6, '#2f3749');
    R(17, 17 + bob + (frame === 3 ? 1 : 0), 2, 6, '#2f3749');
    R(5, 23 + bob + (frame === 1 ? 1 : 0), 2, 2, '#f6d2b0');
    R(17, 23 + bob + (frame === 3 ? 1 : 0), 2, 2, '#f6d2b0');
    R(8, 15 + bob, 8, 2, '#d9a441');
    R(14, 17 + bob, 2, 4, '#c7932f');
    R(8, 10 + bob, 8, 6, '#f2d0b0');
    R(8, 15 + bob, 8, 1, '#dcb392');
    R(7, 10 + bob, 2, 3, hair); R(15, 10 + bob, 2, 3, hair);
    R(10, 12 + bob, 1, 2, '#3d5a6e'); R(14, 12 + bob, 1, 2, '#3d5a6e');
    R(10, 12 + bob, 1, 1, '#ffffff'); R(14, 12 + bob, 1, 1, '#ffffff');
    R(7, 13 + bob, 1, 1, '#e6a085'); R(16, 13 + bob, 1, 1, '#e6a085');
    R(12, 14 + bob, 2, 1, '#a5585c');
  });
}


function drawCharacterBack(kind, frame) {
  return pxTexture(48, 64, (ctx) => {
    const S = 2;
    const R = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x * S, y * S, w * S, h * S); };
    const bob = frame === 2 ? -1 : 0;
    const legL = frame === 1 ? -1 : (frame === 3 ? 1 : 0);
    const legR = frame === 1 ? 1 : (frame === 3 ? -1 : 0);
    if (kind !== 'martin') {
      // ADÉLKA zezadu — dlouhé blond vlasy přes celá záda, čepice, kabát, šála
      const hairL = '#f6dc9a', hair = '#e8c26a', hairD = '#c99a45';
      R(9, 25, 3, 4, '#2d3a5c'); R(12, 25, 3, 4, '#2d3a5c');
      R(8, 27 + legL, 4, 2, '#4a3020'); R(12, 27 + legR, 4, 2, '#4a3020');
      R(8 + (legL > 0 ? 1 : 0), 29 + legL, 4, 2, '#2e1d12');
      R(12 + (legR > 0 ? 1 : 0), 29 + legR, 4, 2, '#2e1d12');
      R(7, 16 + bob, 10, 10, '#b85267');
      R(7, 16 + bob, 2, 10, '#8f3c50'); R(15, 16 + bob, 2, 10, '#8f3c50');
      R(8, 23 + bob, 8, 1, '#8f3c50');
      R(5, 17 + bob + (frame === 1 ? 1 : 0), 2, 6, '#b85267');
      R(17, 17 + bob + (frame === 3 ? 1 : 0), 2, 6, '#b85267');
      R(5, 23 + bob + (frame === 1 ? 1 : 0), 2, 2, '#f6d2b0');
      R(17, 23 + bob + (frame === 3 ? 1 : 0), 2, 2, '#f6d2b0');
      // šála zezadu + visící konec
      R(8, 15 + bob, 8, 2, '#f0e2c8');
      R(12, 17 + bob, 2, 5, '#f0e2c8'); R(12, 22 + bob, 2, 1, '#cfc0a4');
      // dlouhé vlasy od čepice až po pás
      R(6, 8 + bob, 12, 13, hair);
      R(5, 10 + bob, 3, 11, hairD); R(16, 10 + bob, 3, 11, hairD);
      R(7, 11 + bob, 2, 9, hairL); R(14, 11 + bob, 2, 10, hair);
      R(10, 12 + bob, 1, 10, hairD); R(12, 11 + bob, 1, 11, hairL);
      R(6, 20 + bob, 3, 6, hairD); R(15, 20 + bob, 3, 6, hairD);
      R(7, 25 + bob, 2, 3, hair); R(15, 25 + bob, 2, 3, hair);
      // čepice zezadu
      R(7, 6 + bob, 10, 4, '#262b3a'); R(6, 9 + bob, 12, 1, '#3c4358');
      R(8, 5 + bob, 8, 1, '#343a4e'); R(11, 3 + bob, 2, 2, '#262b3a');
      return;
    }
    // MARTIN zezadu — kudrny přes hlavu, péřovka, šála
    const hair = '#4a3520', hairD = '#332416', hairL = '#6b4e2f';
    R(9, 25, 3, 4, '#263049'); R(12, 25, 3, 4, '#263049');
    R(8, 27 + legL, 4, 2, '#3a2a1c'); R(12, 27 + legR, 4, 2, '#3a2a1c');
    R(8 + (legL > 0 ? 1 : 0), 29 + legL, 4, 2, '#20160e');
    R(12 + (legR > 0 ? 1 : 0), 29 + legR, 4, 2, '#20160e');
    R(7, 16 + bob, 10, 10, '#2f3749');
    R(7, 16 + bob, 2, 10, '#1f2533'); R(15, 16 + bob, 2, 10, '#1f2533');
    R(8, 18 + bob, 8, 1, '#3e485e'); R(8, 21 + bob, 8, 1, '#3e485e'); R(8, 24 + bob, 8, 1, '#3e485e');
    R(11, 17 + bob, 2, 9, '#1f2533');
    R(5, 17 + bob + (frame === 1 ? 1 : 0), 2, 6, '#2f3749');
    R(17, 17 + bob + (frame === 3 ? 1 : 0), 2, 6, '#2f3749');
    R(5, 23 + bob + (frame === 1 ? 1 : 0), 2, 2, '#f6d2b0');
    R(17, 23 + bob + (frame === 3 ? 1 : 0), 2, 2, '#f6d2b0');
    R(8, 15 + bob, 8, 2, '#d9a441'); R(12, 17 + bob, 2, 4, '#c7932f');
    // hlava zezadu = kudrnaté vlasy
    R(5, 5 + bob, 14, 11, hairD);
    R(6, 4 + bob, 12, 10, hair);
    R(4, 8 + bob, 3, 8, hairD); R(17, 8 + bob, 3, 8, hairD);
    R(6, 4 + bob, 3, 2, hair); R(10, 3 + bob, 3, 2, hair); R(14, 4 + bob, 3, 2, hair);
    R(8, 6 + bob, 2, 1, hairL); R(13, 7 + bob, 2, 1, hairL);
    R(7, 11 + bob, 2, 1, hairL); R(15, 12 + bob, 2, 1, hair);
    R(9, 13 + bob, 1, 2, hairD); R(14, 13 + bob, 1, 2, hairD);
    R(6, 11 + bob, 1, 2, '#e6bfa2'); R(17, 11 + bob, 1, 2, '#e6bfa2');
  });
}
function drawAdelkaSlide(frame) {
  return pxTexture(64, 64, (ctx) => {
    const S = 2;
    const R = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x * S, y * S, w * S, h * S); };
    const hairL = '#f6dc9a', hair = '#e8c26a', hairD = '#c99a45';
    // vlasy vlající dozadu (doleva)
    R(2, 14, 8, 4, hairD); R(1, 16, 7, 4, hair); R(2, 19, 6, 3, hairL);
    R(4, 12, 6, 4, hairD);
    // trup sedící, mírně zakloněný
    R(8, 15, 9, 10, '#b85267');
    R(8, 15, 2, 10, '#8f3c50'); R(15, 16, 2, 9, '#8f3c50');
    R(11, 17, 2, 7, '#e6b7c0');
    R(9, 23, 8, 2, '#f0e2c8');
    // nohy natažené dopředu (doprava), boty
    R(16, 19, 6, 4, '#2d3a5c');
    R(21, 18, 4, 4, '#2d3a5c');
    R(24, 17, 3, 4, '#4a3020');
    R(25, 16, 2, 3, '#2e1d12');
    // ruce vztažené / balancující
    const armY = 9;
    R(10, armY, 2, 6, '#b85267'); R(9, armY - 2, 2, 3, '#b85267');
    R(14, armY + 1, 2, 6, '#b85267'); R(15, armY - 1, 2, 3, '#b85267');
    R(8, armY - 3, 3, 3, '#f6d2b0'); R(15, armY - 3, 3, 3, '#f6d2b0');
    // šála a hlava (natažená dopředu)
    R(9, 14, 8, 2, '#f0e2c8'); R(15, 15, 2, 4, '#f0e2c8');
    R(8, 8, 8, 6, '#f7d6bc');
    R(10, 10, 1, 2, '#3d5a6e'); R(14, 10, 1, 2, '#3d5a6e');
    R(7, 9, 2, 4, hairL); R(15, 9, 2, 4, hairL);
    R(12, 12, 2, 1, '#c4657a');
    // černá čepice
    R(7, 5, 10, 4, '#262b3a'); R(6, 8, 12, 1, '#3c4358'); R(11, 3, 2, 2, '#262b3a');
    R(8, 5, 8, 1, '#343a4e');
  });
}


function drawMartinSlide(frame) {
  return pxTexture(64, 64, (ctx) => {
    const S = 2;
    const R = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x * S, y * S, w * S, h * S); };
    const hair = '#4a3520', hairD = '#332416', hairL = '#6b4e2f';
    // kudrnaté vlasy vzadu
    R(2, 12, 8, 6, hairD); R(1, 15, 7, 5, hair); R(3, 18, 5, 3, hairL); R(5, 10, 6, 4, hair);
    // tmavá péřovka, zakloněný trup
    R(8, 14, 10, 11, '#2f3749');
    R(8, 14, 2, 11, '#1f2533'); R(16, 15, 2, 10, '#1f2533');
    R(9, 17, 8, 1, '#3e485e'); R(9, 20, 8, 1, '#3e485e'); R(13, 15, 2, 10, '#8a8f9c');
    // nohy natažené dopředu
    R(17, 19, 6, 4, '#263049'); R(22, 18, 4, 4, '#263049');
    R(25, 17, 3, 4, '#3a2a1c'); R(26, 16, 2, 3, '#20160e');
    // ruce balancující
    const armY = 8;
    R(10, armY, 2, 6, '#2f3749'); R(9, armY - 2, 2, 3, '#2f3749');
    R(15, armY + 1, 2, 6, '#2f3749'); R(16, armY - 1, 2, 3, '#2f3749');
    R(8, armY - 3, 3, 3, '#f6d2b0'); R(16, armY - 3, 3, 3, '#f6d2b0');
    // šála, hlava
    R(9, 13, 9, 2, '#d9a441'); R(16, 14, 2, 4, '#c7932f');
    R(8, 7, 9, 6, '#f2d0b0');
    R(11, 9, 1, 2, '#3d5a6e'); R(15, 9, 1, 2, '#3d5a6e');
    R(7, 7, 2, 5, hair); R(16, 7, 2, 5, hair);
    R(9, 5, 3, 2, hair); R(13, 4, 3, 2, hair); R(12, 11, 2, 1, '#a5585c');
  });
}

// ---------------------------------------------------------------------------
//  SAVE + STATE
// ---------------------------------------------------------------------------
function loadSave() {
  // Hra vždy začíná od začátku — starý uložený postup se při načtení stránky smaže.
  try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
  return null;
}
const state = {
  progress: 0,
  ended: false,
  x: START_X, z: 0,
  muted: false,
  started: false,
  introSeen: false,
  tramDone: false,
};
(function initState() {
  const s = loadSave();
  if (s) {
    state.progress = clamp(s.progress | 0, 0, ZONES.length);
    state.x = typeof s.x === 'number' ? s.x : START_X;
    state.z = typeof s.z === 'number' ? s.z : 0;
    state.muted = false;
    state.introSeen = !!s.introSeen;
    state.tramDone = !!s.tramDone;
  }
})();
function save() {
  // Postup se záměrně neukládá — po návštěvě webu nebo F5 hra startuje od začátku.
}

// ---------------------------------------------------------------------------
//  AUDIO
// ---------------------------------------------------------------------------
let actx = null;
let fxSend = null;
function audio() {
  if (!actx) {
    try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; }
  }
  if (actx && actx.state === 'suspended') actx.resume().catch(() => {});
  if (actx && !fxSend) {
    try {
      fxSend = actx.createGain(); fxSend.gain.value = 0.55;
      const d = actx.createDelay(1.2); d.delayTime.value = 0.36;
      const fb = actx.createGain(); fb.gain.value = 0.3;
      const lp = actx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500;
      fxSend.connect(d); d.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(actx.destination);
    } catch (e) { fxSend = null; }
  }
  return actx;
}
const BGM = { cozy: null, sad: null, unlocked: false, volC: 0, volS: 0, last: 0 };
function initBgm() {
  if (BGM.cozy) return;
  try {
    BGM.cozy = new Audio('assets/music/cozy.mp3');
    BGM.sad = null;
    BGM.cozy.loop = true; BGM.cozy.preload = 'metadata'; BGM.cozy.volume = 0;
  } catch (e) { BGM.cozy = null; }
}
function unlockBgm() {
  initBgm();
  if (BGM.unlocked || !BGM.cozy || state.muted) return;
  BGM.unlocked = true;
  BGM.cozy.play().catch(() => {});
  unlockAmb();
}
window.addEventListener('pointerdown', unlockBgm, { once: true });
window.addEventListener('keydown', unlockBgm, { once: true });
function bgmUpdate() {
  if (!BGM.cozy) return;
  const now = performance.now();
  const dt = Math.min(0.1, (now - BGM.last) / 1000 || 0.016); BGM.last = now;
  const muted = !!state.muted || !BGM.unlocked;
  const choirNow = seq && seq.idx === 1 && seq.t < 9.0;
  const baseVol = choirNow ? 0.07 : 0.32;
  const tC = muted ? 0 : baseVol;
  const tS = 0;
  const k = 1 - Math.exp(-dt * 2.4);
  BGM.volC += (tC - BGM.volC) * k; BGM.volS += (tS - BGM.volS) * k;
  BGM.cozy.volume = Math.max(0, Math.min(1, BGM.volC));
  if (BGM.unlocked) {
    if (BGM.cozy.paused && BGM.volC > 0.02) BGM.cozy.play().catch(() => {});
  }
}
const SFX_FILES = ['girl_happy', 'girl_giggle2', 'boy_happy', 'girl_no', 'boy_scream', 'kiss', 'wrench', 'engine', 'ghost_impact', 'ghost_wind', 'ghost_creature', 'choir'];
const SFX_URL = {};
function preloadSfx() {
  for (const n of SFX_FILES) {
    SFX_URL[n] = 'assets/sfx/' + n + '.mp3';
    try { const a = new Audio(); a.preload = 'auto'; a.src = SFX_URL[n]; } catch (e) {}
  }
}
function playSfx(name, vol = 0.6) {
  if (state.muted || !SFX_URL[name]) return false;
  try { const a = new Audio(SFX_URL[name]); a.volume = vol; a.play().catch(() => {}); return true; } catch (e) { return false; }
}
// --- zvuky přírody / prostředí pro každou stage (vrstvy, tiché smyčky, plynulé přechody) ---
const AMB_LAYERS = {
  winter: [['amb_winter', 0.30]],
  brno: [['amb_brno', 0.22], ['amb_brno_people', 0.13], ['amb_brno_tram', 0.17]],
  summer: [['amb_summer', 0.30], ['amb_rain', 0.26]],
  haunted: [['amb_haunted', 0.32], ['amb_horror', 0.16]],
  autumn: [['amb_autumn', 0.26], ['amb_fire', 0.30]],
  christmas: [['amb_christmas', 0.28], ['amb_bells', 0.11]],
};
const AMB = { tracks: {}, ready: false, unlocked: false, last: 0 };
function initAmb() {
  if (AMB.ready) return;
  for (const theme in AMB_LAYERS) for (const [name] of AMB_LAYERS[theme]) {
    if (AMB.tracks[name]) continue;
    try { const a = new Audio('assets/sfx/' + name + '.mp3'); a.loop = true; a.preload = 'metadata'; a.volume = 0; AMB.tracks[name] = a; } catch (e) {}
  }
  AMB.ready = true;
}
function unlockAmb() {
  initAmb();
  if (AMB.unlocked || state.muted) return;
  AMB.unlocked = true;
  for (const name in AMB.tracks) AMB.tracks[name].play().catch(() => {});
  if (!AMB.chat) { AMB.chat = new Audio('assets/sfx/amb_brno_people.mp3'); AMB.chat.loop = true; AMB.chat.volume = 0; AMB.chat.play().catch(() => {}); }
}
function introChatUpdate(active) {
  if (!AMB.chat) {
    if (!AMB.unlocked) return;
    AMB.chat = new Audio('assets/sfx/amb_brno_people.mp3'); AMB.chat.loop = true; AMB.chat.volume = 0; AMB.chat.play().catch(() => {});
  }
  let target = 0;
  if (active && intro && !state.muted) {
    const total = (introRefs && introRefs.npcs) ? introRefs.npcs.length : 8;
    let left = 0;
    if (introRefs && introRefs.npcs) for (const n of introRefs.npcs) if (n.visible !== false && n.grp && n.grp.visible !== false) left++;
    let frac = total > 0 ? left / total : 0;
    // později večer lidé odcházejí — šum slábne
    if (intro.t > 12) frac *= 0.4;
    if (intro.t > 16) frac *= 0.25;
    target = 0.42 * frac;
  }
  AMB.chat.volume += (target - AMB.chat.volume) * 0.08;
  if (AMB.chat.volume < 0.002) AMB.chat.volume = 0;
}
function ambUpdate() {
  if (!AMB.ready) return;
  const now = performance.now();
  const dt = Math.min(0.1, (now - AMB.last) / 1000 || 0.016); AMB.last = now;
  let theme = null;
  const active = state.started && !intro && !ride && !slide && !state.muted && AMB.unlocked;
  if (active) { const zi = nearestZone(); if (zi >= 0) theme = ZONES[zi].theme; }
  // déšť v parku jen během rozchodu (před kytičkou)
  let rainPhase = false;
  if (active && theme === 'summer') {
    const z2 = ZONES[2];
    if (seq && seq.idx === 2) rainPhase = seq.t < 7.0;
    else if (!seq && state.progress === 2 && Math.hypot(player.x - (z2.x + 1.2), player.z - (z2.z - 7.6)) < 30) rainPhase = true;
  }
  const targets = {};
  if (theme && AMB_LAYERS[theme]) {
    for (const [name, vol] of AMB_LAYERS[theme]) {
      let v = vol;
      if (name === 'amb_rain') v = rainPhase ? vol : 0;
      if (name === 'amb_summer' && rainPhase) v = vol * 0.45;
      targets[name] = v;
    }
  }
  const k = 1 - Math.exp(-dt * 1.8);
  for (const name in AMB.tracks) {
    const a = AMB.tracks[name];
    const target = targets[name] || 0;
    a.volume += (target - a.volume) * k;
    if (a.volume < 0.002) a.volume = 0;
    if (AMB.unlocked && target > 0 && a.paused) a.play().catch(() => {});
  }
}
function beep(freq, dur = 0.12, type = 'triangle', vol = 0.05, when = 0, slide = 0) {
  return; // arkádové pípání odstraněno — zůstává hudba, hlasy a questové efekty
  if (state.muted) return;
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime + when;
  const o = ac.createOscillator();
  const g = ac.createGain();
  const f = ac.createBiquadFilter();
  // kulatější, jemnější zabarvení (žádné ostré pípání)
  o.type = type === 'sawtooth' ? 'triangle' : (type === 'square' ? 'sine' : type);
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
  f.type = 'lowpass'; f.frequency.value = 1500; f.Q.value = 0.4;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol * 0.7, t + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(f); f.connect(g).connect(ac.destination);
  o.start(t); o.stop(t + dur + 0.08);
}
function melody(notes, step = 0.14, type = 'triangle', vol = 0.045) { return; }

const music = { timer: null, step: 0, nextT: 0 };
function connectOut(ac, node) {
  node.connect(ac.destination);
  if (fxSend) node.connect(fxSend);
}
// --- skutečné nástroje (syntetizované, bez zpoždění): kytara, rhodes, smyčce, basa ---
function guitarPluck(freq, vol = 0.02, when = 0, dur = 1.25) {
  if (state.muted) return;
  const ac = audio(); if (!ac) return;
  const t = ac.currentTime + when;
  const o = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain(), lp = ac.createBiquadFilter();
  o.type = 'triangle'; o.frequency.value = freq;
  o2.type = 'sawtooth'; o2.frequency.value = freq; o2.detune.value = 4;
  lp.type = 'lowpass'; lp.frequency.value = 1700; lp.Q.value = 0.6;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
  g.gain.exponentialRampToValueAtTime(vol * 0.28, t + 0.16);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const g2 = ac.createGain(); g2.gain.value = 0.22; o2.connect(g2);
  o.connect(lp); g2.connect(lp); lp.connect(g); connectOut(ac, g);
  o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
}
function rhodesNote(freq, vol = 0.02, when = 0, dur = 2.4) {
  if (state.muted) return;
  const ac = audio(); if (!ac) return;
  const t = ac.currentTime + when;
  const g = ac.createGain(), lp = ac.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 1500; lp.Q.value = 0.3;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(vol * 0.3, t + 0.22);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  for (const [mul, amp] of [[1, 1], [2, 0.16]]) {
    const o = ac.createOscillator(), og = ac.createGain();
    o.type = 'sine'; o.frequency.value = freq * mul; og.gain.value = amp;
    o.connect(og); og.connect(lp); o.start(t); o.stop(t + dur + 0.1);
  }
  lp.connect(g); connectOut(ac, g);
}
function stringsNote(freq, vol = 0.012, when = 0, dur = 3.2) {
  if (state.muted) return;
  const ac = audio(); if (!ac) return;
  const t = ac.currentTime + when;
  const g = ac.createGain(), lp = ac.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 620; lp.Q.value = 0.2;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 1.0);
  g.gain.exponentialRampToValueAtTime(vol * 0.7, t + dur * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  for (const det of [-4, 5]) {
    const o = ac.createOscillator(), og = ac.createGain();
    o.type = 'sawtooth'; o.frequency.value = freq; o.detune.value = det; og.gain.value = 0.5;
    o.connect(og); og.connect(lp); o.start(t); o.stop(t + dur + 0.2);
  }
  lp.connect(g); connectOut(ac, g);
}
function bassNote(freq, vol = 0.035, when = 0, dur = 1.6) {
  if (state.muted) return;
  const ac = audio(); if (!ac) return;
  const t = ac.currentTime + when;
  const o = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain(), lp = ac.createBiquadFilter();
  o.type = 'sine'; o.frequency.value = freq;
  o2.type = 'triangle'; o2.frequency.value = freq * 2;
  lp.type = 'lowpass'; lp.frequency.value = 300;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(lp); o2.connect(lp); lp.connect(g); g.connect(ac.destination);
  o.start(t); o2.start(t); o.stop(t + dur + 0.1); o2.stop(t + dur + 0.1);
}
const STEP_T = 0.36;
function musicStep(when) {
  const zi = state.started ? Math.max(0, nearestZone()) : 0;
  const roots = [0, -2, 1, -3, -5, 0];
  const root = roots[zi] || 0;
  const st = music.step++;
  const chords = [[0, 4, 7, 11], [-3, 0, 4, 7], [-7, -3, 0, 4], [-5, -2, 2, 5]]; // Dmaj7 – Bm7 – Gmaj7 – A7
  const bar = Math.floor(st / 8) % chords.length;
  const chord = chords[bar];
  const semis = s => Math.pow(2, (s + root) / 12);
  const D3 = 146.83;
  const w = when;
  if (st % 8 === 0) {
    chord.forEach((iv, i) => stringsNote(D3 * semis(iv), i === 0 ? 0.012 : 0.007, w + i * 0.05, 3.0));
    bassNote(D3 * 0.5 * semis(chord[0]), 0.038, w, 1.9);
    bassNote(D3 * 0.5 * semis(chord[0]), 0.02, w + 1.25, 1.2);
    chord.forEach((iv, i) => rhodesNote(D3 * 2 * semis(iv), 0.013, w + 0.02 + i * 0.05, 2.4));
  }
  if (st % 8 === 4) bassNote(D3 * 0.5 * semis(chord[2]), 0.024, w, 1.1);
  const pat = [0, 2, 1, 3, 2, 1, 3, 2];
  const idx = pat[st % 8];
  if (st % 16 !== 7) {
    const iv = chord[idx % chord.length] + (idx >= 2 ? 12 : 0);
    guitarPluck(D3 * 2 * semis(iv), 0.012 + (st % 8 === 0 ? 0.005 : 0), w, 1.4);
  }
  const motif = [[16, 14, 12, 16], [14, 12, 11, 9], [12, 11, 9, 7], [9, 11, 12, 14]][bar];
  if (st % 2 === 0) {
    const mi = (st % 8) / 2;
    rhodesNote(D3 * 2 * semis(motif[mi]), 0.016, w + 0.01, 1.7);
  }
}
function musicSchedule() {
  if (BGM.cozy) return;
  if (state.muted || (!state.started && !intro)) {
    const ac0 = audio(); if (ac0) music.nextT = ac0.currentTime + 0.1;
    return;
  }
  const ac = audio(); if (!ac || ac.state !== 'running') return;
  if (music.nextT < ac.currentTime - 0.5) music.nextT = ac.currentTime + 0.08;
  while (music.nextT < ac.currentTime + 0.22) {
    musicStep(Math.max(0, music.nextT - ac.currentTime));
    music.nextT += STEP_T;
  }
}
function musicStart() {
  if (music.timer) return;
  const ac = audio(); if (ac) music.nextT = ac.currentTime + 0.1;
  music.timer = setInterval(musicSchedule, 90);
}

// ---------------------------------------------------------------------------
//  RENDERER / SCENE
// ---------------------------------------------------------------------------
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#0a1330');
scene.fog = new THREE.Fog('#15224a', 26, 68);

const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 280);

// --- pixel-art post-processing (jemná malířská paleta + Bayerovo dithering) ---
const bayerBytes = new Uint8Array(4 * 4 * 4);
[0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].forEach((v, i) => {
  bayerBytes[i * 4] = bayerBytes[i * 4 + 1] = bayerBytes[i * 4 + 2] = Math.round((v + 0.5) * 16);
  bayerBytes[i * 4 + 3] = 255;
});
const bayerTex = new THREE.DataTexture(bayerBytes, 4, 4, THREE.RGBAFormat, THREE.UnsignedByteType);
bayerTex.magFilter = bayerTex.minFilter = THREE.NearestFilter;
bayerTex.wrapS = bayerTex.wrapT = THREE.RepeatWrapping;
bayerTex.needsUpdate = true;
const rt = new THREE.WebGLRenderTarget(320, 480, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
rt.texture.colorSpace = THREE.NoColorSpace;
const postScene = new THREE.Scene();
const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const postMat = new THREE.ShaderMaterial({
  uniforms: { tDiffuse: { value: rt.texture }, tBayer: { value: bayerTex } },
  depthTest: false, depthWrite: false,
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D tDiffuse;
    uniform sampler2D tBayer;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      c = pow(max(c, 0.0), vec3(1.0 / 2.2));   // linear -> sRGB
      c *= 1.1;
      float lum = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(lum), c, 1.12);
      c = c * vec3(1.03, 1.005, 0.965);
      float d = texture2D(tBayer, gl_FragCoord.xy / 4.0).r;
      float lv = 14.0;
      vec3 q = floor(clamp(c, 0.0, 1.0) * lv + d) / lv;
      // jemné ztmavení rohů (útulná nálada)
      vec2 p = vUv - 0.5;
      float vig = 1.0 - dot(p, p) * 0.22;
      gl_FragColor = vec4(q * vig, 1.0);
    }`
});
postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat));

const hemiLight = new THREE.HemisphereLight(0x8fb7ff, 0x2a3355, 1.6);
scene.add(hemiLight);
const dirLight = new THREE.DirectionalLight(0xbcd4ff, 1.9);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(512, 512);
dirLight.shadow.camera.left = -16; dirLight.shadow.camera.right = 16;
dirLight.shadow.camera.top = 16; dirLight.shadow.camera.bottom = -16;
dirLight.shadow.camera.near = 1; dirLight.shadow.camera.far = 70;
dirLight.shadow.bias = -0.002;
scene.add(dirLight);
scene.add(dirLight.target);
const warmLight = new THREE.PointLight(0xffb35c, 0, 20, 1.6);
scene.add(warmLight);
const accentLight = new THREE.PointLight(0xb07dff, 0, 18, 1.6);
scene.add(accentLight);

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  const maxDim = 820;
  const scale = Math.min(1, maxDim / Math.max(w, h));
  const rw = Math.max(240, Math.round(w * scale)), rh = Math.max(240, Math.round(h * scale));
  renderer.setSize(rw, rh, false);
  rt.setSize(rw, rh);
  camera.aspect = w / h;
  camera.fov = w / h < 0.8 ? 58 : (w / h > 1.6 ? 50 : 54);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 220));

// ---------------------------------------------------------------------------
//  PALETTES
// ---------------------------------------------------------------------------
const PALETTES = {
  default: { bg: '#0a1330', fog: '#15224a', fogNear: 26, fogFar: 64, hemiSky: '#8fb7ff', hemiGround: '#2a3355', hemiInt: 0.95, dirColor: '#bcd4ff', dirInt: 0.9, warm: '#ffb35c', accent: '#8fd3ff', starOp: 1 },
  winter: { bg: '#0b1636', fog: '#1b2b58', fogNear: 22, fogFar: 58, hemiSky: '#9cc4ff', hemiGround: '#2c3760', hemiInt: 1.0, dirColor: '#d6e6ff', dirInt: 1.0, warm: '#ffc46b', accent: '#8fd3ff', starOp: 1 },
  brno: { bg: '#1a1130', fog: '#3a2148', fogNear: 24, fogFar: 58, hemiSky: '#ffb98a', hemiGround: '#3a2a44', hemiInt: 0.9, dirColor: '#ffd2a6', dirInt: 1.05, warm: '#ffb35c', accent: '#ff8fab', starOp: 0.35 },
  storm: { bg: '#1a2338', fog: '#33435e', fogNear: 20, fogFar: 52, hemiSky: '#8ea2c4', hemiGround: '#2f3c4a', hemiInt: 0.8, dirColor: '#b8c6de', dirInt: 0.75, warm: '#c7b98f', accent: '#7f9fc4', starOp: 0 },
  summer: { bg: '#e2a35a', fog: '#efc57c', fogNear: 30, fogFar: 82, hemiSky: '#fff0c0', hemiGround: '#6a8a3a', hemiInt: 1.18, dirColor: '#ffe6a0', dirInt: 1.35, warm: '#ffd166', accent: '#ffb347', starOp: 0 },
  haunted: { bg: '#120a26', fog: '#2a1640', fogNear: 20, fogFar: 52, hemiSky: '#9c7cff', hemiGround: '#1e3a34', hemiInt: 0.8, dirColor: '#b78cff', dirInt: 0.75, warm: '#8fe3a8', accent: '#b07dff', starOp: 0.5 },
  autumn: { bg: '#2a1626', fog: '#55301f', fogNear: 24, fogFar: 60, hemiSky: '#ffb070', hemiGround: '#4a2f22', hemiInt: 1.0, dirColor: '#ffbe78', dirInt: 1.15, warm: '#ff9a3c', accent: '#ffd166', starOp: 0.3 },
  christmas: { bg: '#0a1236', fog: '#1a2452', fogNear: 24, fogFar: 60, hemiSky: '#9ab8ff', hemiGround: '#2b3058', hemiInt: 0.95, dirColor: '#ffe1a8', dirInt: 0.95, warm: '#ffd166', accent: '#ff8fab', starOp: 1 },
};
const THEME_PAL = { winter: PALETTES.winter, brno: PALETTES.brno, summer: PALETTES.summer, haunted: PALETTES.haunted, autumn: PALETTES.autumn, christmas: PALETTES.christmas };
const curPal = { ...PALETTES.default };
const tmpC1 = new THREE.Color(), tmpC2 = new THREE.Color();
function lerpHex(cur, target, t) { tmpC1.set(cur); tmpC2.set(target); tmpC1.lerp(tmpC2, t); return `#${tmpC1.getHexString()}`; }

// ---------------------------------------------------------------------------
//  TEXTURES + MAT
// ---------------------------------------------------------------------------
const BAYER_M = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
function painterlyTexture(colors, size = 48, seed = 1, contrast = 1, repeat = null) {
  return pxTexture(size, size, (ctx, w, h) => {
    const r = rng(seed);
    const waves = [];
    for (let i = 0; i < 5; i++) waves.push({ f: 0.09 + r() * 0.16, px: r() * 6.3, py: r() * 6.3, amp: 0.25 + r() * 0.3 });
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let v = 0.5;
        for (const wv of waves) v += Math.sin(x * wv.f + wv.px) * Math.cos(y * wv.f * 1.15 + wv.py) * wv.amp * 0.33;
        v += (r() - 0.5) * 0.26 * contrast;
        const b = (BAYER_M[(y % 4) * 4 + (x % 4)] / 16 - 0.5) * 0.34;
        const t = clamp01(v + b);
        const idx = Math.min(colors.length - 1, Math.max(0, Math.floor(t * colors.length)));
        ctx.fillStyle = colors[idx];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }, repeat ? { repeat: [1, 1] } : {});
}
const TEX = {
  snowTop: () => painterlyTexture(['#c2d3ee', '#d3e1f7', '#e3edfb', '#f1f7ff', '#fbfdff'], 64, 7),
  grass: () => painterlyTexture(['#4a7838', '#5d8c3d', '#749f42', '#8cb24a', '#a7c455'], 64, 11),
  cobble: () => painterlyTexture(['#574f62', '#6a6075', '#7d7188', '#918397', '#a596a2'], 64, 23),
  haunted: () => painterlyTexture(['#1f1230', '#2b1a3f', '#37244e', '#3c4a48', '#495e54'], 64, 31),
  autumn: () => painterlyTexture(['#7a431d', '#8d4e22', '#a15a27', '#b4672d', '#c87834'], 64, 41),
  xmas: () => painterlyTexture(['#a7b9d8', '#bccbe5', '#d2ddf1', '#e9f0fb', '#f8fbff'], 64, 53),
  stone: () => painterlyTexture(['#596275', '#6e7789', '#838c9d', '#99a1b0'], 48, 71),
  wood: () => painterlyTexture(['#4b311c', '#5e3e24', '#734b2c', '#875a35'], 32, 79),
  rock: () => painterlyTexture(['#3c4356', '#4e566b', '#626b82', '#778098'], 48, 83),
  bark: () => painterlyTexture(['#35251a', '#463222', '#58402c', '#6a4e36'], 16, 89),
  leavesGreen: () => painterlyTexture(['#1c4430', '#2a5a3a', '#3b7544', '#529050'], 32, 97),
  leavesSnow: () => painterlyTexture(['#27413f', '#365654', '#4a6f68', '#dfeaf6'], 32, 101),
};
// dlaždicování (jemná textura místo velkých bloků)
function tile(name, rx, ry) {
  const t = tex(name);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  return t;
}
const _texCache = {};
function tex(name) { return _texCache[name] || (_texCache[name] = TEX[name]()); }
function stdMat(texture, color = 0xffffff, opts = {}) {
  return new THREE.MeshStandardMaterial({ map: texture || null, color, roughness: 0.9, metalness: 0.02, ...opts });
}

// ---------------------------------------------------------------------------
//  HEIGHT + COLLIDERS
// ---------------------------------------------------------------------------
const ROUTE_PTS = [[START_X - 12, 0], ...ZONES.map(zn => [zn.x, zn.z || 0]), [ZONES[ZONES.length - 1].x + 24, ZONES[ZONES.length - 1].z || 0]];
function routeZ(x) {
  if (x <= ROUTE_PTS[0][0]) return ROUTE_PTS[0][1];
  for (let i = 0; i < ROUTE_PTS.length - 1; i++) {
    const a = ROUTE_PTS[i], b = ROUTE_PTS[i + 1];
    if (x <= b[0]) { const u = (x - a[0]) / Math.max(1e-4, b[0] - a[0]); return a[1] + (b[1] - a[1]) * smooth01(u); }
  }
  return ROUTE_PTS[ROUTE_PTS.length - 1][1];
}
function terrainHeight(x, z) {
  const z0 = ZONES[0];
  const r = Math.hypot(x - z0.x, z - z0.z);
  let h = 0;
  const hillR = ISLAND_R * 1.3;
  if (r < hillR) h += MOUNTAIN_H * Math.max(0, 1 - r / hillR);
  const nearZone = ZONES.some(zn => Math.hypot(x - zn.x, z - zn.z) < (zn.theme === 'brno' ? 20.0 : 14.0));
  const rz = routeZ(x);
  if (!nearZone) {
    const off = Math.max(0, Math.abs(z - rz) - 3.2);
    h += Math.min(1, off / 4) * (Math.sin(x * 0.17) * 0.45 + Math.sin(x * 0.31 + 1) * 0.25 + Math.sin(z * 0.45 + x * 0.08) * 0.18);
  }
  const dzr = Math.abs(z - rz);
  if (dzr > 11) {
    const s = smooth01((dzr - 11) / 13);
    h += s * (4.2 + 2.0 * Math.sin(x * 0.11 + 0.6) + 1.3 * Math.sin(x * 0.23 + z * 0.09));
  }
  const Xend = ZONES[ZONES.length - 1].x + 12;
  if (x < -14) { const s = smooth01((-14 - x) / 16); h += s * (3.4 + 1.6 * Math.sin(z * 0.2)); }
  if (x > Xend) { const s = smooth01((x - Xend) / 16); h += s * (3.8 + 1.8 * Math.sin(z * 0.22 + 1)); }
  return h;
}
function groundY(x, z) { return terrainHeight(x, z); }
// kolize se středovými objekty (relativně k centru zóny): [dx, dz, poloměr]
const COLLIDERS = [
  [[0, -1.9, 0.8], [1.9, -3.0, 2.1], [-1.5, -1.25, 1.0]], // vrchol: rozcestník, rozhledna, mohyla
  [[0, -4.2, 3.1], [4.8, -1.6, 1.1]],                     // sál + lavička u zastávky
  [[1.2, -7.6, 1.35]],                                      // lavička v parku (hlouběji v parku)
  [[0, -4.2, 3.1], [2.85, -1.2, 0.7]],                    // strašidelný dům + sud
  [[0, -3.6, 3.0], [3.8, 2.0, 0.9]],                      // auto + táborák
  [[0, -3.4, 1.7]],                                       // vánoční stromek
];
function gateX(i) { return ZONES[i].x + GATE_OFFSET; }
function isAllowed(x, z, forMove = true) {
  if (x < START_X - 3.5 || x > ZONES[ZONES.length - 1].x + 12) return false;
  const halfW = (x > ZONES[1].x - 26 && x < ZONES[1].x + 26) ? 17.0 : 12.5;
  if (Math.abs(z - routeZ(x)) > halfW) return false;
  if (forMove) {
    for (let i = 0; i < ZONES.length - 1; i++) {
      if (state.progress <= i && x > gateX(i) - 0.7 && x < gateX(i) + 1.6) return false;
    }
  }
  for (let zi = 0; zi < ZONES.length; zi++) {
    const zn = ZONES[zi];
    for (const [dx, dz, r] of COLLIDERS[zi]) {
      if (Math.hypot(x - (zn.x + dx), z - (zn.z + dz)) < r) return false;
    }
  }
  for (let i = 0; i < OBSTACLES.length; i++) {
    const o = OBSTACLES[i];
    if (Math.abs(x - o[0]) < o[2] && Math.abs(z - o[1]) < o[2] && Math.hypot(x - o[0], z - o[1]) < o[2]) return false;
  }
  // moving traffic in Brno is solid too (cars, tram, pedestrians)
  const z1 = ZONES[1], tr = fx[z1.id] && fx[z1.id].traffic;
  if (tr) {
    for (const c of tr.cars) {
      if (Math.hypot(x - (z1.x + c.grp.position.x), z - (z1.z + c.grp.position.z)) < 1.5) return false;
    }
    if (tr.tram) {
      if (Math.hypot(x - (z1.x + tr.tram.position.x), z - (z1.z + tr.tram.position.z)) < 2.4) return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
//  WORLD
// ---------------------------------------------------------------------------
const world = new THREE.Group();
scene.add(world);
const fx = {}; // animované prvky podle témat
const gates = [];
const ZBASE = []; // základní výška zóny (u hory vrchol)

// --- kolize kamery (budovy a velké objekty, do kterých by kamera vjela) ------
const camBlockers = []; // AABB {x0,x1,y0,y1,z0,z1} ve světových souřadnicích
const _cb3 = new THREE.Box3();
function addCamBlockersFrom(group, opts = {}) {
  const minH = opts.minH ?? 2.2;
  const minFoot = opts.minFoot ?? 1.4;
  group.updateMatrixWorld(true);
  group.traverse(o => {
    if (!o.isMesh || Array.isArray(o.material)) return;
    const m = o.material;
    if (!m || m.transparent || (m.alphaTest || 0) > 0) return;
    if (!o.geometry || !o.geometry.boundingBox) o.geometry.computeBoundingBox();
    _cb3.setFromObject(o);
    const h = _cb3.max.y - _cb3.min.y;
    const w = _cb3.max.x - _cb3.min.x, d = _cb3.max.z - _cb3.min.z;
    if (h < minH || (w < minFoot && d < minFoot)) return;
    camBlockers.push({ x0: _cb3.min.x, x1: _cb3.max.x, y0: _cb3.min.y, y1: _cb3.max.y, z0: _cb3.min.z, z1: _cb3.max.z });
  });
}

function mergeStatic(group, parent) {
  group.updateMatrixWorld(true);
  const buckets = new Map();
  const sources = [];
  group.traverse(o => {
    if (!o.isMesh || Array.isArray(o.material) || o.userData.noMerge) return;
    const src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    src.applyMatrix4(o.matrixWorld);
    let arr = buckets.get(o.material);
    if (!arr) { arr = []; buckets.set(o.material, arr); }
    arr.push(src);
    sources.push(o);
  });
  for (const [mat, geos] of buckets) {
    let total = 0;
    for (const g of geos) total += g.attributes.position.count;
    const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), uv = new Float32Array(total * 2);
    let off = 0;
    for (const g of geos) {
      const n = g.attributes.position.count;
      pos.set(g.attributes.position.array, off * 3);
      if (g.attributes.normal) nor.set(g.attributes.normal.array, off * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, off * 2);
      off += n; g.dispose();
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    parent.add(mesh);
  }
  for (const o of sources) if (o.parent) o.parent.remove(o);
}

function buildGround(zone, idx) {
  const g = new THREE.Group();
  world.add(g);
  return g;
}

function buildTerrain() {
  const X0 = -42, X1 = ZONES[ZONES.length - 1].x + 42;
  const W = X1 - X0, D = 76;
  const sx = 200, sz = 56;
  const geo = new THREE.PlaneGeometry(W, D, sx, sz);
  geo.rotateX(-Math.PI / 2);
  geo.translate((X0 + X1) / 2, 0, 0);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const BIOME = {
    winter: [0xdfe9ff, 0xc2d5f2, 0xeef4ff],
    brno: [0x7c7688, 0x6c6679, 0x8a8296],
    summer: [0x5f9040, 0x7aac4c, 0xb7b95c],
    haunted: [0x3a2c54, 0x4a3a62, 0x35443e],
    autumn: [0xa0622c, 0xc07a36, 0x7f4a21],
    christmas: [0xd2dff5, 0xeaf2fc, 0xbccdea],
  };
  const tmp = new THREE.Color();
  const accent = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, terrainHeight(x, z));
    // barva podle nejbližšího biotu (plynulé přechody)
    let wsum = 0;
    let r = 0, g = 0, b = 0;
    for (let zi = 0; zi < ZONES.length; zi++) {
      const zn = ZONES[zi];
      const d = Math.hypot((x - zn.x) * 0.55, (z - zn.z) * 0.35);
      const w = Math.exp(-d * d / 140);
      const pal = BIOME[zn.theme];
      const mixk = clamp01(0.5 + 0.5 * Math.sin(x * 0.9 + z * 1.3 + zi * 2.1));
      tmp.setHex(pal[0]).lerp(accent.setHex(pal[1]), mixk);
      // místy světlejší/tmavší skvrny
      const shade = 0.9 + 0.12 * Math.sin(x * 1.7) * Math.cos(z * 1.4 + zi) + 0.05 * Math.sin(x * 4.1 + z * 2.7);
      r += tmp.r * w * shade; g += tmp.g * w * shade; b += tmp.b * w * shade;
      wsum += w;
    }
    colors[i * 3] = r / wsum; colors[i * 3 + 1] = g / wsum; colors[i * 3 + 2] = b / wsum;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const detail = painterlyTexture(['#ffffff', '#f0f0f0', '#dedede', '#fafafa', '#e8e8e8'], 48, 999);
  detail.wrapS = detail.wrapT = THREE.RepeatWrapping;
  detail.repeat.set(30, 12);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: detail, roughness: 1, metalness: 0 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  world.add(mesh);
}

function buildPaths() {
  // jen občasné lucerny podél křivé stezky (žádná dlažba ani obdélníky)
  const pg = new THREE.Group();
  const last = ZONES[ZONES.length - 1].x + 8;
  let i = 0;
  for (let x = START_X + 4; x < last; x += 23) {
    if (ZONES.some(zn => Math.abs(x - zn.x) < 8)) continue;
    if (Math.abs(x - ZONES[0].x) < 17 || Math.abs(x - ZONES[4].x) < 17) continue;
    const side = i % 2 === 0 ? 1 : -1;
    const z = routeZ(x) + side * 3.0;
    addLantern(pg, x, z, side > 0 ? '#ffd98a' : '#ffc46b', terrainHeight(x, z) - 0.05, 0.9);
    i++;
  }
  world.add(pg);
  mergeStatic(pg, world);
}

// --- dekorace ---------------------------------------------------------------
function addLantern(g, x, z, color = '#ffc46b', y = 0, scale = 1) {
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08 * scale, 0.11 * scale, 2.2 * scale, 6), stdMat(tex('wood'), 0x5a4030));
  post.position.set(x, y + 1.1 * scale, z); post.castShadow = true; g.add(post);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.42 * scale, 0.46 * scale, 0.42 * scale), new THREE.MeshStandardMaterial({ color: 0x242b44, emissive: new THREE.Color(color), emissiveIntensity: 1.5, roughness: 0.6 }));
  lamp.position.set(x, y + 2.35 * scale, z); g.add(lamp);
  const glow = makeGlowSprite(color, 2.4 * scale);
  glow.position.set(x, y + 2.35 * scale, z); g.add(glow);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.34 * scale, 0.28 * scale, 4), stdMat(null, 0x2a2f45));
  cap.position.set(x, y + 2.72 * scale, z); cap.rotation.y = Math.PI / 4; g.add(cap);
  addObst(x, z, 0.28 * scale);
}
function addRock(g, x, z, s = 1, y = 0) {
  addObst(x, z, 0.5 * s);
  const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.6 * s, 0), stdMat(tex('rock'), 0x9aa2b8));
  m.position.set(x, y + 0.35 * s, z); m.rotation.set(Math.random(), Math.random(), Math.random());
  m.castShadow = true; g.add(m);
}
function addSignpost(g, x, z, y = 0, scale = 1) {
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09 * scale, 0.12 * scale, 2.3 * scale, 6), stdMat(tex('wood'), 0x8b5a2b));
  post.position.set(x, y + 1.15 * scale, z); post.castShadow = true; g.add(post);
  for (let i = 0; i < 2; i++) {
    // prkenná šipka (tvar) — žádný text
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.7 * scale, 0.4 * scale, 0.12 * scale), stdMat(tex('wood'), 0xa9713a));
    board.position.set(x + (i ? -0.35 : 0.35) * scale, y + (1.95 - i * 0.52) * scale, z + 0.08);
    board.rotation.y = i ? 0.15 : -0.15; board.castShadow = true; g.add(board);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.26 * scale, 0.32 * scale, 4), stdMat(tex('wood'), 0xa9713a));
    tip.rotation.z = i ? (Math.PI / 2) : (-Math.PI / 2);
    tip.rotation.y = Math.PI / 4;
    tip.position.set(x + (i ? -1.35 : 1.35) * scale, y + (1.95 - i * 0.52) * scale, z + 0.08);
    g.add(tip);
  }
  const snow = new THREE.Mesh(new THREE.ConeGeometry(0.24 * scale, 0.28 * scale, 6), stdMat(null, 0xf4f9ff));
  snow.position.set(x, y + 2.45 * scale, z); g.add(snow);
  addObst(x, z, 0.4 * scale);
}
function addBench(g, x, z, y = 0, rot = 0) {
  const b = new THREE.Group();
  const woodMat = stdMat(tex('wood'), 0xc08a4a);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.18, 0.8), woodMat); seat.position.y = 0.95; seat.castShadow = true; b.add(seat);
  for (let i = 0; i < 2; i++) {
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.26, 0.12), woodMat); back.position.set(0, 1.3 + i * 0.36, -0.36); b.add(back);
  }
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.95, 0.7), woodMat); leg.position.set(s * 1.05, 0.48, 0); b.add(leg);
  }
  b.position.set(x, y, z); b.rotation.y = rot; g.add(b);
  addObst(x, z, 1.25);
}


// --- pixel-art stromy a květiny jako sprity (malířský HD-2D styl) -----------
const treeTexCache = {};
function treeTexture(kind) {
  if (treeTexCache[kind]) return treeTexCache[kind];
  const W = 64, H = 100;
  const P = {
    pineSnow: ['#0d2a28', '#1a4039', '#2a5a4c', '#3f7562', '#5e927a', '#e9f3ff'],
    pineGreen: ['#0c2c1f', '#184a30', '#286b40', '#3d8a50', '#5aa866', '#e9f3ff'],
    pineDark: ['#0e1c1a', '#182e29', '#26443b', '#376052', '#4c7a68', '#e9f3ff'],
    leafGreen: ['#173d26', '#245834', '#357343', '#4c9152', '#6db062', '#98c97e'],
    leafAutumn: ['#5c2712', '#833a16', '#ad521d', '#d47a2a', '#eda146', '#f6cf78'],
  }[kind] || ['#173d26', '#245834', '#357343', '#4c9152', '#6db062', '#98c97e'];
  const leafy = kind === 'leafGreen' || kind === 'leafAutumn';
  const tex = pxTexture(W, H, (ctx) => {
    ctx.clearRect(0, 0, W, H);
    const r = rng(400 + kind.length * 53 + (leafy ? 7 : 0));
    const set = (x, y, c) => { if (x >= 0 && x < W && y >= 0 && y < H) { ctx.fillStyle = c; ctx.fillRect(x | 0, y | 0, 1, 1); } };
    // ---------- kolizní/obrysová maska koruny ----------
    const mask = (x, y) => {
      if (leafy) {
        return Math.hypot(x - 32, y - 30) < 20 ||
               Math.hypot(x - 18, y - 42) < 14 ||
               Math.hypot(x - 46, y - 41) < 14 ||
               Math.hypot(x - 24, y - 55) < 13 ||
               Math.hypot(x - 41, y - 56) < 13 ||
               Math.hypot(x - 32, y - 46) < 16;
      }
      // smrk: tři patra + zaoblené okraje
      if (y < 10 || y > 82) return false;
      if (y <= 40) return Math.abs(x - 32) < ((y - 10) / 30) * 19;
      if (y <= 62) return Math.abs(x - 32) < ((y - 28) / 34) * 16;
      return Math.abs(x - 32) < ((y - 48) / 34) * 12;
    };
    // ---------- kmen (odspodu přes kořeny až do koruny) ----------
    const trunkTop = leafy ? 46 : 52;
    for (let y = trunkTop; y < H - 1; y++) {
      const t = (y - trunkTop) / (H - 1 - trunkTop);
      const half = 2.15 + t * 2.4;             // rozšiřující se kmen dolů
      const cx = 32 + Math.sin(t * 2.2) * 0.7; // mírné zvlnění
      for (let x = Math.floor(cx - half - 2); x <= Math.ceil(cx + half) + 2; x++) {
        const d = Math.abs(x - cx);
        if (d > half) continue;
        // kořeny do stran u země
        const root = y > H - 10 && d > half - 0.8 - (y - (H - 10)) * 0.32;
        if (root && Math.abs(x - cx) > half + 1.5) continue;
        let c;
        const edge = d > half - 1.1;
        if (edge) c = '#2e1d12';
        else {
          const grain = Math.sin(y * 0.7 + x * 1.9) * 0.5 + (r() - 0.5) * 0.7;
          c = grain > 0.35 ? '#5c3d26' : grain > -0.25 ? '#4a3020' : '#382416';
          if (x < cx - half * 0.35) c = grain > 0.2 ? '#6b4a2e' : '#53351f'; // světlo zleva
        }
        set(x, y, c);
      }
    }
    // ---------- větve propojující kmen s korunou ----------
    const branch = (x0, y0, x1, y1, w0 = 2.2, w1 = 1.0) => {
      const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5);
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u;
        const w = w0 + (w1 - w0) * u;
        for (let dy = -w; dy <= w; dy++) for (let dx = -w; dx <= w; dx++) {
          if (Math.hypot(dx, dy) <= w) set(x + dx, y + dy, (dx + dy + i) % 3 === 0 ? '#382416' : '#4c3220');
        }
      }
    };
    if (leafy) {
      branch(32, 52, 20, 43, 2.4, 1.0);
      branch(32, 50, 45, 41, 2.4, 1.0);
      branch(32, 48, 30, 34, 2.0, 0.9);
      branch(24, 47, 16, 38, 1.4, 0.6);
      branch(41, 45, 49, 36, 1.4, 0.6);
    } else {
      branch(32, 60, 15, 67, 1.8, 0.7);
      branch(32, 66, 49, 73, 1.8, 0.7);
    }
    // ---------- koruna ----------
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!mask(x, y)) continue;
      const nx = (x - 32) / 32, ny = (y - (leafy ? 42 : 44)) / 44;
      // světlo shora-vlevo + clumping šumu
      let v = 0.5 + (nx * -0.35 + ny * -0.55) + Math.sin(x * 0.42 + y * 0.31) * 0.08;
      const clump = Math.sin(x * 0.55 + Math.sin(y * 0.3) * 2.0) * Math.cos(y * 0.47 + Math.sin(x * 0.25)) * 0.18;
      v += clump + (r() - 0.5) * 0.42;
      if (leafy) {
        // obláčkové shluky listí: víc světla nahoře na každém shluku
        const d1 = Math.hypot(x - 32, y - 30) - 20;
        const d2 = Math.hypot(x - 18, y - 42) - 14;
        const d3 = Math.hypot(x - 46, y - 41) - 14;
        const d4 = Math.hypot(x - 24, y - 55) - 13;
        const d5 = Math.hypot(x - 41, y - 56) - 13;
        const rim = Math.max(d1, d2, d3, d4, d5);
        if (rim > -2.2) v -= 0.28; // tmavší okraj shluků
        v += (y < 38 ? 0.16 : 0) - (y > 58 ? 0.18 : 0);
      } else {
        // smrkové větvičky: šikmé prameny a tmavé spodní stínování
        v += Math.sin((x * 0.9 + y * 0.45)) * 0.11;
        if (y > 40) v -= 0.08;
      }
      const b = (BAYER_M[(y % 4) * 4 + (x % 4)] / 16 - 0.5) * 0.55;
      const idx = clamp(Math.floor(clamp01(v + b) * (P.length - 1)), 0, P.length - 1);
      let c = P[idx];
      if (!leafy) {
        // jemné zvýraznění špiček větviček
        if (idx >= 3 && (x + y) % 5 === 0) c = P[Math.min(P.length - 1, idx + 1)];
      } else if (idx >= 3 && r() > 0.86) {
        c = P[Math.min(P.length - 2, idx + 1)];
      }
      set(x, y, c);
    }
    // ---------- sníh na smrku (na horních stranách pater) ----------
    if (kind === 'pineSnow') {
      const isSnow = (x, y) => {
        if (!mask(x, y)) return false;
        if (y < 9) return false;
        // sníh drží na vrcholcích: když nad místem pár pixelů není koruna
        let exposed = true;
        for (let k = 1; k <= 5; k++) if (mask(x, y - k)) { exposed = false; break; }
        if (exposed) return true;
        // a na špičkách pater
        const tierEdge = y < 42 ? Math.abs(x - 32) < 18 : y < 64 ? Math.abs(x - 32) < 15 : Math.abs(x - 32) < 11;
        return (y === 11 || y === 31 || y === 49 || y === 63) && tierEdge && r() > 0.45;
      };
      for (let y = 8; y < 70; y++) for (let x = 0; x < W; x++) {
        if (isSnow(x, y)) set(x, y, r() > 0.45 ? '#f6fbff' : '#dbe9fa');
      }
      // měkčí stín pod sněhem
      for (let y = 9; y < 70; y++) for (let x = 0; x < W; x++) {
        if (mask(x, y) && isSnow(x, y - 2) && !isSnow(x, y)) set(x, y, P[1]);
      }
    }
    // ---------- world-space měkký stín kmene u země ----------
    for (let x = 26; x <= 38; x++) {
      if (Math.abs(x - 32) < 4.5) { ctx.fillStyle = 'rgba(10,14,10,0.55)'; ctx.fillRect(x, H - 2, 1, 2); }
    }
  });
  tex.needsUpdate = true;
  treeTexCache[kind] = tex;
  return tex;
}

function makeSpriteTex(tex) {
  return new THREE.SpriteMaterial({ map: tex, transparent: false, alphaTest: 0.45, depthWrite: true });
}
const OBSTACLES = [];
let obstOff = null;
function addObst(x, z, r) { if (obstOff) OBSTACLES.push([obstOff.x + x, obstOff.z + z, r]); }
function addPine(g, x, z, s = 1, snowy = true, y = 0, kind = null) {
  addObst(x, z, Math.max(0.35, 0.48 * s * ((kind || '').startsWith('leaf') ? 1.1 : 1.0)));
  const k = kind || (snowy ? 'pineSnow' : 'pineGreen');
  const mat = makeSpriteTex(treeTexture(k));
  const sp = new THREE.Sprite(mat);
  const h = 4.4 * s * (k.startsWith('leaf') ? 1.12 : 1.0);
  const w = 3.0 * s * (k.startsWith('leaf') ? 1.05 : 1.0);
  sp.scale.set(w, h, 1);
  sp.position.set(x, y + h / 2 - 0.05, z);
  g.add(sp);
}
const tuftTexCache = {};
function tuftTexture(kind) {
  if (tuftTexCache[kind]) return tuftTexCache[kind];
  const col = { green: ['#3f7335', '#5f963f', '#86b54c'], autumn: ['#8a4f22', '#b86e2c', '#d99a45'], snow: ['#4a776e', '#7da39a', '#e8f2ff'] }[kind] || ['#3f7335', '#5f963f', '#86b54c'];
  const tex = pxTexture(16, 14, (ctx) => {
    ctx.clearRect(0, 0, 16, 14);
    const r = rng(kind.length * 91 + 7);
    for (let i = 0; i < 26; i++) {
      const x = 2 + (r() * 12) | 0, h = 3 + (r() * 9) | 0;
      ctx.fillStyle = col[(r() * col.length) | 0];
      ctx.fillRect(x, 13 - h, 1, h);
    }
  });
  tuftTexCache[kind] = tex;
  return tex;
}
const flowerTexCache = {};
function flowerTexture(kind) {
  if (flowerTexCache[kind]) return flowerTexCache[kind];
  const pal = {
    purple: ['#b78cff', '#d6b8ff', '#8f6bd6', '#ffe27a'],
    yellow: ['#ffd166', '#ffe9a6', '#e8a93a', '#b86e1c'],
    pink: ['#ff9fb8', '#ffd1de', '#e06a8a', '#ffe27a'],
    white: ['#ffffff', '#e8eefc', '#c8d3ea', '#ffe27a'],
  }[kind] || ['#b78cff', '#d6b8ff', '#8f6bd6', '#ffe27a'];
  const tex = pxTexture(16, 24, (ctx) => {
    ctx.clearRect(0, 0, 16, 24);
    ctx.fillStyle = '#3f7335'; ctx.fillRect(7, 12, 2, 12);
    ctx.fillStyle = '#5f963f'; ctx.fillRect(5, 15, 2, 2); ctx.fillRect(9, 17, 2, 2);
    // okvětní plátky
    const petals = [[8, 4], [4, 6], [12, 6], [5, 10], [11, 10], [8, 11]];
    petals.forEach(([x, y], i) => {
      ctx.fillStyle = pal[i % 3];
      ctx.fillRect(x - 2, y - 2, 4, 4);
    });
    ctx.fillStyle = pal[3]; ctx.fillRect(7, 6, 2, 2);
  });
  flowerTexCache[kind] = tex;
  return tex;
}
function addGrassTufts(g, count, seed, kind, area = 9.2) {
  const r = rng(seed);
  const mat = new THREE.SpriteMaterial({ map: tuftTexture(kind), transparent: false, alphaTest: 0.4, depthWrite: true });
  for (let i = 0; i < count; i++) {
    const a = r() * Math.PI * 2, rad = 2.6 + r() * (area - 2.6);
    const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    if (Math.abs(z) < 2.3) continue;
    const sp = new THREE.Sprite(mat);
    const s = 0.5 + r() * 0.5;
    sp.scale.set(1.0 * s, 0.9 * s, 1);
    sp.position.set(x, 0.42 * s, z);
    g.add(sp);
  }
}

// --- středové objekty podle zón ---------------------------------------------
function buildCenterpiece(zone, idx, root) {
  const g = new THREE.Group();
  g.position.set(zone.x, 0, zone.z);
  root.add(g);
  const t = zone.theme;
  fx[zone.id] = {};

  if (t === 'winter') {
    // vrchol Velkého Javorníku — vše posazené přesně na terén (žádné levitování)
    const gy = (lx, lz) => terrainHeight(zone.x + lx, zone.z + lz);
    const postMat = stdMat(tex('wood'), 0x7a4e28);
    const b0 = gy(0, -1.9);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.17, 3.0, 8), postMat);
    post.position.set(0, b0 + 1.5, -1.9); post.castShadow = true; g.add(post);
    const postCap = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.25, 6), stdMat(null, 0xf4f9ff));
    postCap.position.set(0, b0 + 3.12, -1.9); g.add(postCap);
    const boardTex = (txt, sub) => pxTexture(112, 26, (ctx) => {
      ctx.fillStyle = '#9a6634'; ctx.fillRect(0, 0, 112, 26);
      ctx.fillStyle = '#7f5229'; for (let i = 0; i < 4; i++) ctx.fillRect(0, 6 + i * 6, 112, 1);
      ctx.fillStyle = '#5c3a1c'; ctx.fillRect(0, 0, 112, 2); ctx.fillRect(0, 24, 112, 2);
      ctx.fillStyle = '#fff4d8'; ctx.font = 'bold 13px "Pixelify Sans", monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(txt, 56, sub ? 10 : 13);
      if (sub) { ctx.font = '9px "Pixelify Sans", monospace'; ctx.fillStyle = '#ffe0a0'; ctx.fillText(sub, 56, 20); }
    });
    const boards = [
      { txt: 'Velký Javorník', sub: '918 m n. m.', w: 2.5, x: 0.15, y: 2.55, rot: -0.1 },
      { txt: '← Lichnov', sub: '5 km', w: 2.0, x: -0.2, y: 1.95, rot: 0.14 },
      { txt: 'Brno →', sub: 'naše cesta', w: 1.8, x: 0.25, y: 1.35, rot: -0.08 },
    ];
    for (const bd of boards) {
      const board = new THREE.Mesh(new THREE.BoxGeometry(bd.w, 0.52, 0.1), stdMat(null, 0x8b5a2b));
      board.position.set(bd.x, b0 + bd.y, -1.74); board.rotation.y = bd.rot; board.castShadow = true; g.add(board);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(bd.w - 0.06, 0.46), new THREE.MeshBasicMaterial({ map: boardTex(bd.txt, bd.sub) }));
      face.position.set(bd.x, b0 + bd.y, -1.68); face.rotation.y = bd.rot; g.add(face);
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.34, 4), stdMat(null, 0x9a6634));
      arrow.rotation.z = Math.PI / 2; arrow.rotation.y = Math.PI / 4 + bd.rot;
      arrow.position.set(bd.x + bd.w / 2 + 0.14, b0 + bd.y, -1.74); g.add(arrow);
    }
    // dřevěná rozhledna
    const tower = new THREE.Group();
    const woodT = stdMat(tex('wood'), 0x8b5a2b);
    for (const [lx, lz] of [[-0.95, -0.95], [0.95, -0.95], [-0.95, 0.95], [0.95, 0.95]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 4.0, 0.22), woodT);
      leg.position.set(lx, 2.0, lz); leg.castShadow = true; tower.add(leg);
    }
    for (let lvl = 0; lvl < 3; lvl++) {
      const y = 0.8 + lvl * 1.1;
      for (const [sx, sz, w, d] of [[0, 0.95, 2.0, 0.1], [0, -0.95, 2.0, 0.1], [0.95, 0, 0.1, 2.0], [-0.95, 0, 0.1, 2.0]]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, d), woodT);
        rail.position.set(sx, y, sz); tower.add(rail);
      }
    }
    for (const s of [-1, 1]) {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.6, 0.1), woodT);
      brace.position.set(0, 1.2, s * 0.95); brace.rotation.z = s * 0.5; tower.add(brace);
    }
    const plat = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.22, 2.7), woodT); plat.position.y = 4.0; plat.castShadow = true; tower.add(plat);
    for (const [sx, sz, w, d] of [[0, 1.28, 2.6, 0.1], [0, -1.28, 2.6, 0.1], [1.28, 0, 0.1, 2.6], [-1.28, 0, 0.1, 2.6]]) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), woodT); r.position.set(sx, 4.85, sz); tower.add(r);
    }
    for (const [px, pz] of [[-1.25, -1.25], [1.25, -1.25], [-1.25, 1.25], [1.25, 1.25]]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.85, 0.12), woodT); p.position.set(px, 4.5, pz); tower.add(p);
    }
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.25, 1.35, 4), stdMat(null, 0x6b3f24));
    roof.position.y = 5.62; roof.rotation.y = Math.PI / 4; roof.castShadow = true; tower.add(roof);
    const roofSnow = new THREE.Mesh(new THREE.ConeGeometry(2.28, 0.5, 4), stdMat(null, 0xf4f9ff));
    roofSnow.position.y = 6.08; roofSnow.rotation.y = Math.PI / 4; tower.add(roofSnow);
    const ladder = new THREE.Mesh(new THREE.BoxGeometry(0.45, 3.9, 0.08), woodT); ladder.position.set(0.55, 1.95, 1.24); ladder.rotation.z = 0.06; tower.add(ladder);
    for (let r = 0; r < 7; r++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.07, 0.16), woodT); step.position.set(0.55 - r * 0.02, 0.5 + r * 0.5, 1.3); tower.add(step);
    }
    const towerGlow = makeGlowSprite('#ffd98a', 2.2, 0.22); towerGlow.position.set(0, 4.6, 0); tower.add(towerGlow);
    tower.position.set(1.9, gy(1.9, -3.0), -3.0); tower.rotation.y = -0.35; g.add(tower);
    // kamenná mohyla
    const cb = gy(-1.5, -1.25);
    for (let i = 0; i < 6; i++) {
      const rk = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3 - i * 0.03, 0), stdMat(tex('rock'), 0xcfd8ea));
      rk.position.set(-1.5 + (i % 2) * 0.12, cb + 0.14 + i * 0.21, -1.25 + (i % 3 - 1) * 0.1);
      rk.rotation.set(i, i * 1.3, i * 0.7); rk.castShadow = true; g.add(rk);
    }
    // skály se sněhovými čepicemi — každá na svém místě terénu
    for (const [rx, rz, rs] of [[-2.2, 0.4, 0.9], [2.5, 0.8, 0.8], [-1.0, 1.5, 0.65], [1.0, 1.7, 0.7]]) {
      const rb = gy(rx, rz);
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.55 * rs, 0), stdMat(tex('rock'), 0xc6d0e4));
      rock.position.set(rx, rb + 0.22 * rs, rz); rock.rotation.set(rx, rz, 0.4); rock.castShadow = true; g.add(rock);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.48 * rs, 7, 4), stdMat(null, 0xf4f9ff));
      cap.scale.set(1.0, 0.4, 1.0); cap.position.set(rx, rb + 0.42 * rs, rz); g.add(cap);
    }
    const sb = gy(-0.5, 0.3);
    const snowM = new THREE.Mesh(new THREE.SphereGeometry(0.85, 8, 6), stdMat(null, 0xf4f9ff));
    snowM.scale.set(1.5, 0.36, 1.1); snowM.position.set(-0.5, sb + 0.14, 0.3); g.add(snowM);
    // jemný hvězdný prach nad vrcholem
    fx[zone.id].topGlow = makeGlowSprite('#dcecff', 1.8, 0.26);
    fx[zone.id].topGlow.position.set(0, gy(0, 0) + 4.4, -2.2); g.add(fx[zone.id].topGlow);
  } else if (t === 'brno') {
    const hall = new THREE.Mesh(new THREE.BoxGeometry(5.2, 4.6, 2.6), stdMat(tex('stone'), 0x8a7f8f));
    hall.position.set(0, 2.3, -4.2); hall.castShadow = true; g.add(hall);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.9, 1.7, 4), stdMat(null, 0x4a3a5c));
    roof.position.set(0, 5.25, -4.2); roof.rotation.y = Math.PI / 4; g.add(roof);
    const wins = [];
    for (let i = -1; i <= 1; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x3a3148 });
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.1), mat);
      win.position.set(i * 1.4, 3.0, -2.86); g.add(win); wins.push(mat);
    }
    const door = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.7), new THREE.MeshBasicMaterial({ color: 0x241a2c }));
    door.position.set(0, 1.35, -2.86); g.add(door);
    // světla kolem marquee (bez textu)
    const marqueeTex = pxTexture(176, 32, (ctx) => {
      ctx.fillStyle = '#241830'; ctx.fillRect(0, 0, 176, 32);
      ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2; ctx.strokeRect(2, 2, 172, 28);
      ctx.fillStyle = '#fff4d8'; ctx.font = 'bold 17px "Pixelify Sans", monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('Gymnasia Cantant', 88, 17);
      ctx.fillStyle = '#ffd166'; for (let i = 0; i < 8; i++) { ctx.fillRect(8 + i * 21, 4, 4, 3); ctx.fillRect(8 + i * 21, 25, 4, 3); }
    });
    const marqueeMat = new THREE.MeshBasicMaterial({ map: marqueeTex, color: 0xffffff });
    const marquee = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 0.8), marqueeMat);
    marquee.position.set(0, 4.55, -2.84); g.add(marquee);
    const bulbs = [];
    for (let i = 0; i < 9; i++) {
      const bm = new THREE.MeshBasicMaterial({ color: 0x6b5a4a });
      const b = new THREE.Mesh(new THREE.CircleGeometry(0.13, 8), bm);
      b.position.set(-2.0 + i * 0.5, 4.55, -2.80); g.add(b); bulbs.push(bm);
    }
    const step = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.3, 0.9), stdMat(tex('stone'), 0x9a8f9f));
    step.position.set(0, 0.15, -2.3); g.add(step);
    const glow = makeGlowSprite('#ffb35c', 7, 0.35); glow.position.set(0, 2.8, -2.4); g.add(glow);
    const spotA = makeGlowSprite('#ffe9a6', 5, 0); spotA.position.set(-1.6, 2.2, -2.2); g.add(spotA);
    const spotB = makeGlowSprite('#ffd1de', 5, 0); spotB.position.set(1.6, 2.2, -2.2); g.add(spotB);
    // stage pódium před halou
    const stage = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.25, 1.6), stdMat(tex('wood'), 0x9a6a3c));
    stage.position.set(0, 0.12, -1.0); g.add(stage);
    fx[zone.id] = { wins, marqueeMat, bulbs, glow, spotA, spotB, stage };
  } else if (t === 'summer') {
    addBench(g, 1.2, -7.6, 0, 0);
    const heart = makeGlowSprite('#ff8fab', 1.3, 0.5); heart.position.set(1.2, 2.05, -7.4); g.add(heart);
    // louka: pixel-art květiny (fialové, žluté, růžové, bílé) — kvetou během vzpomínky
    const bloom = new THREE.Group();
    const r = rng(777);
    const flowerKinds = ['purple', 'purple', 'yellow', 'yellow', 'pink', 'white', 'purple', 'yellow'];
    const flowerMats = {};
    const flowers = [];
    for (let i = 0; i < 84; i++) {
      const x = -8.5 + r() * 17, z = -8.5 + r() * 17;
      if (Math.hypot(x, z + 3.4) < 2.4 || Math.abs(z) < 2.3) continue;
      if (Math.hypot(x, z) > 9.6) continue;
      if (x < -1.5 && r() < 0.6) continue; // v bouřkové části kvete méně
      const kind = flowerKinds[(r() * flowerKinds.length) | 0];
      if (!flowerMats[kind]) flowerMats[kind] = new THREE.SpriteMaterial({ map: flowerTexture(kind), transparent: false, alphaTest: 0.4, depthWrite: true });
      const sp = new THREE.Sprite(flowerMats[kind]);
      const b = 0.7 + r() * 0.7;
      sp.userData.base = [0.9 * b, 1.35 * b];
      sp.scale.set(sp.userData.base[0] * 0.16, sp.userData.base[1] * 0.16, 1);
      sp.position.set(x, 0.68 * b, z);
      sp.userData.noMerge = true;
      bloom.add(sp); flowers.push(sp);
    }
    g.add(bloom);
    // bouřkový mrak nad levou polovinou zóny
    const cloud = new THREE.Group();
    const cloudMat = new THREE.MeshStandardMaterial({ color: 0x42506e, roughness: 1, transparent: true, opacity: 0.95 });
    for (let i = 0; i < 5; i++) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(1.2 + r() * 0.6, 7, 5), cloudMat);
      puff.position.set(-7.5 + (i - 2) * 1.1, 7.0 + (i % 2) * 0.5, -4 + (i % 3) * 0.5); cloud.add(puff);
    }
    g.add(cloud);
    // duha (objeví se po bouřce)
    const rainbowTex = pxTexture(64, 32, (ctx) => {
      const cols = ['#ff6b7a', '#ffb347', '#ffd166', '#8fe3a8', '#8fd3ff', '#b78cff'];
      ctx.clearRect(0, 0, 64, 32);
      for (let i = 0; i < cols.length; i++) {
        ctx.strokeStyle = cols[i]; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(32, 32, 28 - i * 4, Math.PI, 2 * Math.PI); ctx.stroke();
      }
    });
    const rainbow = new THREE.Mesh(new THREE.PlaneGeometry(9, 4.5), new THREE.MeshBasicMaterial({ map: rainbowTex, transparent: true, opacity: 0, depthWrite: false }));
    rainbow.position.set(-9.5, 6.2, -19.5); g.add(rainbow);
    // sluneční záře
    const sun = makeGlowSprite('#fff0b0', 9, 0); sun.position.set(-12.0, 8.5, -22.0); g.add(sun);
    // smutné obláčky (období odloučení)
    const sadTex = pxTexture(32, 24, (ctx) => {
      ctx.clearRect(0, 0, 32, 24);
      ctx.fillStyle = '#8c96b2'; ctx.fillRect(5, 5, 22, 9); ctx.fillRect(9, 2, 14, 12); ctx.fillRect(3, 8, 26, 6);
      ctx.fillStyle = '#bcc6dd'; ctx.fillRect(8, 4, 10, 4); ctx.fillRect(6, 7, 6, 2);
      ctx.fillStyle = '#63b8ff'; ctx.fillRect(8, 16, 2, 6); ctx.fillRect(15, 17, 2, 5); ctx.fillRect(22, 16, 2, 6);
    });
    const mSad = () => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: sadTex, transparent: true, opacity: 0.9, depthWrite: false }));
      sp.scale.set(2.3, 1.75, 1); sp.visible = false; g.add(sp); return sp;
    };
    const sadA = mSad(), sadB = mSad();
    // papírové letadélko (zpráva)
    const planeTex = pxTexture(24, 16, (ctx) => {
      ctx.clearRect(0, 0, 24, 16);
      ctx.fillStyle = '#f7f3e8'; ctx.fillRect(2, 7, 20, 3); ctx.fillRect(8, 3, 8, 5); ctx.fillRect(10, 10, 6, 4);
      ctx.fillStyle = '#cfc8b8'; ctx.fillRect(4, 9, 16, 1); ctx.fillStyle = '#b06a6a'; ctx.fillRect(9, 4, 5, 1);
    });
    const paperPlane = new THREE.Sprite(new THREE.SpriteMaterial({ map: planeTex, transparent: true, depthWrite: false }));
    paperPlane.scale.set(1.2, 0.8, 1); paperPlane.visible = false; g.add(paperPlane);
    fx[zone.id] = { heart, flowers, cloud, cloudMat, rainbow, sun, sadA, sadB, paperPlane };
  } else if (t === 'haunted') {
    const house = new THREE.Mesh(new THREE.BoxGeometry(4.6, 4.2, 2.8), stdMat(tex('stone'), 0x5c4a78));
    house.position.set(0, 2.1, -4.2); house.castShadow = true; g.add(house);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.7, 1.9, 4), stdMat(null, 0x2c1c40));
    roof.position.set(0, 5.15, -4.2); roof.rotation.y = Math.PI / 4; g.add(roof);
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.55, 2.8, 0.18), stdMat(tex('wood'), 0x6a4630));
    door.geometry.translate(0.775, 0, 0); // panty vlevo
    door.position.set(-0.775, 1.4, -2.75); g.add(door);
    const doorGlow = makeGlowSprite('#ffe27a', 5, 0); doorGlow.position.set(0, 1.4, -2.4); g.add(doorGlow);
    // --- detailní výbava strašidelného domu: veranda, oprýskané okenice, komín, schody, klepadlo ---
    const darkWood = stdMat(tex('wood'), 0x4a3222);
    const porch = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.18, 1.5), stdMat(null, 0x2c1c40));
    porch.position.set(0, 3.0, -2.1); porch.rotation.x = 0.16; porch.castShadow = true; g.add(porch);
    for (const px of [-1.5, 1.5]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.9, 0.18), darkWood);
      post.position.set(px, 1.45, -1.5); g.add(post);
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.9, 0.14), darkWood);
      brace.position.set(px, 2.7, -1.8); brace.rotation.x = 0.7; g.add(brace);
    }
    // tři kamenné schody
    for (let st = 0; st < 3; st++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(2.0 - st * 0.15, 0.16, 0.5), stdMat(tex('stone'), 0x6a5a7a));
      step.position.set(0, 0.08 + st * 0.16, -2.35 + st * 0.28 - 0.75); g.add(step);
    }
    // dveřní rám + klepadlo
    for (const fx2 of [-0.88, 0.88]) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.0, 0.2), darkWood);
      frame.position.set(fx2, 1.5, -2.72); g.add(frame);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.18, 0.24), darkWood);
    lintel.position.set(0, 3.02, -2.72); g.add(lintel);
    const knocker = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.035, 6, 10), stdMat(null, 0x9a8a4a));
    knocker.position.set(0.32, 1.55, -2.64); g.add(knocker);
    // oprýskané okenice + rámy oken
    for (const sx of [-1, 1]) {
      for (const shx of [-0.48, 0.48]) {
        const sh = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.12, 0.1), stdMat(null, 0x3a2a52));
        sh.position.set(sx * 1.45 + shx, 2.85, -2.74); sh.rotation.z = shx * -0.22; g.add(sh);
      }
      const sill = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.1, 0.22), darkWood);
      sill.position.set(sx * 1.45, 2.3, -2.7); g.add(sill);
      const mull = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.92, 0.06), darkWood);
      mull.position.set(sx * 1.45, 2.85, -2.73); g.add(mull);
      const mullH = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.06, 0.06), darkWood);
      mullH.position.set(sx * 1.45, 2.85, -2.73); g.add(mullH);
    }
    // křivý komín s dýmem
    const chim = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.6, 0.7), stdMat(tex('stone'), 0x4a3a62));
    chim.position.set(1.35, 5.85, -4.6); chim.rotation.z = -0.08; chim.castShadow = true; g.add(chim);
    const chimCap = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.16, 0.9), stdMat(null, 0x2c1c40));
    chimCap.position.set(1.28, 6.62, -4.6); chimCap.rotation.z = -0.08; g.add(chimCap);
    const smoke = makeGlowSprite('#b9a8d8', 2.4, 0.25); smoke.position.set(1.2, 7.3, -4.6); g.add(smoke);
    // pavoučí síť v rohu verandy (jemná)
    const web = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ color: 0xcfc6ee, transparent: true, opacity: 0.25, wireframe: true }));
    web.position.set(-2.0, 2.75, -3.15); web.rotation.z = 0.5; g.add(web);
    // staré sud s vodou a rozlámaný plot
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.9, 9), stdMat(tex('wood'), 0x5a3a24));
    barrel.position.set(2.85, 0.45, -1.2); barrel.castShadow = true; g.add(barrel);
    for (let i = 0; i < 4; i++) {
      const pick = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.9, 0.1), darkWood);
      pick.position.set(-2.9 - i * 0.35, 0.45, -1.3 + (i % 2) * 0.12); pick.rotation.z = (i - 1.5) * 0.08; g.add(pick);
    }
    const winMats = [];
    for (const sx of [-1, 1]) {
      const wm = new THREE.MeshBasicMaterial({ color: 0x8fe3a8 });
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.9), wm);
      win.position.set(sx * 1.45, 2.85, -2.78); g.add(win); winMats.push(wm);
    }
    const glowG = makeGlowSprite('#8fe3a8', 4.5, 0.4); glowG.position.set(0, 1.2, -2.2); g.add(glowG);
    const boss = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.85, 9, 7), new THREE.MeshStandardMaterial({ color: 0x241436, emissive: 0x4a2a80, emissiveIntensity: 1.0, roughness: 0.9 }));
    body.scale.y = 1.25; boss.add(body);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x8fe3a8 });
    for (const sx of [-0.28, 0.28]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.13, 6, 5), eyeMat); e.position.set(sx, 0.25, 0.72); boss.add(e); }
    boss.position.set(0, 1.05, -2.0); g.add(boss);
    // duch pro jumpscare a rvačku
    const ghostTex = pxTexture(32, 40, (ctx) => {
      ctx.clearRect(0, 0, 32, 40);
      ctx.fillStyle = '#e6e1ff';
      ctx.fillRect(7, 6, 18, 22); ctx.fillRect(5, 10, 22, 14); ctx.fillRect(5, 26, 5, 8); ctx.fillRect(12, 26, 5, 10);
      ctx.fillRect(19, 26, 5, 7); ctx.fillRect(25, 26, 4, 9);
      ctx.fillStyle = '#c9c2f2'; ctx.fillRect(7, 24, 18, 3); ctx.fillRect(24, 12, 3, 12);
      ctx.fillStyle = '#1a1428'; ctx.fillRect(10, 14, 4, 6); ctx.fillRect(19, 14, 4, 6);
      ctx.fillRect(13, 24, 7, 4);
      ctx.fillStyle = '#9fe3c0'; ctx.fillRect(11, 15, 2, 2); ctx.fillRect(20, 15, 2, 2);
      ctx.fillStyle = '#b9b0e8'; ctx.fillRect(8, 8, 8, 2);
    });
    const ghost = new THREE.Sprite(new THREE.SpriteMaterial({ map: ghostTex, transparent: true, depthWrite: false, opacity: 1 }));
    ghost.scale.set(2.0, 2.5, 1); ghost.position.set(0, 1.2, -2.1); ghost.visible = false; g.add(ghost);
    fx[zone.id] = { door, doorGlow, boss, winMats, glowG, ghost, smoke };
  } else if (t === 'autumn') {
    // Citroën Xsara Picasso — šampaňsko-béžová, zaoblené MPV podle fotky
    const car = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xcbb99d, roughness: 0.48, metalness: 0.35 });
    const prof = new THREE.Shape();
    prof.moveTo(-2.15, 0.42); prof.lineTo(-2.26, 0.78); prof.lineTo(-2.2, 1.48);
    prof.lineTo(-1.95, 2.02); prof.lineTo(-1.32, 2.4); prof.lineTo(0.32, 2.44);
    prof.lineTo(1.05, 2.3); prof.lineTo(1.68, 1.64); prof.lineTo(2.12, 1.4);
    prof.lineTo(2.32, 1.04); prof.lineTo(2.3, 0.62); prof.lineTo(2.08, 0.42);
    prof.closePath();
    const bodyGeo = new THREE.ExtrudeGeometry(prof, { depth: 1.72, bevelEnabled: false, curveSegments: 2 });
    bodyGeo.translate(0, 0, -0.86);
    const body = new THREE.Mesh(bodyGeo, bodyMat); body.castShadow = true; car.add(body);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(3.95, 0.2, 1.76), stdMat(null, 0x353842));
    sill.position.y = 0.42; car.add(sill);
    // tmavá skla
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x9cc0d8, emissive: 0x1b2e40, emissiveIntensity: 0.5, roughness: 0.2 });
    for (const sz of [-0.87, 0.87]) {
      const w1 = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.62, 0.04), glassMat);
      w1.position.set(-0.52, 1.9, sz); w1.rotation.z = 0.05; car.add(w1);
      const w2 = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.66, 0.04), glassMat);
      w2.position.set(0.72, 1.93, sz); w2.rotation.z = -0.42; car.add(w2);
      // černé lišty dveří
      const trim = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.08, 0.05), stdMat(null, 0x2a2c34));
      trim.position.set(0, 1.0, sz); car.add(trim);
    }
    const wind = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.78, 1.46), glassMat);
    wind.position.set(1.38, 1.94, 0); wind.rotation.z = -0.52; car.add(wind);
    const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.66, 1.42), glassMat);
    rearGlass.position.set(-2.02, 1.76, 0); rearGlass.rotation.z = 0.42; car.add(rearGlass);
    // kola s černými pneumatikami a stříbrnými kryty
    for (const sx of [-1.38, 1.38]) for (const sz of [-0.92, 0.92]) {
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.43, 0.26, 12), stdMat(null, 0x1b1d26));
      tire.rotation.x = Math.PI / 2; tire.position.set(sx, 0.43, sz); car.add(tire);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.28, 8), stdMat(null, 0xaab0ba));
      hub.rotation.x = Math.PI / 2; hub.position.set(sx, 0.43, sz); car.add(hub);
      const hubDark = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.3, 6), stdMat(null, 0x4c525e));
      hubDark.rotation.x = Math.PI / 2; hubDark.position.set(sx, 0.43, sz); car.add(hubDark);
    }
    // světlomety (velká mandlová světla jako na fotce)
    const headTex = pxTexture(32, 20, (ctx) => {
      ctx.fillStyle = '#d9dde2'; ctx.fillRect(0, 0, 32, 20);
      ctx.fillStyle = '#f4f7fa'; ctx.fillRect(3, 3, 26, 14);
      ctx.fillStyle = '#c3c9d0'; ctx.fillRect(7, 6, 10, 8);
      ctx.fillStyle = '#eef3d8'; ctx.fillRect(19, 6, 8, 8);
      ctx.fillStyle = '#9aa2ac'; ctx.fillRect(29, 2, 3, 16);
    });
    for (const sz of [-0.58, 0.58]) {
      const hl = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.4), new THREE.MeshBasicMaterial({ map: headTex }));
      hl.rotation.y = Math.PI / 2; hl.position.set(2.345, 1.02, sz); car.add(hl);
    }
    // maska s dvojitým šípem (Citroën) — bez textu
    const chevTex = pxTexture(32, 16, (ctx) => {
      ctx.fillStyle = '#2a2c33'; ctx.fillRect(0, 0, 32, 16);
      ctx.fillStyle = '#d7dbe0';
      ctx.fillRect(5, 3, 10, 3); ctx.fillRect(17, 3, 10, 3);
      ctx.fillRect(7, 6, 8, 3); ctx.fillRect(17, 6, 8, 3);
      ctx.fillRect(10, 9, 6, 3); ctx.fillRect(16, 9, 6, 3);
    });
    const chev = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.26), new THREE.MeshBasicMaterial({ map: chevTex }));
    chev.rotation.y = Math.PI / 2; chev.position.set(2.33, 0.94, 0); car.add(chev);
    // nárazník + mřížka + bílá SPZ
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 1.7), stdMat(null, 0x353842));
    bumper.position.set(2.24, 0.56, 0); car.add(bumper);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.13), new THREE.MeshBasicMaterial({ color: 0xe9e8df }));
    plate.rotation.y = Math.PI / 2; plate.position.set(2.335, 0.63, 0); car.add(plate);
    // zrcátka + střešní lišty
    for (const sz of [-0.96, 0.96]) {
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.15, 0.14), stdMat(null, 0x2c2f38));
      mirror.position.set(1.12, 1.66, sz); car.add(mirror);
    }
    const rails = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.06, 1.2), stdMat(null, 0x9aa0aa));
    rails.position.set(-0.5, 2.47, 0); car.add(rails);
    car.position.set(0, 0, -3.6); car.rotation.y = 0.10; g.add(car);
    // kontrolka motoru (sprite — vždy čelem ke kameře)
    const engTex = pxTexture(32, 32, (ctx) => {
      ctx.fillStyle = '#ffb347'; ctx.fillRect(0, 0, 32, 32);
      ctx.fillStyle = '#2a1a08'; ctx.font = 'bold 24px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('!', 16, 25);
      ctx.strokeStyle = '#2a1a08'; ctx.lineWidth = 3; ctx.strokeRect(2, 2, 28, 28);
    });
    const engMat = new THREE.SpriteMaterial({ map: engTex, transparent: true });
    const engineLight = new THREE.Sprite(engMat);
    engineLight.scale.set(0.95, 0.95, 1);
    engineLight.position.set(1.15, 3.05, -3.5); g.add(engineLight);
    // odpadlý výfuk v trávě
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 2.1, 7), stdMat(null, 0x7a7f8f));
    exhaust.rotation.z = Math.PI / 2; exhaust.rotation.y = 0.4; exhaust.position.set(-2.9, 0.25, -2.2); g.add(exhaust);
    const exhaustPos = new THREE.Vector3(-2.9, 0.4, -2.2);
    // táborák
    const fire = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.1, 6), stdMat(tex('bark'), 0x6b4226));
      log.position.y = 0.15; log.rotation.z = Math.PI / 2.4; log.rotation.y = i * 1.25; fire.add(log);
    }
    const flame = makeGlowSprite('#ff9a3c', 2.4, 0.8); flame.position.y = 0.65; fire.add(flame);
    const flame2 = makeGlowSprite('#ffd166', 1.1, 0.8); flame2.position.y = 0.5; fire.add(flame2);
    fire.position.set(3.8, 0, 2.0); g.add(fire);
    // quest: tři věci na opravu auta (výfuk, nářadí/OBD, zapomenutá součástka)
    const qItems = [];
    for (const it of [{ x: 2.9, z: 1.8, k: 'wrench' }]) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: questIconTexture(it.k), transparent: true, depthWrite: false, depthTest: false }));
      sp.scale.set(1.65, 1.65, 1); sp.position.set(it.x, 1.35, it.z); sp.visible = false; sp.renderOrder = 11; g.add(sp);
      const gl = makeGlowSprite('#ff8a92', 2.8, 0.6); gl.position.set(it.x, 1.15, it.z); gl.visible = false; g.add(gl);
      qItems.push({ sp, gl, x: it.x, z: it.z, kind: it.k, taken: false });
    }
    fx[zone.id] = { engineLight, engMat, flame, exhaustPos, qItems, questDone: false };
  } else {
    // Vánoce
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 1.2, 7), stdMat(tex('bark'), 0x6b4226)); trunk.position.y = 0.6; tree.add(trunk);
    for (let i = 0; i < 4; i++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(2.3 - i * 0.48, 1.7, 9), stdMat(tex('leavesGreen'), 0x2f8a5a));
      cone.position.y = 1.9 + i * 1.05; cone.castShadow = true; tree.add(cone);
    }
    const star = makeGlowSprite('#ffe27a', 2.0, 0.5); star.position.y = 6.35; tree.add(star);
    tree.position.set(-3.1, 0, -5.6); g.add(tree);
    const ornMats = [];
    const ornColors = [0xff8fab, 0xffd166, 0x8fd3ff, 0x8fe3a8, 0xff6b7a];
    for (let i = 0; i < 18; i++) {
      const a = i * 1.7 + 0.4, lay = i % 4;
      const rad = 2.25 - lay * 0.47;
      const om = new THREE.MeshBasicMaterial({ color: 0x333a55 });
      const orn = new THREE.Mesh(new THREE.SphereGeometry(0.13, 6, 5), om);
      orn.position.set(-3.1 + Math.cos(a) * rad, 2.15 + lay * 1.03, -5.6 + Math.sin(a) * rad * 0.55);
      orn.userData.wantColor = ornColors[i % ornColors.length];
      g.add(orn); ornMats.push(om);
    }
    // dárky
    const giftCols = [0xd64550, 0x3e8e7e, 0xd9a441, 0x5c6bc0];
    for (let i = 0; i < 4; i++) {
      const gift = new THREE.Mesh(new THREE.BoxGeometry(0.8 + (i % 2) * 0.25, 0.6 + (i % 3) * 0.2, 0.8), stdMat(null, giftCols[i]));
      gift.position.set(-1.7 + i * 0.95, 0.4 + (i % 3) * 0.08, -4.6 + (i % 2) * 0.7); gift.rotation.y = i * 0.5; gift.castShadow = true; g.add(gift);
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.64 + (i % 3) * 0.2, 0.84), stdMat(null, 0xffd166));
      rib.position.copy(gift.position); rib.rotation.y = gift.rotation.y; g.add(rib);
    }
    fx[zone.id] = { star, ornMats };
  }
  addCamBlockersFrom(g);
}


// --- Brno: rušná ulice s auty, tramvají a chodci -----------------------------
function buildBrnoTraffic(zone, parent) {
  const grp = new THREE.Group();
  grp.position.set(zone.x, 0, zone.z);
  parent.add(grp);
  const roadMat = stdMat(painterlyTexture(['#262730', '#2e2f3a', '#363844', '#3e414d'], 48, 601), 0x8a8a96);
  if (roadMat.map) { roadMat.map.wrapS = roadMat.map.wrapT = THREE.RepeatWrapping; roadMat.map.repeat.set(6, 1); }
  const road = new THREE.Mesh(new THREE.BoxGeometry(28, 0.08, 3.5), roadMat);
  road.position.set(0, 0.04, 4.9); grp.add(road);
  for (let i = 0; i < 15; i++) {
    const d = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.02, 0.16), new THREE.MeshBasicMaterial({ color: 0xf0e6c8 }));
    d.position.set(-12.8 + i * 1.85, 0.1, 4.9); grp.add(d);
  }
  const walkMat = stdMat(painterlyTexture(['#6a6678', '#7d788c', '#928c9e', '#a69fae'], 48, 607), 0xffffff);
  for (const sz of [2.6, 7.2]) {
    const sw = new THREE.Mesh(new THREE.BoxGeometry(28, 0.14, 0.75), walkMat);
    sw.position.set(0, 0.07, sz); grp.add(sw);
  }
  for (const lx of [-6.5, 0, 6.5]) {
    const glow = makeGlowSprite('#ffcf8a', 2.8, 0.5); glow.position.set(lx, 3.2, 7.4); grp.add(glow);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.0, 6), stdMat(null, 0x2a2c34));
    pole.position.set(lx, 1.5, 7.4); grp.add(pole);
  }
  // pár domů za ulicí (kulisy města)
  const houseCols = [0x7a6a80, 0x8b7a6e, 0x6a5a78, 0x8a7a90, 0x736878];
  for (let i = 0; i < 8; i++) {
    const h = 3.0 + (i % 3) * 0.9;
    const b = new THREE.Mesh(new THREE.BoxGeometry(2.8, h, 1.8), stdMat(tex('cobble'), houseCols[i % 5]));
    b.position.set(-13.5 + i * 3.9, h / 2, 8.9); grp.add(b);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.3, 2.0), stdMat(null, 0x3a3144));
    roof.position.set(b.position.x, h + 0.15, 8.9); grp.add(roof);
    for (let w = 0; w < 2; w++) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.6), new THREE.MeshBasicMaterial({ color: (i + w) % 3 === 0 ? 0xffd98a : 0xffb35c }));
      win.position.set(b.position.x - 0.65 + w * 1.3, h * 0.62, 7.98); win.rotation.y = Math.PI; grp.add(win);
    }
  }
  const carCols = [0xd64550, 0x4a7fb5, 0xe8e4d8, 0x3d4455, 0xe0a13c];
  const cars = [];
  for (let i = 0; i < 8; i++) {
    const col = carCols[i % carCols.length];
    const c = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.55, 0.95), stdMat(null, col, { roughness: 0.5, metalness: 0.2 }));
    body.position.y = 0.45; body.castShadow = true; c.add(body);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.45, 0.82), stdMat(null, col));
    cab.position.set(-0.12, 0.86, 0); c.add(cab);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.3, 0.85), new THREE.MeshStandardMaterial({ color: 0xa8d0e8, emissive: 0x223a50, emissiveIntensity: 0.5 }));
    glass.position.set(-0.12, 0.88, 0); c.add(glass);
    for (const sx of [-0.66, 0.66]) for (const sz of [-0.42, 0.42]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.18, 8), stdMat(null, 0x171922));
      w.rotation.x = Math.PI / 2; w.position.set(sx, 0.25, sz); c.add(w);
    }
    const lamp = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.16), new THREE.MeshBasicMaterial({ color: 0xfff2c0 }));
    lamp.position.set(1.07, 0.5, 0); lamp.rotation.y = Math.PI / 2; c.add(lamp);
    c.scale.set(1.6, 1.35, 1.65);
    grp.add(c);
    const dir = i % 2 === 0 ? 1 : -1;
    cars.push({ grp: c, dir, lane: dir > 0 ? 6.0 : 4.2, speed: 4.2 + (i % 3) * 1.3, offset: -14 + i * 3.7 });
  }
  // tramvaj (červeno-krémová) projíždí pomalu
  const tram = new THREE.Group();
  const tb = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.0, 1.2), stdMat(null, 0xc8483f)); tb.position.y = 0.75; tram.add(tb);
  const tt = new THREE.Mesh(new THREE.BoxGeometry(4.45, 0.18, 1.24), stdMat(null, 0xf2e8d0)); tt.position.y = 1.34; tram.add(tt);
  const tg = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.46, 1.25), new THREE.MeshStandardMaterial({ color: 0xb8d8ea, emissive: 0x2a4a60, emissiveIntensity: 0.6 }));
  tg.position.y = 1.02; tram.add(tg);
  const pant = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.08, 0.08), stdMat(null, 0x2a2c34));
  pant.position.y = 1.68; tram.add(pant);
  tram.scale.set(1.55, 1.55, 1.6);
  grp.add(tram);
  // chodci na chodnících
  const peds = [];
  for (let i = 0; i < 9; i++) {
    const mat = new THREE.SpriteMaterial({ map: drawNpc((i % 6) + 1, 0), transparent: false, alphaTest: 0.45 });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(1.95, 2.6, 1);
    sp.position.set(-12 + i * 3.0, 1.34, 2.5 + (i % 2) * 0.15);
    grp.add(sp);
    peds.push({ sp, dir: i % 2 ? 1 : -1, speed: 1.0 + (i % 3) * 0.25, off: i * 3.0 });
  }
  // zastávka šaliny (tramvaje)
  const stopSign = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.4, 6), stdMat(null, 0x3a3f4c));
  pole.position.y = 1.2; stopSign.add(pole);
  const signTex = pxTexture(24, 24, (ctx) => {
    ctx.fillStyle = '#e8dfc8'; ctx.fillRect(0, 0, 24, 24);
    ctx.fillStyle = '#c8483f'; ctx.fillRect(2, 6, 20, 12);
    ctx.fillStyle = '#ffe9a6'; ctx.fillRect(5, 8, 5, 5); ctx.fillRect(14, 8, 5, 5);
    ctx.fillStyle = '#2a2c34'; ctx.fillRect(3, 18, 4, 2); ctx.fillRect(17, 18, 4, 2);
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide }));
  sign.position.set(0, 2.2, 0.05); stopSign.add(sign);
  stopSign.position.set(4.2, 0, 2.5); grp.add(stopSign);
  addCamBlockersFrom(grp);
  fx[zone.id].traffic = { grp, cars, tram, peds, stop: { x: 4.2, z: 2.5 } };
}


// --- okolní hory a lesy (uzavřený horizont) ---------------------------------
function buildBackdrop() {
  const grp = new THREE.Group();
  world.add(grp);
  const r = rng(90210);
  const rockTex = painterlyTexture(['#3e4a5e', '#4a566c', '#5b6880', '#7a8699'], 64, 421);
  const snowTex = painterlyTexture(['#c9d9f2', '#dbe7fa', '#eef4ff', '#ffffff'], 64, 431);
  const mtx = [stdMat(rockTex, 0x9aa6bd), stdMat(snowTex, 0xffffff), stdMat(rockTex, 0x8290a8)];
  // dlouhý horský hřbet po obou stranách světa
  const ridgeCount = Math.ceil((ZONES[ZONES.length - 1].x + 80) / 7.6);
  for (let i = 0; i < ridgeCount; i++) {
    const x = -38 + i * 7.6 + r() * 3;
    for (const side of [-1, 1]) {
      const h = 11 + r() * 14;
      const rad = 9 + r() * 7;
      const m = new THREE.Mesh(new THREE.ConeGeometry(rad, h, 7, 2), mtx[(i + (side > 0 ? 1 : 0)) % 3]);
      m.position.set(x, h / 2 - 3.5, side * (32 + r() * 12));
      m.rotation.y = r() * 3;
      grp.add(m);
    }
  }
  // hory na začátku a na konci cesty
  const _lx = ZONES[ZONES.length - 1].x;
  for (const [x, sc] of [[-46, 1.15], [-62, 0.9], [_lx + 46, 1.2], [_lx + 64, 0.95]]) {
    for (const z of [-20, 0, 20]) {
      const h = (16 + r() * 9) * sc;
      const m = new THREE.Mesh(new THREE.ConeGeometry((12 + r() * 6) * sc, h, 8, 2), mtx[(r() * 3) | 0]);
      m.position.set(x + r() * 6, h / 2 - 4, z + r() * 8 - 4);
      grp.add(m);
    }
  }
  // vzdálený lesní lem (velké tmavé sprite stromy)
  const farKinds = ['pineGreen', 'leafGreen', 'pineDark', 'leafAutumn', 'pineSnow'];
  const mats = {};
  const lastX = ZONES[ZONES.length - 1].x;
  for (let i = 0; i < 190; i++) {
    const x = -30 + r() * (lastX + 55);
    const side = r() > 0.5 ? 1 : -1;
    const z = side * (13 + r() * 17);
    // vyber druh podle nejbližšího biotu
    let zi = 0, best = 1e9;
    ZONES.forEach((zn, k) => { const d = Math.abs(x - zn.x); if (d < best) { best = d; zi = k; } });
    const theme = ZONES[zi].theme;
    let kind = theme === 'winter' || theme === 'christmas' ? 'pineSnow' : theme === 'brno' ? 'leafGreen' : theme === 'haunted' ? 'pineDark' : theme === 'autumn' ? 'leafAutumn' : 'leafGreen';
    if (!mats[kind]) { mats[kind] = new THREE.SpriteMaterial({ map: treeTexture(kind), transparent: false, alphaTest: 0.45, depthWrite: true }); mats[kind].color = new THREE.Color(0xb8c4d8); }
    const sp = new THREE.Sprite(mats[kind]);
    const sc = 1.1 + r() * 1.4;
    sp.scale.set(3.0 * sc, 4.4 * sc, 1);
    sp.position.set(x, terrainHeight(x, z) + 2.2 * sc - 0.2, z);
    grp.add(sp);
  }
  // obláčky na obloze
  for (let i = 0; i < 9; i++) {
    const cl = makeGlowSprite('#dfe9ff', 18 + r() * 12, 0.16);
    cl.position.set(-20 + i * 24 + r() * 10, 22 + r() * 10, (r() - 0.5) * 70);
    grp.add(cl);
  }
}

// --- stezka: vyšlapaná cesta přes celý svět --------------------------------
function buildTrailRibbon() {
  const X0 = START_X - 4, X1 = ZONES[ZONES.length - 1].x + 14;
  const steps = 160, half = 1.55;
  const pos = [], uv = [], col = [], idx = [];
  const BIOME = {
    winter: [0.86, 0.9, 0.98], brno: [0.62, 0.6, 0.68], summer: [0.72, 0.68, 0.44],
    haunted: [0.3, 0.26, 0.38], autumn: [0.66, 0.47, 0.28], christmas: [0.84, 0.9, 0.98],
  };
  const cTmp = new THREE.Color();
  for (let i = 0; i <= steps; i++) {
    const x = X0 + (X1 - X0) * i / steps;
    for (const s of [-1, 1]) {
      const z = s * half;
      pos.push(x, terrainHeight(x, 0) + 0.06, z);
      uv.push(x * 0.35, s > 0 ? 1 : 0);
      // barva podle nejbližší zóny
      let wsum = 0, cr = 0, cg = 0, cb = 0;
      for (const zn of ZONES) {
        const w = Math.exp(-Math.pow((x - zn.x) / 9, 2));
        const b = BIOME[zn.theme];
        cr += b[0] * w; cg += b[1] * w; cb += b[2] * w; wsum += w;
      }
      col.push(cr / wsum, cg / wsum, cb / wsum);
    }
    if (i < steps) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const tex = painterlyTexture(['#d9d2c4', '#e8e1d2', '#c9c0b0', '#f2ece0'], 48, 551);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  const mat = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 1, transparent: true, opacity: 0.82, polygonOffset: true, polygonOffsetFactor: -1 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  world.add(mesh);
}

// --- drobné objekty a dekorace podle zón ------------------------------------
const propTexCache = {};
function propTexture(kind) {
  if (propTexCache[kind]) return propTexCache[kind];
  const tex = pxTexture(32, 32, (ctx) => {
    ctx.clearRect(0, 0, 32, 32);
    if (kind === 'bushGreen' || kind === 'bushSnow' || kind === 'bushAutumn') {
      const pal = kind === 'bushAutumn' ? ['#7a3f1c', '#b4652a', '#e09a40', '#f2c060'] : kind === 'bushSnow' ? ['#2c4c4f', '#3f6a68', '#5b8a85', '#e8f2ff'] : ['#255638', '#3b7e47', '#61a257', '#8ec06a'];
      for (let i = 0; i < 120; i++) {
        const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * 12;
        const x = 16 + Math.cos(a) * rr, y = 22 + Math.sin(a) * rr * 0.72;
        const v = (y - 10) / 24 + (Math.random() - 0.5) * 0.3;
        ctx.fillStyle = pal[clamp(Math.floor(v * pal.length), 0, pal.length - 1)];
        ctx.fillRect(x | 0, y | 0, 2, 2);
      }
      if (kind === 'bushSnow') { ctx.fillStyle = '#f2f8ff'; for (let i = 0; i < 26; i++) { const x = 6 + (Math.random() * 20) | 0, y = 10 + (Math.random() * 9) | 0; if (Math.hypot(x - 16, y - 16) < 10) ctx.fillRect(x, y, 2, 1); } }
    } else if (kind === 'snowman') {
      ctx.fillStyle = '#e8f1ff'; ctx.fillRect(10, 16, 12, 12); ctx.fillRect(11, 17, 10, 10); ctx.fillStyle = '#ffffff'; ctx.fillRect(11, 6, 10, 10); ctx.fillRect(12, 7, 8, 8);
      ctx.fillStyle = '#2a2030'; ctx.fillRect(13, 9, 2, 2); ctx.fillRect(17, 9, 2, 2); ctx.fillStyle = '#ff9a3c'; ctx.fillRect(15, 11, 3, 2);
      ctx.fillStyle = '#d64550'; ctx.fillRect(11, 15, 10, 2); ctx.fillRect(18, 17, 2, 5);
      ctx.fillStyle = '#2a2030'; ctx.fillRect(13, 20, 2, 2); ctx.fillRect(17, 20, 2, 2);
      ctx.fillStyle = '#3a2a1c'; ctx.fillRect(9, 3, 14, 2); ctx.fillRect(11, 0, 10, 3);
    } else if (kind === 'hay') {
      ctx.fillStyle = '#c9a24a'; ctx.fillRect(3, 12, 26, 16);
      ctx.fillStyle = '#e0bc62'; ctx.fillRect(5, 10, 22, 4); ctx.fillRect(5, 16, 22, 2);
      ctx.fillStyle = '#8a6a2c'; for (let i = 0; i < 8; i++) ctx.fillRect(5 + i * 3, 18, 1, 9);
      ctx.fillStyle = '#b08a36'; ctx.fillRect(3, 12, 26, 2);
    } else if (kind === 'pumpkin') {
      ctx.fillStyle = '#d9731f'; ctx.fillRect(7, 14, 18, 13); ctx.fillRect(5, 16, 22, 9);
      ctx.fillStyle = '#f09236'; ctx.fillRect(8, 15, 5, 10); ctx.fillStyle = '#a85212'; ctx.fillRect(20, 15, 3, 11);
      ctx.fillStyle = '#3d6a2c'; ctx.fillRect(14, 9, 4, 6); ctx.fillRect(11, 8, 7, 2);
      ctx.fillStyle = '#2a1a08'; ctx.fillRect(11, 18, 3, 3); ctx.fillRect(18, 18, 3, 3); ctx.fillRect(12, 23, 8, 2);
    } else if (kind === 'fence') {
      ctx.fillStyle = '#7a5634'; ctx.fillRect(2, 10, 3, 20); ctx.fillRect(15, 10, 3, 20); ctx.fillRect(28, 10, 3, 20);
      ctx.fillStyle = '#96693f'; ctx.fillRect(0, 14, 32, 3); ctx.fillRect(0, 22, 32, 3);
      ctx.fillStyle = '#5c4026'; ctx.fillRect(2, 27, 3, 3); ctx.fillRect(15, 27, 3, 3); ctx.fillRect(28, 27, 3, 3);
    } else if (kind === 'log') {
      ctx.fillStyle = '#6b4527'; ctx.fillRect(3, 16, 26, 10); ctx.fillStyle = '#8a5c33'; ctx.fillRect(3, 13, 26, 4);
      ctx.fillStyle = '#c9a26a'; ctx.fillRect(26, 17, 5, 8); ctx.fillStyle = '#8a6a3c'; ctx.fillRect(28, 20, 2, 2);
      ctx.fillStyle = '#4a301c'; ctx.fillRect(8, 26, 16, 2);
    } else if (kind === 'grave') {
      ctx.fillStyle = '#7f8798'; ctx.fillRect(8, 8, 16, 20); ctx.fillStyle = '#9aa2b2'; ctx.fillRect(10, 6, 12, 6); ctx.fillRect(10, 12, 4, 12);
      ctx.fillStyle = '#5a6275'; ctx.fillRect(14, 12, 2, 8); ctx.fillRect(12, 14, 6, 2);
    } else if (kind === 'mailbox') {
      ctx.fillStyle = '#6b4a2c'; ctx.fillRect(14, 16, 3, 15); ctx.fillStyle = '#c8483f'; ctx.fillRect(7, 7, 18, 10); ctx.fillStyle = '#e05a50'; ctx.fillRect(8, 6, 16, 4); ctx.fillStyle = '#ffe9a6'; ctx.fillRect(10, 14, 12, 2);
    } else if (kind === 'bench') {
      ctx.fillStyle = '#b5793e'; ctx.fillRect(3, 15, 26, 3); ctx.fillStyle = '#8f5c2e'; ctx.fillRect(3, 10, 26, 3); ctx.fillRect(6, 18, 3, 11); ctx.fillRect(23, 18, 3, 11);
    } else if (kind === 'sled') {
      ctx.fillStyle = '#a8572c'; ctx.fillRect(4, 14, 22, 3); ctx.fillStyle = '#c96a38'; ctx.fillRect(4, 17, 22, 3);
      ctx.fillStyle = '#8a6a3c'; ctx.fillRect(5, 20, 3, 6); ctx.fillRect(22, 20, 3, 6); ctx.fillRect(2, 26, 10, 2); ctx.fillRect(18, 26, 10, 2);
      ctx.fillStyle = '#e8eefc'; ctx.fillRect(7, 12, 16, 2);
    } else if (kind === 'birdhouse') {
      ctx.fillStyle = '#6b4527'; ctx.fillRect(14, 16, 4, 14);
      ctx.fillStyle = '#c78a4a'; ctx.fillRect(8, 6, 16, 12); ctx.fillStyle = '#e0a86a'; ctx.fillRect(9, 7, 14, 3);
      ctx.fillStyle = '#3a2a1c'; ctx.fillRect(14, 11, 4, 4); ctx.fillStyle = '#ffd166'; ctx.fillRect(15, 18, 2, 3);
      ctx.fillStyle = '#7a3f1c'; ctx.fillRect(5, 4, 22, 3);
    } else if (kind === 'crate') {
      ctx.fillStyle = '#8a5c33'; ctx.fillRect(5, 12, 22, 16); ctx.fillStyle = '#a9713a'; ctx.fillRect(7, 14, 18, 12);
      ctx.fillStyle = '#5c3a1e'; ctx.fillRect(5, 12, 22, 2); ctx.fillRect(5, 26, 22, 2); ctx.fillRect(14, 12, 4, 16);
    } else if (kind === 'picnic') {
      ctx.fillStyle = '#d64550'; ctx.fillRect(3, 18, 26, 8); ctx.fillStyle = '#fff4d8'; ctx.fillRect(6, 18, 4, 8); ctx.fillRect(14, 18, 4, 8); ctx.fillRect(22, 18, 4, 8);
      ctx.fillStyle = '#b97a3c'; ctx.fillRect(10, 12, 10, 6); ctx.fillStyle = '#e0a86a'; ctx.fillRect(11, 12, 8, 2); ctx.fillStyle = '#6b4527'; ctx.fillRect(14, 10, 2, 2);
    } else if (kind === 'well') {
      ctx.fillStyle = '#8a8f9c'; ctx.fillRect(5, 16, 22, 12); ctx.fillStyle = '#a8adba'; ctx.fillRect(7, 15, 18, 3);
      ctx.fillStyle = '#3a2a1c'; ctx.fillRect(7, 17, 18, 4);
      ctx.fillStyle = '#6b4527'; ctx.fillRect(7, 6, 3, 12); ctx.fillRect(22, 6, 3, 12); ctx.fillStyle = '#a05a2c'; ctx.fillRect(5, 4, 22, 4);
    } else if (kind === 'scarecrow') {
      ctx.fillStyle = '#6b4527'; ctx.fillRect(15, 10, 2, 20); ctx.fillRect(4, 14, 24, 2);
      ctx.fillStyle = '#c46a4a'; ctx.fillRect(10, 10, 12, 10); ctx.fillStyle = '#d9a441'; ctx.fillRect(8, 20, 16, 3);
      ctx.fillStyle = '#e8c98a'; ctx.fillRect(11, 4, 10, 7); ctx.fillStyle = '#3a2a1c'; ctx.fillRect(12, 7, 2, 2); ctx.fillRect(18, 7, 2, 2);
      ctx.fillStyle = '#8a6a3c'; ctx.fillRect(9, 2, 14, 2); ctx.fillRect(11, 0, 10, 3);
    }
  });
  propTexCache[kind] = tex;
  return tex;
}
function addProp(g, kind, x, z, s = 1, y = null) {
  const mat = new THREE.SpriteMaterial({ map: propTexture(kind), transparent: false, alphaTest: 0.45, depthWrite: true });
  const sp = new THREE.Sprite(mat);
  if (kind === 'snowman') s *= 1.4;
  if (kind === 'fence') s *= 0.95;
  sp.scale.set(1.7 * s, 1.7 * s, 1);
  sp.position.set(x, (y === null ? terrainHeight(g.position.x + x, g.position.z + z) : y) + 0.84 * s, z);
  g.add(sp);
  return sp;
}
function addZoneProps(g, zone, idx) {
  const R = rng(700 + idx * 31);
  const t = zone.theme;
  const placed = [];
  const counts = {};
  const MAX = { snowman: 1, hay: 2, bench: 1, mailbox: 1, scarecrow: 1, well: 1, sled: 1, picnic: 1, birdhouse: 1, fence: 2, crate: 2, log: 2, grave: 3, pumpkin: 2 };
  const canPlace = (kind) => (counts[kind] || 0) < (MAX[kind] || 2);
  const PROP_R = { snowman: 0.62, hay: 0.8, bench: 1.15, mailbox: 0.35, scarecrow: 0.45, well: 0.9, sled: 0.55, picnic: 1.05, birdhouse: 0.3, fence: 0.95, crate: 0.55, log: 0.55, grave: 0.45, pumpkin: 0.4, bushSnow: 0.5, bushGreen: 0.5, bushAutumn: 0.5 };
  const put = (kind, x, z, sc) => {
    if (!canPlace(kind)) return false;
    addObst(x, z, PROP_R[kind] || 0.5);
    counts[kind] = (counts[kind] || 0) + 1;
    placed.push([x, z]);
    addProp(g, kind, x, z, sc, terrainHeight(zone.x + x, zone.z + z));
    return true;
  };
  for (let k = 0; k < 95; k++) {
    const x = -9.5 + R() * 19, z = -8.5 + R() * 17;
    if (Math.abs(z) < 3.4) continue;
    if (Math.abs(x) < 2.6 && z < 0) continue;
    if (t === 'summer' && ((x > -7.2 && x < 8.6 && z < -1.5) || Math.hypot(x - 1.2, z + 7.6) < 5.2)) continue;
    if (placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < 2.2)) continue;
    const r = R();
    if (t === 'winter') {
      if (r < 0.32) put('bushSnow', x, z, 0.75 + R() * 0.45);
      else if (r < 0.48) put('sled', x, z, 0.9);
      else if (r < 0.62) put('fence', x > 0 ? 3.2 : -3.2, z, 0.75);
      else if (r < 0.72) put('birdhouse', x, z, 0.9);
      else if (r < 0.80) put('snowman', x, z, 0.85 + R() * 0.15);
      else addRock(g, x, z, 0.55 + R() * 0.3, terrainHeight(zone.x + x, zone.z + z));
    } else if (t === 'brno') {
      if (r < 0.30) put('bushGreen', x, z, 0.7 + R() * 0.35);
      else if (r < 0.46) put('bench', x, z, 0.72);
      else if (r < 0.60) put('mailbox', x, z, 0.78);
      else if (r < 0.72) put('crate', x, z, 0.8);
      else if (r < 0.84) put('birdhouse', x, z, 0.85);
      else put('fence', x > 0 ? 3.4 : -3.4, z, 0.72);
    } else if (t === 'summer') {
      if (r < 0.30) put('bushGreen', x, z, 0.7 + R() * 0.4);
      else if (r < 0.44) put('fence', x > -1 ? 2.9 : -2.9, z, 0.72);
      else if (r < 0.56) put('hay', x, z, 0.8 + R() * 0.25);
      else if (r < 0.68) put('picnic', x, z, 0.95);
      else if (r < 0.78) put('well', x, z, 0.85);
      else if (r < 0.88) put('birdhouse', x, z, 0.9);
      else addRock(g, x, z, 0.5 + R() * 0.3, terrainHeight(zone.x + x, zone.z + z));
    } else if (t === 'haunted') {
      if (r < 0.32) put('grave', x, z, 0.7 + R() * 0.3);
      else if (r < 0.52) put('pumpkin', x, z, 0.75 + R() * 0.25);
      else if (r < 0.66) put('bushGreen', x, z, 0.65);
      else if (r < 0.78) put('crate', x, z, 0.75);
      else if (r < 0.88) put('fence', x > 0 ? 3.3 : -3.3, z, 0.7);
      else put('well', x, z, 0.8);
    } else if (t === 'autumn') {
      if (r < 0.30) put('bushAutumn', x, z, 0.75 + R() * 0.4);
      else if (r < 0.44) put('hay', x, z, 0.85 + R() * 0.25);
      else if (r < 0.58) put('pumpkin', x, z, 0.8);
      else if (r < 0.70) put('log', x, z, 0.82);
      else if (r < 0.82) put('scarecrow', x, z, 0.95);
      else if (r < 0.92) put('fence', x > 0 ? 3.2 : -3.2, z, 0.72);
      else put('crate', x, z, 0.75);
    } else {
      if (r < 0.34) put('bushSnow', x, z, 0.72 + R() * 0.4);
      else if (r < 0.48) put('fence', x > 0 ? 3.0 : -3.0, z, 0.72);
      else if (r < 0.60) put('sled', x, z, 0.88);
      else if (r < 0.71) put('snowman', x, z, 0.85 + R() * 0.15);
      else if (r < 0.81) put('crate', x, z, 0.75);
      else if (r < 0.90) put('birdhouse', x, z, 0.9);
      else addRock(g, x, z, 0.5 + R() * 0.25, terrainHeight(zone.x + x, zone.z + z));
    }
  }
}

function decorateZone(zone, idx, g) {
  const t = zone.theme;
  const R = rng(100 + idx * 17);
  const ring = (n, minR, maxR, excludeFn) => {
    const out = [];
    let guard = 0;
    while (out.length < n && guard++ < 200) {
      const a = R() * Math.PI * 2, r = minR + R() * (maxR - minR);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (excludeFn && excludeFn(x, z)) continue;
      out.push([x, z]);
    }
    return out;
  };
  const hy = (x, z) => terrainHeight(zone.x + x, z);
  addSignpost(g, -7.4, 2.9, 0, 0.7);

  if (t === 'winter') {
    for (const [x, z] of ring(16, 3.2, 9.2, (x, z) => Math.abs(z) < 2.0 || z > 0.5 || Math.abs(x) < 3.0)) addPine(g, x, z, 0.65 + R() * 0.55, true, hy(x, z));
    for (const [x, z] of ring(4, 3.6, 7.5, (x, z) => Math.abs(z) < 1.6)) addRock(g, x, z, 0.5 + R() * 0.35, hy(x, z));
    addGrassTufts(g, 28, 503, 'snow', 8.5);
    // stopy pádů ve sněhu (světle modré šmouhy)
    for (let i = 0; i < 6; i++) {
      const x = -6 + R() * 12, z = -2.5 + R() * 5.5;
      const y = hy(x, z) + 0.02;
      const m = new THREE.Mesh(new THREE.CircleGeometry(0.4 + R() * 0.3, 7), new THREE.MeshBasicMaterial({ color: 0xb9c9e6, transparent: true, opacity: 0.5 }));
      m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); g.add(m);
    }
  } else if (t === 'brno') {
    for (let i = 0; i < 5; i++) {
      const h = 2.2 + R() * 2.6;
      const b = new THREE.Mesh(new THREE.BoxGeometry(2.2 + R() * 0.8, h, 1.8), stdMat(tex('cobble'), [0x7a6a80, 0x8b7a6e, 0x6a5a78, 0x8a7a90, 0x736878][i]));
      const a = -2.0 + i * 0.72;
      const bx2 = Math.cos(a) * 8.2, bz2 = Math.sin(a) * 7.6 - 1.4;
      if (bz2 > -4.0 || Math.abs(bx2) > 7.0) { continue; }
      b.position.set(bx2, h / 2, bz2); b.castShadow = true; g.add(b);
      for (let w = 0; w < 3; w++) {
        const win = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.44), new THREE.MeshBasicMaterial({ color: (i + w) % 3 === 0 ? 0xffd98a : 0xffb35c }));
        win.position.set(b.position.x + (w - 1) * 0.62, h * 0.62, b.position.z + 1.0);
        win.rotation.y = Math.atan2(b.position.x, b.position.z + 8);
        g.add(win);
      }
    }
    addLantern(g, 4.9, 2.2, '#ffb35c'); addLantern(g, -4.6, 2.6, '#ff8fab'); addLantern(g, 1.2, 3.6, '#ffd166');
    addBench(g, 4.8, -1.6, 0, -0.5);
    addPine(g, -6.4, -4.2, 0.95, false, 0, 'leafGreen');
  } else if (t === 'summer') {
    for (const [x, z] of ring(12, 5.6, 9.0, (x, z) => z > -2.2 || (x > -7.2 && x < 8.6 && z < -1.5) || Math.hypot(x - 1.2, z + 7.6) < 5.2)) {
      if (x > -1.0) addPine(g, x, z, 0.7 + R() * 0.5, false, 0, 'leafGreen');
      else if (R() > 0.4) addRock(g, x, z, 0.5 + R() * 0.45);
    }
    addGrassTufts(g, 72, 501, 'green');
    addLantern(g, 5.4, -2.2, '#ffd166'); addLantern(g, -6.2, -2.6, '#8fd3ff');
  } else if (t === 'haunted') {
    for (const [x, z] of ring(7, 6.0, 8.8, (x, z) => Math.abs(z) < 2.1)) addPine(g, x, z, 0.85 + R() * 0.4, false, 0, 'pineDark');
    addLantern(g, 4.8, 2.5, '#8fe3a8'); addLantern(g, -4.7, 2.4, '#b07dff');
    for (const [x, z] of ring(4, 5.2, 8, (x, z) => Math.abs(z) < 2.1)) addRock(g, x, z, 0.5);
  } else if (t === 'autumn') {
    for (let i = 0; i < 6; i++) {
      const mount = new THREE.Mesh(new THREE.ConeGeometry(2.7 + R() * 1.4, 3.6 + R() * 2.4, 6), stdMat(tex('autumn'), [0x8a4f22, 0x7a3f1c, 0x9a5a2a][i % 3]));
      mount.position.set(-9 + i * 3.4, 1.6, -8.6 - R() * 1.5); g.add(mount);
    }
    for (const [x, z] of ring(10, 5.6, 8.8, (x, z) => Math.abs(z) < 2.1 || Math.abs(x) < 5.4)) addPine(g, x, z, 0.75 + R() * 0.5, false, 0, 'leafAutumn');
    addGrassTufts(g, 50, 502, 'autumn');
  } else {
    for (const [x, z] of ring(8, 6.2, 9.0, (x, z) => Math.abs(z) < 2.2 || z > 0.5)) addPine(g, x, z, 0.65 + R() * 0.4, true);
    addLantern(g, 4.8, 2.5, '#ffd166'); addLantern(g, -4.5, -0.8, '#ff8fab'); addLantern(g, 1.0, 4.2, '#8fd3ff');
    for (let i = 0; i < 9; i++) {
      const sp = makeGlowSprite(['#ffd166', '#ff8fab', '#8fd3ff', '#8fe3a8'][i % 4], 0.8);
      sp.position.set(-7 + i * 1.75, 3.2 + Math.sin(i * 1.1) * 0.4, -6.8);
      g.add(sp);
    }
  }
}


// --- světelné brány ---------------------------------------------------------
function buildGates() {
  for (let i = 0; i < ZONES.length - 1; i++) {
    const gx = gateX(i);
    const gz = routeZ(gx);
    const grp = new THREE.Group();
    grp.position.set(gx, terrainHeight(gx, gz), gz);
    const dzg = routeZ(gx + 1) - routeZ(gx - 1);
    grp.rotation.y = Math.atan2(-dzg, 2);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffe9a6, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(PATH_HALF * 2 + 1.2, 5.4), mat);
    plane.rotation.y = Math.PI / 2; plane.position.y = 2.7; grp.add(plane);
    // energetické sloupce po stranách
    const pl = [1, -1].map(s => {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 5.2, 6), new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.85 }));
      col.position.set(0, 2.6, s * (PATH_HALF + 0.55)); grp.add(col); return col;
    });
    const glows = [1, -1].map(s => {
      const gl = makeGlowSprite('#ffe9a6', 3.2, 0.6);
      gl.position.set(0, 2.6, s * (PATH_HALF + 0.55)); grp.add(gl); return gl;
    });
    world.add(grp);
    gates.push({ grp, mat, plane, cols: pl, glows, open: false, t: 0 });
    grp.visible = state.progress <= i;
    if (state.progress > i) { gates[i].open = true; gates[i].t = 9; grp.visible = false; }
  }
}

// --- doplňkové detaily objektů v každé zóně (více propracované prostředí) ---
function addExtraDetails(zone, idx, g) {
  const t = zone.theme;
  const gy = (x, z) => terrainHeight(zone.x + x, zone.z + z);
  const woodMat = () => stdMat(tex('wood'), 0x8b5a2b);
  const box = (w, h, d, mat, x, y, z, ry = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = true; g.add(m); return m;
  };
  const cyl = (rt, rb, h, mat, x, y, z, seg = 8) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
    m.position.set(x, y, z); m.castShadow = true; g.add(m); return m;
  };
  if (t === 'brno') {
    // dvě kavárenské terasy: stolek, židle, slunečník
    for (const [tx, tz, col] of [[6.4, 2.6, 0xd9534f], [11.4, 2.8, 0x3e8e7e]]) {
      addObst(tx, tz, 1.25);
      const by = gy(tx, tz);
      cyl(0.62, 0.62, 0.1, stdMat(null, 0xe8e0d0), tx, by + 0.78, tz, 12);
      cyl(0.07, 0.09, 0.75, stdMat(null, 0x3a3f4a), tx, by + 0.39, tz, 6);
      cyl(0.34, 0.42, 0.07, stdMat(null, 0x3a3f4a), tx, by + 0.05, tz, 10);
      for (const [dx, dz, ry] of [[-0.95, 0.1, 0.3], [0.95, -0.1, -0.3]]) {
        const cb = gy(tx + dx, tz + dz);
        box(0.44, 0.08, 0.44, stdMat(null, 0x7a5230), tx + dx, cb + 0.5, tz + dz, ry);
        box(0.44, 0.6, 0.08, stdMat(null, 0x7a5230), tx + dx - Math.sin(ry) * 0.2, cb + 0.8, tz + dz - Math.cos(ry) * 0.2, ry);
        for (const [lx, lz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) box(0.06, 0.5, 0.06, stdMat(null, 0x3a3f4a), tx + dx + lx, cb + 0.25, tz + dz + lz);
      }
      cyl(0.05, 0.06, 2.5, stdMat(null, 0xd9c7a6), tx + 0.15, by + 1.25, tz, 6);
      const parasol = new THREE.Mesh(new THREE.ConeGeometry(1.45, 0.55, 10, 1, true), new THREE.MeshStandardMaterial({ color: col, roughness: 0.85, side: THREE.DoubleSide }));
      parasol.position.set(tx + 0.15, by + 2.55, tz); parasol.castShadow = true; g.add(parasol);
      // hrníček na stole
      cyl(0.09, 0.07, 0.14, stdMat(null, 0xfff4e0), tx + 0.25, by + 0.9, tz + 0.15, 7);
    }
    // koš, schránka, květináče u chodníku
    cyl(0.32, 0.27, 0.75, stdMat(null, 0x3a4a3a), 14.4, gy(14.4, 0.2) + 0.38, 0.2, 8);
    box(0.55, 0.7, 0.4, stdMat(null, 0xb03a3a), 14.0, gy(14.0, -1.2) + 1.15, -1.2);
    cyl(0.07, 0.07, 1.1, stdMat(null, 0x3a3f4a), 14.0, gy(14.0, -1.2) + 0.55, -1.2, 6);
    for (const [px, pz, col] of [[12.4, 2.4, 0xd9534f], [15.2, 2.0, 0xffd166]]) {
      const b = gy(px, pz);
      cyl(0.28, 0.22, 0.45, stdMat(null, 0xb05a3c), px, b + 0.23, pz, 8);
      const fl = new THREE.Sprite(new THREE.SpriteMaterial({ map: propTexture('bushGreen'), transparent: false, alphaTest: 0.45 }));
      fl.scale.set(1.1, 1.1, 1); fl.position.set(px, b + 0.95, pz); g.add(fl);
      cyl(0.07, 0.07, 0.5, stdMat(null, col), px + 0.12, b + 0.95, pz + 0.15, 6);
    }
  } else if (t === 'summer') {
    // houpačka
    const sx = -7.0, sz = 6.8, sb = gy(sx, sz);
    addObst(sx, sz, 1.7);
    for (const dx of [-1.15, 1.15]) {
      for (const dz of [-0.45, 0.45]) {
        const leg = box(0.12, 2.4, 0.12, woodMat(), sx + dx, sb + 1.15, sz + dz);
        leg.rotation.x = dz * 0.5;
      }
    }
    box(2.9, 0.14, 0.14, woodMat(), sx, sb + 2.35, sz);
    for (const dx of [-0.55, 0.55]) {
      cyl(0.025, 0.025, 1.45, stdMat(null, 0xd9c7a6), sx + dx, sb + 1.62, sz, 5);
    }
    box(1.35, 0.09, 0.42, woodMat(), sx, sb + 0.9, sz);
    // jezírko s lekníny a kameny
    addObst(5.5, 3.2, 2.7);
    const pond = new THREE.Mesh(new THREE.CircleGeometry(2.5, 20), new THREE.MeshStandardMaterial({ color: 0x3a7aa8, roughness: 0.25, metalness: 0.15 }));
    pond.rotation.x = -Math.PI / 2; pond.position.set(5.5, gy(5.5, 3.2) + 0.06, 3.2); g.add(pond);
    const pondEdge = new THREE.Mesh(new THREE.RingGeometry(2.45, 2.85, 20), stdMat(null, 0x8a94a8));
    pondEdge.rotation.x = -Math.PI / 2; pondEdge.position.set(5.5, gy(5.5, 3.2) + 0.05, 3.2); g.add(pondEdge);
    for (const [lx, lz] of [[4.5, 3.4], [6.2, 2.6], [5.9, 3.9]]) {
      const pad = new THREE.Mesh(new THREE.CircleGeometry(0.32, 10), new THREE.MeshBasicMaterial({ color: 0x4f9a52 }));
      pad.rotation.x = -Math.PI / 2; pad.position.set(lx, gy(5.5, 3.2) + 0.08, lz); g.add(pad);
      cyl(0.1, 0.08, 0.1, stdMat(null, 0xffc0d0), lx + 0.05, gy(5.5, 3.2) + 0.14, lz, 6);
    }
    for (const [rx, rz] of [[3.2, 4.2], [7.7, 4.3], [4.0, 1.4], [7.3, 1.8]]) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3, 0), stdMat(tex('rock'), 0x9aa4b8));
      rock.position.set(rx, gy(rx, rz) + 0.2, rz); g.add(rock);
    }
  } else if (t === 'haunted') {
    // lámaný plot z kůlů + staré kolo od vozu + hromada větví
    for (let i = 0; i < 8; i++) {
      const x = -3.4 + i * 0.95, z = 3.4 + (i % 2) * 0.12;
      const p = box(0.16, 1.0 + (i % 3) * 0.1, 0.1, stdMat(tex('wood'), 0x3a2a24), x, gy(x, z) + 0.5, z);
      p.rotation.z = (i % 2 ? 0.06 : -0.05);
    }
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.08, 6, 14), stdMat(tex('wood'), 0x4a3524));
    wheel.position.set(-4.8, gy(-4.8, 1.0) + 0.62, 1.0); wheel.rotation.z = 0.3; wheel.castShadow = true; g.add(wheel);
    for (let i = 0; i < 4; i++) {
      const br = box(1.2, 0.08, 0.08, stdMat(null, 0x3a2a24), -4.8, gy(-4.8, 1.0) + 0.62, 1.0);
      br.rotation.z = i * Math.PI / 4;
    }
    for (let i = 0; i < 5; i++) {
      const tr = cyl(0.07, 0.09, 1.1, stdMat(tex('bark'), 0x4a3524), 4.6 + (i % 2) * 0.3, gy(4.6, -1.0) + 0.16 + (i % 2) * 0.12, -1.0 + i * 0.14, 5);
      tr.rotation.z = Math.PI / 2 + (i - 2) * 0.2;
    }
  } else if (t === 'autumn') {
    // A-stan, chladicí box, termoska, pneumatiky
    const tx = -4.6, tz = 2.4, tb = gy(tx, tz);
    addObst(tx, tz, 1.9);
    const tentMat = new THREE.MeshStandardMaterial({ color: 0xc9783a, roughness: 0.95, side: THREE.DoubleSide });
    const roofA = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.2), tentMat);
    roofA.position.set(tx - 0.7, tb + 1.0, tz); roofA.rotation.y = 0.55; roofA.rotation.z = 0.0; g.add(roofA);
    const roofB = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.2), tentMat);
    roofB.position.set(tx + 0.7, tb + 1.0, tz); roofB.rotation.y = -0.55; g.add(roofB);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.7), stdMat(null, 0x8a4f24));
    back.position.set(tx, tb + 0.85, tz - 1.25); g.add(back);
    const open = new THREE.Mesh(new THREE.CircleGeometry(0.55, 12), new THREE.MeshBasicMaterial({ color: 0x1a1410 }));
    open.scale.y = 1.35; open.position.set(tx, tb + 0.65, tz + 1.28); g.add(open);
    box(0.75, 0.45, 0.5, stdMat(null, 0x3e6b8a), 1.4, gy(1.4, 2.6) + 0.23, 2.6, 0.4);
    box(0.66, 0.06, 0.42, stdMat(null, 0xdfe8f0), 1.4, gy(1.4, 2.6) + 0.48, 2.6, 0.4);
    cyl(0.07, 0.08, 0.32, stdMat(null, 0xd9534f), -0.6, gy(-0.6, 2.9) + 0.16, 2.9, 7);
    for (let i = 0; i < 3; i++) {
      const tire = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.16, 7, 14), stdMat(null, 0x1f2128));
      tire.rotation.x = Math.PI / 2; tire.position.set(5.0, gy(5.0, 2.8) + 0.18 + i * 0.3, 2.8); g.add(tire);
    }
  } else if (t === 'xmas') {
    // sáně + kupa dárků + lucerny se svíčkami (bez velkých světel)
    const sx = 4.4, sz = 1.6, sb = gy(sx, sz);
    addObst(sx, sz, 1.0);
    for (const dx of [-0.5, 0.5]) { const run = box(0.12, 0.12, 1.8, woodMat(), sx + dx, sb + 0.12, sz); run.rotation.x = 0.02; }
    box(1.2, 0.12, 1.2, stdMat(null, 0xb03a3a), sx, sb + 0.55, sz);
    box(1.1, 0.42, 1.1, woodMat(), sx, sb + 0.31, sz + 0.05);
    for (const dx of [-0.55, 0.55]) box(0.08, 0.55, 0.08, woodMat(), sx + dx, sb + 0.32, sz - 0.5);
    for (const [gx, gz, gw, col] of [[3.0, 2.4, 0.55, 0xd9534f], [3.6, 2.2, 0.42, 0x3e8e7e], [3.3, 2.5, 0.34, 0xffd166]]) {
      const gb = gy(gx, gz);
      box(gw, gw, gw, stdMat(null, col), gx, gb + gw / 2, gz, gx * 0.4);
      box(gw * 0.25, gw * 0.25, gw * 0.25, stdMat(null, 0xfff4d8), gx, gb + gw + 0.06, gz);
    }
    for (const [lx, lz] of [[-1.6, 2.2], [1.8, 2.6]]) {
      const b = gy(lx, lz);
      cyl(0.16, 0.18, 0.34, stdMat(null, 0xe8e0d0), lx, b + 0.17, lz, 8);
      const gl = makeGlowSprite('#ffd98a', 1.4, 0.65); gl.position.set(lx, b + 0.42, lz); g.add(gl);
    }
  }
}

// --- doplnění prázdných míst mezi lokacemi + pozadí (mergeované, výkonné) ---
function buildCorridorDetails() {
  const grp = new THREE.Group(); world.add(grp);
  const r = rng(31337);
  const treeMats = {};
  const treeMat = k => treeMats[k] || (treeMats[k] = new THREE.MeshStandardMaterial({ map: treeTexture(k), transparent: false, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1 }));
  const rockMat = stdMat(tex('rock'), 0x8a92a6);
  const snowMat = stdMat(null, 0xf0f7ff);
  const woodMat = stdMat(tex('wood'), 0x6b4a2c);
  const hayMat = stdMat(null, 0xc9a24a);
  const bushMats = {
    winter: stdMat(null, 0xdfe9f4), brno: stdMat(null, 0x3f6e3a), summer: stdMat(null, 0x4a8a44),
    haunted: stdMat(null, 0x2c3f3a), autumn: stdMat(null, 0xc0762e), christmas: stdMat(null, 0x2f5e43),
  };
  const themeAt = (x, z) => {
    let best = 0, bd = 1e9;
    ZONES.forEach((zn, i) => { const d = Math.hypot(x - zn.x, z - zn.z); if (d < bd) { bd = d; best = i; } });
    return { zn: ZONES[best], idx: best, theme: ZONES[best].theme };
  };
  const kindFor = th => th === 'winter' ? 'pineSnow' : th === 'haunted' ? 'pineDark' : th === 'autumn' ? 'leafAutumn' : th === 'christmas' ? 'pineSnow' : 'leafGreen';
  const addTree = (x, z, s, kind) => {
    const y = terrainHeight(x, z);
    const w = 3.0 * s, h = 4.4 * s * (kind.startsWith('leaf') ? 1.12 : 1.0);
    for (const rot of [0.28, 1.86]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), treeMat(kind));
      m.position.set(x, y + h / 2 - 0.05, z); m.rotation.y = rot; grp.add(m);
    }
  };
  const addClump = (x, z, rad, n, kind, sMin, sMax) => {
    for (let i = 0; i < n; i++) {
      const a = r() * 6.283, d = r() * rad;
      const tx = x + Math.cos(a) * d, tz = z + Math.sin(a) * d;
      if (ZONES.some(zn => Math.hypot(tx - zn.x, tz - zn.z) < 14.5)) continue;
      addTree(tx, tz, sMin + r() * (sMax - sMin), kind);
    }
  };
  const lastX = ZONES[ZONES.length - 1].x;
  for (let x = -6; x < lastX + 34; x += 3.4) {
    for (const side of [-1, 1]) {
      const zc = routeZ(x);
      // blízké okolí trasy: keře, kameny, pařezy, sena, sněhové závěje (s kolizí)
      if (r() > 0.42) {
        const dz = side * (5.2 + r() * 5.6);
        const zz = zc + dz;
        if (!ZONES.some(zn => Math.hypot(x - zn.x, zz - zn.z) < 14)) {
          const { theme } = themeAt(x, zz);
          const y = terrainHeight(x, zz);
          const t = r();
          if (theme === 'winter' || theme === 'christmas') {
            if (t < 0.5) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55 + r() * 0.4, 0), snowMat); m.position.set(x, y + 0.28, zz); m.scale.y = 0.55; grp.add(m); OBSTACLES.push([x, zz, 0.55]); }
            else { const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.4 + r() * 0.25, 0), rockMat); m.position.set(x, y + 0.28, zz); m.rotation.set(r(), r() * 3, r()); grp.add(m); OBSTACLES.push([x, zz, 0.5]); }
          } else if (theme === 'brno') {
            if (t < 0.35) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 0), bushMats.brno); m.position.set(x, y + 0.4, zz); m.scale.y = 0.8; grp.add(m); OBSTACLES.push([x, zz, 0.55]); }
            else if (t < 0.6) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.8, 7), woodMat); m.position.set(x, y + 0.4, zz); grp.add(m); OBSTACLES.push([x, zz, 0.45]); }
            else { const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.35, 0), rockMat); m.position.set(x, y + 0.24, zz); grp.add(m); OBSTACLES.push([x, zz, 0.45]); }
          } else if (theme === 'autumn') {
            if (t < 0.45) { const m = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.75, 0.95), hayMat); m.position.set(x, y + 0.38, zz); m.rotation.y = r(); grp.add(m); OBSTACLES.push([x, zz, 0.8]); }
            else if (t < 0.75) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.55, 7), woodMat); m.position.set(x, y + 0.28, zz); m.rotation.z = Math.PI / 2; m.rotation.y = r() * 3; grp.add(m); OBSTACLES.push([x, zz, 0.55]); }
            else { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 0), bushMats.autumn); m.position.set(x, y + 0.4, zz); m.scale.y = 0.8; grp.add(m); OBSTACLES.push([x, zz, 0.55]); }
          } else {
            if (t < 0.55) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55 + r() * 0.2, 0), bushMats[theme]); m.position.set(x, y + 0.4, zz); m.scale.y = 0.82; m.rotation.y = r() * 3; grp.add(m); OBSTACLES.push([x, zz, 0.6]); }
            else { const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36 + r() * 0.2, 0), rockMat); m.position.set(x, y + 0.24, zz); m.rotation.set(r(), r() * 3, r()); grp.add(m); OBSTACLES.push([x, zz, 0.48]); }
          }
        }
      }
      // střední pásmo (14–24 od trasy): stromy + křoví — background
      const { theme } = themeAt(x, zc + side * 20);
      const kind = kindFor(theme);
      for (let k = 0; k < 2; k++) {
        const zz = zc + side * (14.5 + r() * 12);
        if (ZONES.some(zn => Math.hypot(x - zn.x, zz - zn.z) < 14.5)) continue;
        addTree(x + (r() - 0.5) * 2.4, zz, 0.85 + r() * 0.8, r() > 0.25 ? kind : (theme === 'haunted' ? 'pineDark' : kind));
        if (r() > 0.55) {
          const bx = x + (r() - 0.5) * 2, bz = zz + side * (2 + r() * 4);
          const bm = new THREE.Mesh(new THREE.IcosahedronGeometry(0.7 + r() * 0.5, 0), bushMats[theme]);
          bm.position.set(bx, terrainHeight(bx, bz) + 0.45, bz); bm.scale.y = 0.75; grp.add(bm);
        }
      }
      // vzdálené pozadí (24–44 od trasy) — husté lesní pásy
      for (let k = 0; k < 3; k++) {
        const zz = zc + side * (24 + r() * 20);
        if (r() > 0.25) addTree(x + (r() - 0.5) * 3.2, zz, 1.15 + r() * 0.9, r() > 0.35 ? kind : 'pineDark');
      }
    }
  }
  // hloubkové lesy před startem a za cílem
  for (let i = 0; i < 40; i++) {
    addTree(-10 - r() * 30, (r() - 0.5) * 44, 1.0 + r() * 0.8, r() > 0.5 ? 'pineSnow' : 'pineDark');
    addTree(lastX + 14 + r() * 32, (r() - 0.5) * 44, 1.0 + r() * 0.8, r() > 0.5 ? 'leafGreen' : 'pineSnow');
  }
  addCamBlockersFrom(grp);
  mergeStatic(grp, world);
}

// --- rozšířené Brno: velkoměsto (další ulice, věžáky, náměstí, kašna, přechody) ---
function buildBrnoCity(g, zone, gy) {
  const r = rng(9091);
  const bcols = [0x7a6a80, 0x6a7a86, 0x8b7a6e, 0x6a5a78, 0x8a7a90, 0x5f6b7d];
  const windowCols = [0xffd98a, 0xffb35c, 0xffe6a8, 0x9fd0ff];
  // ring domů kolem náměstí (vynecháno přední pásmo kamery a střed)
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + 0.12;
    const rad = 14.5 + (i % 3) * 1.3;
    const bx = Math.cos(a) * rad, bz = Math.sin(a) * rad * 0.9 - 1.5;
    if (bz > -6.0) continue;                        // před sálem = volný průhled pro kameru
    if (bx < -5.0) continue;                        // celá levá strana (příchod od Javorníku) otevřená
    if (Math.hypot(bx, bz + 4.2) < 6.5) continue;   // nechat místo kolem sálu
    if (Math.hypot(bx - 4.8, bz + 1.6) < 2.2) continue;
    const h = 3.2 + r() * 4.6 + (Math.abs(bx) > 12 ? 1.5 : 0);
    const w = 2.4 + r() * 1.4, d = 2.0 + r() * 1.0;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), stdMat(tex('cobble'), bcols[i % bcols.length]));
    body.position.set(bx, h / 2, bz); body.rotation.y = -a + Math.PI / 2; body.castShadow = true; g.add(body);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.25, 0.28, d + 0.25), stdMat(null, 0x3a3144));
    roof.position.set(bx, h + 0.14, bz); roof.rotation.y = body.rotation.y; g.add(roof);
    // okna (svítí)
    const cols = Math.max(1, Math.floor(w / 0.7)), rows = Math.max(1, Math.floor(h / 1.05));
    for (let cx = 0; cx < cols; cx++) for (let ry = 0; ry < rows; ry++) {
      if (r() > 0.72) continue;
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.48), new THREE.MeshBasicMaterial({ color: windowCols[(i + cx + ry) % windowCols.length] }));
      const lx = -w / 2 + 0.45 + cx * (w - 0.8) / Math.max(1, cols - 1 || 1);
      const ly = 0.9 + ry * 1.0;
      win.position.set(bx + Math.cos(-a + Math.PI / 2) * lx + Math.sin(-a + Math.PI / 2) * (d / 2 + 0.02), ly, bz - Math.sin(-a + Math.PI / 2) * lx + Math.cos(-a + Math.PI / 2) * (d / 2 + 0.02));
      win.rotation.y = -a + Math.PI / 2; g.add(win);
    }
    addObst(bx, bz, Math.max(w, d) * 0.62);
  }
  // zadní řada městských domů pro hloubku města
  for (let i = 0; i < 12; i++) {
    const bx = -23 + i * 4.2 + (i % 2) * 1.1;
    const bz = -11.5 - (i % 3) * 2.6;
    const h = 4.0 + (i % 4) * 1.4;
    const w = 3.0 + (i % 3) * 0.5, d = 2.4;
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), stdMat(tex('cobble'), bcols[(i + 2) % bcols.length]));
    b.position.set(bx, h / 2, bz); g.add(b);
    const rf = new THREE.Mesh(new THREE.BoxGeometry(w + 0.25, 0.3, d + 0.25), stdMat(null, 0x3a3144));
    rf.position.set(bx, h + 0.15, bz); g.add(rf);
    for (let k = 0; k < 5; k++) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.5), new THREE.MeshBasicMaterial({ color: windowCols[(i + k) % windowCols.length] }));
      win.position.set(bx - w / 2 + 0.5 + (k % 3) * (w - 1) / 2, 1.3 + Math.floor(k / 3) * 1.1, bz + d / 2 + 0.02); g.add(win);
    }
  }
  // věžáky v dálce (kulisa velkoměsta)
  for (const [tx, tz, tw, th, col] of [[-15, -12, 4.2, 11, 0x55617a], [14, -11, 4.6, 12.5, 0x667088], [-6, -17, 4.0, 9.5, 0x4f5a70], [7, -18, 4.4, 10.5, 0x5d6880], [20, -2, 4.5, 10, 0x62708a], [-20, 1, 4.2, 9.0, 0x55617a]]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(tw, th, tw * 0.8), stdMat(tex('cobble'), col));
    b.position.set(tx, th / 2, tz); b.rotation.y = 0.2; g.add(b);
    for (let k = 0; k < 4; k++) {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(tw * 0.8, 0.35), new THREE.MeshBasicMaterial({ color: 0x8fb8d8 }));
      stripe.position.set(tx + 0.01, 2.2 + k * 2.0, tz + tw * 0.4 + 0.02); g.add(stripe);
    }
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 2.2, 5), stdMat(null, 0x2a2c34));
    ant.position.set(tx, th + 1.1, tz); g.add(ant);
  }
  // dlážděné náměstí (velká světlá plocha před sálem)
  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(31, 14), stdMat(tile('cobble', 8, 4), 0xb8acb4));
  plaza.rotation.x = -Math.PI / 2; plaza.position.set(2.0, 0.025, 0.2); g.add(plaza);
  const plazaRing = new THREE.Mesh(new THREE.RingGeometry(4.2, 4.7, 28), stdMat(tile('cobble', 2, 2), 0xd8ccd0));
  plazaRing.rotation.x = -Math.PI / 2; plazaRing.position.set(0, 0.03, 0.8); g.add(plazaRing);
  // kašna na náměstí
  const fb = gy(10.2, -0.6);
  const basin = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.7, 0.5, 14), stdMat(tex('stone'), 0x9a94a4));
  basin.position.set(10.2, fb + 0.25, -0.6); g.add(basin);
  const water = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 0.1, 14), new THREE.MeshStandardMaterial({ color: 0x4a90c0, roughness: 0.2, metalness: 0.2 }));
  water.position.set(10.2, fb + 0.46, -0.6); g.add(water);
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 1.6, 8), stdMat(tex('stone'), 0xa8a2b2));
  pillar.position.set(10.2, fb + 1.0, -0.6); g.add(pillar);
  const topBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.4, 0.25, 10), stdMat(tex('stone'), 0x9a94a4));
  topBowl.position.set(10.2, fb + 1.85, -0.6); g.add(topBowl);
  const spray = makeGlowSprite('#bfe4ff', 1.8, 0.45); spray.position.set(10.2, fb + 2.1, -0.6); g.add(spray);
  addObst(10.2, -0.6, 1.9);
  // přechod pro chodce přes silnici
  for (let i = 0; i < 6; i++) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.02, 2.6), new THREE.MeshBasicMaterial({ color: 0xf2ecd8 }));
    st.position.set(-2.8 + i * 0.9, 0.1, 4.9); g.add(st);
  }
  // koleje šaliny
  for (const rz of [4.25, 4.72, 5.08, 5.55]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(19.4, 0.03, 0.09), stdMat(null, 0x8a8f9c));
    rail.position.set(0, 0.1, rz); g.add(rail);
  }
  // semafory na přechodu
  for (const sx of [-3.8, 3.8]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 2.8, 6), stdMat(null, 0x2a2c34));
    pole.position.set(sx, 1.4, 3.4); g.add(pole);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.8, 0.24), stdMat(null, 0x1f2128));
    box.position.set(sx, 2.7, 3.4); g.add(box);
    for (const [dy, c] of [[0.25, 0xff4d4d], [0, 0xffd166], [-0.25, 0x8fe3a8]]) {
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.08, 8), new THREE.MeshBasicMaterial({ color: dy < 0 ? c : 0x3a3020 }));
      dot.position.set(sx, 2.7 + dy, 3.53); g.add(dot);
    }
  }
  // autobusová zastávka se stříškou
  const sh = new THREE.Group();
  const roofM = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 1.0), stdMat(null, 0x3e4656)); roofM.position.y = 2.3; sh.add(roofM);
  for (const [px, pz] of [[-1.05, -0.35], [1.05, -0.35], [-1.05, 0.35], [1.05, 0.35]]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.3, 0.08), stdMat(null, 0x2a2c34)); post.position.set(px, 1.15, pz); sh.add(post); }
  const glassB = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.1), new THREE.MeshStandardMaterial({ color: 0x9fc4da, transparent: true, opacity: 0.35, roughness: 0.2 }));
  glassB.position.set(0, 1.4, -0.4); sh.add(glassB);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.1, 0.36), stdMat(tex('wood'), 0x8b5a2b)); seat.position.set(0, 0.55, -0.15); sh.add(seat);
  sh.position.set(7.6, gy(7.6, 3.0), 3.0); sh.rotation.y = -0.25; g.add(sh);
  addObst(7.6, 3.0, 0.9);
  // květinové záhony (barevné tečky + zelené keře)
  for (const [fx, fz, fw, fd] of [[13.4, 4.0, 2.2, 1.0], [9.2, -2.6, 1.8, 1.0], [4.0, -7.0, 3.0, 0.9]]) {
    const bed = new THREE.Mesh(new THREE.BoxGeometry(fw, 0.22, fd), stdMat(null, 0x5a4a3a));
    bed.position.set(fx, gy(fx, fz) + 0.11, fz); g.add(bed);
    for (let k = 0; k < 8; k++) {
      const fl = new THREE.Mesh(new THREE.IcosahedronGeometry(0.15 + r() * 0.06, 0), stdMat(null, [0xd9534f, 0xffd166, 0xc06aa8, 0xe8e0d0][(k + (fx | 0)) % 4]));
      fl.position.set(fx - fw / 2 + 0.25 + r() * (fw - 0.5), gy(fx, fz) + 0.42, fz - fd / 2 + 0.2 + r() * (fd - 0.4)); g.add(fl);
    }
    addObst(fx, fz, Math.min(fw, fd) * 0.55);
  }
  // velký reklamní poutač „GYMNASIA CANTANT“ nad vstupem (malé nápisy na budově vpravo)
  // lavičky na náměstí
  addBench(g, 13.2, 1.4, gy(13.2, 1.4), 0.4);
  addBench(g, 13.2, -2.4, gy(13.2, -2.4), -1.2);
}

// --- další detaily pro každou stage ---
function addStageDetails(zone, idx, g) {
  const t = zone.theme;
  const gy = (x, z) => terrainHeight(zone.x + x, zone.z + z);
  const r = rng(555 + idx * 97);
  const woodM = () => stdMat(tex('wood'), 0x7a5230);
  const box = (w, h, d, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.rotation.y = ry; g.add(m); return m; };
  const cyl = (rt, rb, h, mat, x, y, z, seg = 8) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat); m.position.set(x, y, z); g.add(m); return m; };
  if (t === 'winter') {
    // sněhové závěje, tyče značení trasy, rampouchy, další smrčky
    for (let i = 0; i < 9; i++) {
      const x = -9 + r() * 18, z = (r() > 0.5 ? 1 : -1) * (3.5 + r() * 4.5);
      const y = gy(x, z);
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.8 + r() * 0.7, 7, 5), stdMat(null, 0xf0f7ff));
      m.scale.set(1.5, 0.32, 1.1); m.position.set(x, y + 0.12, z); g.add(m);
    }
    for (const [px, pz] of [[-5.2, 2.6], [-2.4, 3.1], [0.8, 3.3], [-4.0, -2.6]]) {
      const py = gy(px, pz);
      cyl(0.04, 0.05, 1.6, woodM(), px, py + 0.8, pz, 5);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.06), stdMat(null, 0xd9534f));
      cap.position.set(px, py + 1.55, pz); g.add(cap);
      addObst(px, pz, 0.2);
    }
    for (const [px, pz, ps] of [[-7.2, -3.0, 0.8], [6.8, -2.2, 0.95], [7.6, 2.8, 0.7]]) addPine(g, px, pz, ps, true, gy(px, pz), 'pineSnow');
  } else if (t === 'brno') {
    buildBrnoCity(g, zone, gy);
  } else if (t === 'summer') {
    // altán, krmítko, lavičky, květinové záhony, kachny
    const gx = 9.2, gz = -2.4, gb = gy(gx, gz);
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2;
      cyl(0.1, 0.12, 2.6, woodM(), gx + Math.cos(a) * 1.7, gb + 1.3, gz + Math.sin(a) * 1.7, 6);
    }
    const gr = new THREE.Mesh(new THREE.ConeGeometry(2.3, 1.3, 8), stdMat(null, 0x3e7a4a));
    gr.position.set(gx, gb + 3.25, gz); g.add(gr);
    const grBase = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.16, 3.9), woodM());
    grBase.position.set(gx, gb + 2.62, gz); g.add(grBase);
    box(2.4, 0.12, 0.5, woodM(), gx, gb + 0.62, gz - 0.9);
    addObst(gx, gz, 2.3);
    // kachny na jezírku
    for (const [dx, dz] of [[4.4, 3.0], [6.6, 3.6], [5.6, 2.4]]) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 5), stdMat(null, 0xf4f0e4)); b.scale.set(1.4, 0.8, 0.9); b.position.set(dx, gy(5.5, 3.2) + 0.16, dz); g.add(b);
      const h2 = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 5), stdMat(null, 0xf4f0e4)); h2.position.set(dx + 0.16, gy(5.5, 3.2) + 0.28, dz); g.add(h2);
    }
    for (const [fx, fz, col] of [[-6.6, 1.8, 0xd9534f], [6.6, -7.6, 0xffd166], [-3.4, 5.2, 0xc06aa8]]) {
      for (let k = 0; k < 6; k++) {
        const fl = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 0), stdMat(null, col));
        fl.position.set(fx + (r() - 0.5) * 1.6, gy(fx, fz) + 0.42, fz + (r() - 0.5) * 1.2); g.add(fl);
      }
      addObst(fx, fz, 0.8);
    }
  } else if (t === 'haunted') {
    // mrtvé stromy, železná brána, svící dýně, mlha
    for (const [tx, tz, ts] of [[-6.6, -2.2, 0.7], [6.9, -1.0, 0.85], [-7.0, 2.0, 0.65], [7.4, 3.0, 0.6]]) addPine(g, tx, tz, ts, false, gy(tx, tz), 'pineDark');
    for (const px of [-2.4, 2.4]) {
      const py = gy(px, 2.4);
      box(0.55, 2.3, 0.55, stdMat(tex('stone'), 0x4a3d5c), px, py + 1.15, 2.4);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.28, 7, 6), stdMat(null, 0x5a4a6e)); orb.position.set(px, py + 2.5, 2.4); g.add(orb);
      addObst(px, 2.4, 0.5);
    }
    for (let i = 0; i < 5; i++) {
      const x = -1.8 + i * 0.9;
      const bar = box(0.07, 1.5 + Math.sin(i * 1.7) * 0.25, 0.07, stdMat(null, 0x2a2233), x, gy(x, 2.4) + 0.75, 2.4);
    }
    for (const [px, pz] of [[-1.4, 3.0], [1.5, 3.1], [-3.6, 1.0], [3.8, 0.8]]) {
      const py = gy(px, pz);
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6), stdMat(null, 0xe08a2a)); p.scale.y = 0.82; p.position.set(px, py + 0.26, pz); g.add(p);
      const glow = makeGlowSprite('#ffb347', 1.2, 0.5); glow.position.set(px, py + 0.5, pz); g.add(glow);
      addObst(px, pz, 0.4);
    }
    for (const [fx, fz] of [[-5.0, 0.6], [5.4, -2.8], [0.8, 4.2]]) {
      const fog = makeGlowSprite('#8a6ab8', 4.5, 0.16); fog.position.set(fx, gy(fx, fz) + 0.5, fz); g.add(fog);
    }
  } else if (t === 'autumn') {
    // cedule „V zatáčce“ PŘED kempem (vidět už při příchodu z lesa, než se vejde k autu)
    {
      const sx2 = -11.8, sz2 = 4.4, sb2 = gy(sx2, sz2);
      const sg = new THREE.Group();
      const post2 = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 2.9, 7), woodM());
      post2.position.y = 1.45; sg.add(post2);
      const postCap2 = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.22, 6), woodM());
      postCap2.position.y = 2.98; sg.add(postCap2);
      const signTex = pxTexture(144, 54, (ctx) => {
        ctx.fillStyle = '#6b4326'; ctx.fillRect(0, 0, 144, 54);
        ctx.fillStyle = '#84552f'; for (let i = 0; i < 6; i++) ctx.fillRect(0, 7 + i * 8, 144, 1);
        ctx.strokeStyle = '#3a2412'; ctx.lineWidth = 4; ctx.strokeRect(2, 2, 140, 50);
        ctx.fillStyle = '#fff4d8'; ctx.font = 'bold 25px "Pixelify Sans", monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('V zatáčce', 72, 22);
        ctx.font = '13px "Pixelify Sans", monospace'; ctx.fillStyle = '#ffd166'; ctx.fillText('kemp  ·  posezení', 72, 42);
      });
      const board = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.86, 0.1), stdMat(null, 0x6b4326));
      board.position.set(0, 2.3, -0.06); sg.add(board);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.8), new THREE.MeshBasicMaterial({ map: signTex }));
      face.position.set(0, 2.3, 0.005); sg.add(face);
      const backFace = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.8), new THREE.MeshBasicMaterial({ map: signTex }));
      backFace.position.set(0, 2.3, -0.115); backFace.rotation.y = Math.PI; sg.add(backFace);
      const sglow = makeGlowSprite('#ffd98a', 2.6, 0.3); sglow.position.set(0, 2.35, 0.25); sg.add(sglow);
      sg.position.set(sx2, sb2, sz2);
      sg.rotation.y = -Math.PI / 2 + 0.12;   // tabule čelem k příchodu od Javorníku/lesa
      g.add(sg);
      addObst(sx2, sz2, 0.3);
    }
    // táborové vybavení: židle, batoh, hrnec nad ohněm, kytara, dříví
    const cx = -2.6, cz = 0.9, cb = gy(cx, cz);
    for (const [dx, dz] of [[-1.6, 0], [1.4, 0.2]]) {
      box(0.55, 0.08, 0.55, woodM(), cx + dx, cb + 0.48, cz + dz, 0.2);
      box(0.55, 0.6, 0.08, woodM(), cx + dx - 0.2, cb + 0.78, cz + dz - 0.2, 0.2);
      for (const [lx, lz] of [[-0.22, -0.22], [0.22, 0.22]]) box(0.07, 0.48, 0.07, stdMat(null, 0x3a3f4a), cx + dx + lx, cb + 0.24, cz + dz + lz);
      addObst(cx + dx, cz + dz, 0.45);
    }
    // batoh
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.7, 0.35), stdMat(null, 0x3e6b8a)); pack.position.set(cx + 0.3, cb + 0.35, cz + 1.9); g.add(pack);
    // hrnec nad táborákem
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.32, 0.42, 10), stdMat(null, 0x2a2c34));
    pot.position.set(3.8, gy(3.8, 2.0) + 1.05, 2.0); g.add(pot);
    for (const dx of [-0.5, 0.5]) { const leg = cyl(0.03, 0.03, 1.0, stdMat(null, 0x2a2c34), 3.8 + dx, gy(3.8, 2.0) + 0.5, 2.0, 5); }
    // kytara opřená o pařez
    const gx2 = -5.8, gz2 = -1.2, gb = gy(gx2, gz2);
    const gbody = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.2, 10), stdMat(tex('wood'), 0xb07a3a)); gbody.rotation.x = Math.PI / 2; gbody.rotation.z = 0.35; gbody.position.set(gx2, gb + 0.9, gz2); g.add(gbody);
    const gneck = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.1, 0.1), stdMat(null, 0x4a2f1e)); gneck.rotation.z = 0.35; gneck.position.set(gx2 - 0.45, gb + 1.55, gz2); g.add(gneck);
    box(0.6, 0.5, 0.6, woodM(), gx2 - 0.15, gb + 0.25, gz2 + 0.1);
    addObst(gx2, gz2, 0.5);
    // hranice dříví
    for (let i = 0; i < 6; i++) {
      const log = cyl(0.12, 0.12, 0.9, stdMat(tex('bark'), 0x6b4226), -5.2 + (i % 3) * 0.28, gy(-5.2, 3.2) + 0.16 + Math.floor(i / 3) * 0.24, 3.2, 6);
      log.rotation.z = Math.PI / 2; log.rotation.y = 0.5;
    }
  } else {
    // Vánoce: girlanda světýlek nad cestou, cukrové hole, dárky, sněhulák, svíčky
    for (const [px, pz] of [[-3.2, 2.2], [3.2, 2.4]]) {
      const py = gy(px, pz);
      cyl(0.07, 0.09, 2.6, woodM(), px, py + 1.3, pz, 6);
      addObst(px, pz, 0.25);
    }
    const y1 = gy(-3.2, 2.2) + 2.55, y2 = gy(3.2, 2.4) + 2.55;
    for (let i = 0; i < 14; i++) {
      const u = i / 13;
      const x = -3.2 + 6.4 * u, y = y1 + (y2 - y1) * u - Math.sin(u * Math.PI) * 0.65, z = 2.2 + 0.2 * u;
      const gl = makeGlowSprite(i % 3 === 0 ? '#ff8fab' : i % 3 === 1 ? '#ffd166' : '#8fd3ff', 0.55, 0.75);
      gl.position.set(x, y, z); g.add(gl);
    }
    for (const [cx2, cz2, cc] of [[-4.6, 3.4, 0xd9534f], [4.9, 3.0, 0x8fe3a8], [-1.2, 4.0, 0xffd166]]) {
      const cb2 = gy(cx2, cz2);
      cyl(0.055, 0.055, 1.1, stdMat(null, 0xf4f0e4), cx2, cb2 + 0.55, cz2, 6);
      for (let k = 0; k < 5; k++) { const band = cyl(0.06, 0.06, 0.09, stdMat(null, cc), cx2, cb2 + 0.2 + k * 0.2, cz2, 6); }
      addObst(cx2, cz2, 0.22);
    }
    for (const [px, pz, pw, col] of [[-3.9, 1.0, 0.55, 0xd9534f], [-3.4, 0.7, 0.42, 0x8fe3a8], [4.1, 0.9, 0.48, 0xffd166], [4.5, 1.2, 0.38, 0x8fd3ff]]) {
      const b2 = gy(px, pz);
      box(pw, pw, pw, stdMat(null, col), px, b2 + pw / 2, pz, px);
      box(pw * 0.28, pw * 0.28, pw * 0.28, stdMat(null, 0xfff4d8), px, b2 + pw + 0.06, pz);
      addObst(px, pz, pw * 0.55);
    }
    // Mikuláš, anděl a čert (vánoční trojice u stromku)
    const drawXmasFigure = (kind) => pxTexture(48, 64, (ctx) => {
      const S = 2;
      const R = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x * S, y * S, w * S, h * S); };
      if (kind === 'mikulas') {
        // červenobílý plášť, bílý plnovous, biskupská mitra, hůl
        R(10, 26, 4, 4, '#2a2a36'); R(14, 26, 4, 4, '#2a2a36');
        R(9, 30, 5, 2, '#1a1a22'); R(15, 30, 5, 2, '#1a1a22');
        R(8, 14, 12, 13, '#b8323c'); R(8, 14, 2, 13, '#8f2630'); R(18, 14, 2, 13, '#8f2630');
        R(8, 26, 12, 2, '#f4f0e4'); R(11, 16, 2, 9, '#f4f0e4');
        R(6, 15, 2, 8, '#b8323c'); R(20, 15, 2, 8, '#b8323c'); R(6, 22, 2, 2, '#f2d0b0'); R(20, 22, 2, 2, '#f2d0b0');
        R(11, 4, 9, 5, '#b8323c'); R(12, 2, 7, 3, '#b8323c'); R(11, 8, 9, 1, '#f4f0e4');
        R(14, 3, 1, 5, '#ffd166'); R(13, 4, 3, 1, '#ffd166');
        R(11, 8, 9, 6, '#f2d0b0'); R(12, 11, 7, 7, '#f4f4f8'); R(13, 12, 5, 5, '#e2e2ea');
        R(11, 9, 2, 2, '#f4f4f8'); R(18, 9, 2, 2, '#f4f4f8');
        R(14, 13, 4, 1, '#c46a6a');
        R(21, 8, 1, 24, '#8a6a3a'); R(19, 6, 5, 5, '#ffd166'); R(21, 7, 1, 3, '#fff4d8');
      } else if (kind === 'andel') {
        // bílá říza, křídla, zlatá svatozář, blond vlasy
        R(10, 26, 4, 4, '#e8c26a'); R(13, 26, 4, 4, '#e8c26a');
        R(9, 30, 5, 2, '#d9b45a'); R(14, 30, 5, 2, '#d9b45a');
        R(8, 13, 12, 14, '#f6f4ff'); R(8, 13, 2, 14, '#d6d2ee'); R(18, 13, 2, 14, '#d6d2ee');
        R(9, 26, 10, 1, '#d9c7a6'); R(6, 14, 3, 8, '#f6f4ff'); R(19, 14, 3, 8, '#f6f4ff');
        R(6, 21, 2, 2, '#f2d0b0'); R(20, 21, 2, 2, '#f2d0b0');
        // křídla
        R(1, 12, 6, 10, '#ffffff'); R(2, 9, 5, 5, '#e8e6f8'); R(21, 12, 6, 10, '#ffffff'); R(22, 9, 5, 5, '#e8e6f8');
        R(3, 15, 1, 5, '#d6d2ee'); R(24, 15, 1, 5, '#d6d2ee');
        // hlava, blond vlasy, svatozář
        R(11, 6, 9, 6, '#f7d6bc'); R(11, 7, 2, 5, '#f6dc9a'); R(18, 7, 2, 5, '#f6dc9a');
        R(13, 8, 1, 2, '#3d5a6e'); R(17, 8, 1, 2, '#3d5a6e'); R(14, 10, 2, 1, '#c46a6a');
        R(10, 2, 11, 1, '#ffd166'); R(12, 1, 7, 1, '#ffd166'); R(16, 2, 1, 2, '#ffd166');
      } else {
        // čert: černá srst, červené rohy, culík, jemný úsměv
        R(10, 26, 4, 4, '#2f2a36'); R(14, 26, 4, 4, '#2f2a36');
        R(9, 30, 5, 2, '#1a141c'); R(15, 30, 5, 2, '#1a141c');
        R(8, 13, 12, 14, '#33303c'); R(8, 13, 2, 14, '#24212b'); R(18, 13, 2, 14, '#24212b');
        R(10, 17, 8, 1, '#4a4656'); R(10, 21, 8, 1, '#4a4656');
        R(6, 15, 3, 8, '#33303c'); R(19, 15, 3, 8, '#33303c'); R(6, 22, 2, 2, '#c98a6a'); R(20, 22, 2, 2, '#c98a6a');
        R(11, 7, 9, 7, '#4a3a36'); R(12, 11, 7, 4, '#3c2e2a'); // tlama
        R(13, 8, 1, 2, '#ffd166'); R(17, 8, 1, 2, '#ffd166'); R(14, 11, 3, 1, '#c93a4a');
        // rohy
        R(10, 3, 2, 3, '#c9303a'); R(11, 2, 1, 2, '#c9303a'); R(18, 3, 2, 3, '#c9303a'); R(18, 2, 1, 2, '#c9303a');
        // uši + culík s čertovskou špičkou
        R(8, 6, 3, 2, '#4a3a36'); R(19, 6, 3, 2, '#4a3a36');
        R(21, 24, 4, 2, '#33303c'); R(24, 25, 2, 4, '#33303c'); R(25, 28, 2, 2, '#c9303a');
        R(22, 20, 1, 4, '#8a8f9c');
      }
    });
    for (const [kind, px2, pz2, sc] of [['mikulas', -3.8, -3.0, 1.05], ['andel', 3.7, -3.4, 1.0], ['cert', -4.8, -0.6, 0.95]]) {
      const mat2 = new THREE.SpriteMaterial({ map: drawXmasFigure(kind), transparent: true, alphaTest: 0.45 });
      const sp2 = new THREE.Sprite(mat2);
      const by2 = gy(px2, pz2);
      sp2.scale.set(1.55 * sc, 2.05 * sc, 1); sp2.position.set(px2, by2 + 1.02 * sc, pz2); g.add(sp2);
      addObst(px2, pz2, 0.5);
    }
    // svíčky ve skořápce/kelímku
    for (const [px, pz] of [[-1.8, 2.6], [1.9, 2.8], [0.2, 1.4]]) {
      const b2 = gy(px, pz);
      const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.22, 8), new THREE.MeshStandardMaterial({ color: 0xfff0c8, transparent: true, opacity: 0.6 }));
      jar.position.set(px, b2 + 0.11, pz); g.add(jar);
      const gl = makeGlowSprite('#ffd98a', 0.9, 0.6); gl.position.set(px, b2 + 0.28, pz); g.add(gl);
    }
  }
}

// --- build world ------------------------------------------------------------
function buildWorld() {
  buildTerrain();
  buildBackdrop();
  ZONES.forEach((zone, idx) => {
    const ground = buildGround(zone, idx);
    const deco = new THREE.Group();
    deco.position.set(zone.x, 0, zone.z);
    world.add(deco);
    obstOff = { x: zone.x, z: zone.z };
    decorateZone(zone, idx, deco);
    addExtraDetails(zone, idx, deco);
    addStageDetails(zone, idx, deco);
    addZoneProps(deco, zone, idx);
    obstOff = null;
    addCamBlockersFrom(deco);
    mergeStatic(deco, world);
    buildCenterpiece(zone, idx, world);
    if (zone.theme === 'brno') buildBrnoTraffic(zone, world);
    ZBASE.push(zone.theme === 'winter' ? MOUNTAIN_H : 0);
  });
  buildCorridorDetails();
  buildPaths();
  buildGates();

  // hvězdy
  const N = 520, sp = new Float32Array(N * 3);
  const sr = rng(4242);
  for (let i = 0; i < N; i++) {
    sp[i * 3] = (sr() - 0.5) * 280;
    sp[i * 3 + 1] = 16 + sr() * 70;
    sp[i * 3 + 2] = -40 - sr() * 100;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  const starMat = new THREE.PointsMaterial({ color: 0xdfe9ff, size: 0.38, transparent: true, opacity: 1, depthWrite: false, fog: false });
  const stars = new THREE.Points(starGeo, starMat);
  scene.add(stars);
  fx.stars = starMat;
}

// ---------------------------------------------------------------------------
//  ACTORS
// ---------------------------------------------------------------------------
const player = {
  x: state.x, z: state.z, y: 0,
  frame: 0, frameT: 0, stepT: 0, bob: 0, moving: false, back: false,
  target: null, autoMove: null,
};
function makeCharFrames(kind, back = false) {
  const frames = [];
  for (let i = 0; i < 4; i++) {
    frames.push(new THREE.MeshBasicMaterial({ map: drawCharacter(kind, i, back), transparent: true, alphaTest: 0.45, side: THREE.DoubleSide }));
  }
  return frames;
}
const adelFrames = makeCharFrames('adel');
const martinFrames = makeCharFrames('martin');
const adelFramesBack = makeCharFrames('adel', true);
const martinFramesBack = makeCharFrames('martin', true);
const slideFrames = [0, 1].map(f => new THREE.MeshBasicMaterial({ map: drawAdelkaSlide(f), transparent: true, alphaTest: 0.45, side: THREE.DoubleSide }));
const slideFramesM = [0, 1].map(f => new THREE.MeshBasicMaterial({ map: drawMartinSlide(f), transparent: true, alphaTest: 0.45, side: THREE.DoubleSide }));
const charTex = pxTexture(32, 32, (ctx) => {
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.beginPath(); ctx.ellipse(16, 16, 12, 7, 0, 0, Math.PI * 2); ctx.fill();
});
function makeActor(frames, name) {
  const grp = new THREE.Group();
  const sprite = new THREE.Mesh(new THREE.PlaneGeometry(1.95, 2.6), frames[0]);
  sprite.position.y = 1.3; sprite.rotation.y = -Math.PI / 2 + 0.14;
  grp.add(sprite);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.05), new THREE.MeshBasicMaterial({ map: charTex, transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.03; shadow.rotation.z = Math.PI / 2;
  grp.add(shadow);
  scene.add(grp);
  return { grp, sprite, frames, shadow, name };
}
const adelActor = makeActor(adelFrames, 'adel');
const martinActor = makeActor(martinFrames, 'martin');
const companion = { x: START_X - 1.5, z: 0.9, y: 0, frame: 0, frameT: 0, bob: 0, visible: state.progress > 0, back: false };
martinActor.grp.visible = companion.visible;

// stopy ve sněhu
const footTex = pxTexture(16, 16, (ctx) => {
  ctx.fillStyle = '#7f95bd'; ctx.fillRect(3, 4, 4, 8); ctx.fillStyle = '#62789f'; ctx.fillRect(7, 5, 2, 6);
});
const footprints = [];
const footGeo = new THREE.PlaneGeometry(0.4, 0.55);
for (let i = 0; i < 26; i++) {
  const m = new THREE.Mesh(footGeo, new THREE.MeshBasicMaterial({ map: footTex, transparent: true, opacity: 0, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.visible = false;
  world.add(m);
  footprints.push({ mesh: m, life: 0, side: 1 });
}
let footIdx = 0;

// guide wisp (zlatý světluška ukazující cestu)
const guide = makeGlowSprite('#ffe9a6', 0.9, 0.5);
scene.add(guide);
// marker cíle ťuknutí
const marker = makeGlowSprite('#ffe27a', 1.1, 0.9);
marker.visible = false; scene.add(marker);

// ---------------------------------------------------------------------------
//  PARTICLES
// ---------------------------------------------------------------------------
function makeParticles(opts) {
  const { count, tex: ptex, size, additive, opacity = 1, box, kind } = opts;
  const pos = new Float32Array(count * 3);
  const data = [];
  for (let i = 0; i < count; i++) {
    data.push({
      x: (Math.random() - 0.5) * box[0] + box[3],
      y: Math.random() * box[1],
      z: (Math.random() - 0.5) * box[2] + box[4],
      ph: Math.random() * Math.PI * 2,
      sp: 0.6 + Math.random() * 0.8,
    });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    map: particleTex(ptex), size, transparent: true, opacity,
    depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    color: 0xffffff, sizeAttenuation: true,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  world.add(pts);
  return { pts, data, box, kind, mat, baseOpacity: opacity, pos };
}
const snow = makeParticles({ count: 380, tex: 'snow', size: 0.34, additive: false, opacity: 0.9, box: [52, 22, 34, 0, 0], kind: 'snow' });
const rain = makeParticles({ count: 240, tex: 'rain', size: 0.55, additive: false, opacity: 0.75, box: [14, 15, 14, ZONES[2].x - 1.5, -4.5], kind: 'rain' });
const notes = makeParticles({ count: 28, tex: 'note', size: 0.66, additive: true, opacity: 0.9, box: [14, 8, 10, ZONES[1].x, -3], kind: 'note' });
const fireflies = makeParticles({ count: 46, tex: 'firefly', size: 0.55, additive: true, opacity: 0.95, box: [16, 4, 12, ZONES[2].x + 4, -1], kind: 'firefly' });
const firefliesXmas = makeParticles({ count: 28, tex: 'firefly', size: 0.5, additive: true, opacity: 0.9, box: [16, 4, 12, ZONES[5].x, -2], kind: 'firefly' });
const leaves = makeParticles({ count: 40, tex: 'leaf', size: 0.52, additive: false, opacity: 0.9, box: [16, 10, 12, ZONES[4].x, -1], kind: 'leaf' });
const sparkles = makeParticles({ count: 42, tex: 'star', size: 0.48, additive: true, opacity: 0.9, box: [8, 5, 7, ZONES[5].x, -3], kind: 'sparkle' });

// mimořádné částice (konfety, srdíčka, jiskry)
const bursts = [];
function spawnBurst(pos, kind = 'hearts', count = 8, colors = { hearts: [0xff8fab, 0xffd166, 0xffd1de, 0xffffff], sparks: [0xffe27a, 0xffd166, 0xffffff, 0xffb347], snow: [0xffffff, 0xdbe9ff], leaves: [0xd98b3f, 0xffd166, 0xc07937] }[kind] || [0xffd166]) {
  count = Math.min(count, kind === 'snow' ? 16 : 7);
  const posArr = new Float32Array(count * 3);
  const colArr = new Float32Array(count * 3);
  const vel = [];
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, e = Math.random() * Math.PI * 0.85;
    const sp = (kind === 'hearts' ? 1.4 : 2.4) + Math.random() * (kind === 'hearts' ? 1.6 : 3.6);
    vel.push({ x: Math.sin(a) * Math.cos(e) * sp, y: 2.2 + Math.random() * 4.2, z: Math.cos(a) * Math.cos(e) * sp, life: 1.8 + Math.random() * 1.4 });
    posArr[i * 3] = pos.x + (Math.random() - .5) * 0.6;
    posArr[i * 3 + 1] = pos.y + Math.random() * 0.4;
    posArr[i * 3 + 2] = pos.z + (Math.random() - .5) * 0.6;
    c.set(colors[(Math.random() * colors.length) | 0]);
    colArr[i * 3] = c.r; colArr[i * 3 + 1] = c.g; colArr[i * 3 + 2] = c.b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  const mat = new THREE.PointsMaterial({
    map: particleTex(kind === 'hearts' ? 'heart' : kind === 'snow' ? 'snow' : kind === 'leaves' ? 'leaf' : 'star'),
    size: kind === 'hearts' ? 0.62 : 0.5, vertexColors: true, transparent: true, opacity: 1, depthWrite: false,
    blending: kind === 'snow' ? THREE.NormalBlending : THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  world.add(pts);
  bursts.push({ pts, vel, posArr, age: 0, life: 3.2, gravity: kind === 'hearts' ? -1.6 : -5.2, mat });
}

// padající hvězda
const shootingStar = makeGlowSprite('#eaf3ff', 2.4, 0);
shootingStar.scale.set(4.5, 0.7, 1);
scene.add(shootingStar);
const shoot = { active: false, t: 0, from: new THREE.Vector3(), to: new THREE.Vector3() };
function fireShootingStar(from, to) {
  shoot.active = true; shoot.t = 0; shoot.from.copy(from); shoot.to.copy(to);
  shootingStar.material.opacity = 1; shootingStar.visible = true;
}

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();

// ---------------------------------------------------------------------------
//  INPUT
// ---------------------------------------------------------------------------
const input = { joyX: 0, joyY: 0, keys: new Set() };
const joyEl = $('joystick'), knobEl = $('joyKnob');
let joyPointer = null;
function joyStart(e) {
  if (joyPointer !== null) return;
  joyPointer = e.pointerId;
  try { joyEl.setPointerCapture && joyEl.setPointerCapture(e.pointerId); } catch (err) {}
  joyMove(e); e.preventDefault();
}
function joyMove(e) {
  if (e.pointerId !== joyPointer) return;
  const rect = $('joyBase').getBoundingClientRect();
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  const maxR = rect.width * 0.36;
  let dx = e.clientX - cx, dy = e.clientY - cy;
  const d = Math.hypot(dx, dy);
  if (d > maxR) { dx = dx / d * maxR; dy = dy / d * maxR; }
  knobEl.style.transform = `translate(${dx}px, ${dy}px)`;
  input.joyX = dx / maxR; input.joyY = dy / maxR;
  player.target = null; marker.visible = false;
  e.preventDefault();
}
function joyEnd(e) {
  if (e.pointerId !== joyPointer) return;
  joyPointer = null; input.joyX = 0; input.joyY = 0;
  knobEl.style.transform = 'translate(0px, 0px)';
}
joyEl.addEventListener('pointerdown', joyStart);
joyEl.addEventListener('pointermove', joyMove);
joyEl.addEventListener('pointerup', joyEnd);
joyEl.addEventListener('pointercancel', joyEnd);
joyEl.addEventListener('lostpointercapture', joyEnd);

window.addEventListener('keydown', (e) => {
  input.keys.add(e.code);
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();

  if ((e.code === 'Space' || e.code === 'KeyE') && seq && seq.idx === 3) { hitGhost(); }
  if ((e.code === 'Space' || e.code === 'KeyE') && minigame.active) { e.preventDefault(); mgPress(); }
});
window.addEventListener('keyup', (e) => input.keys.delete(e.code));

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const tapPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const tapHit = new THREE.Vector3();
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (seq && seq.idx === 3 && seq.t > 1.25) { hitGhost(); return; }
  if (tryQuestClick(e.clientX, e.clientY)) return;
  if (!state.started || seq) return;
  ndc.x = (e.clientX / window.innerWidth) * 2 - 1;
  ndc.y = -(e.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
  tapPlane.constant = -player.y;
  if (raycaster.ray.intersectPlane(tapPlane, tapHit)) {
    if (isAllowed(tapHit.x, tapHit.z)) {
      player.target = { x: tapHit.x, z: tapHit.z };
      marker.position.set(tapHit.x, groundY(tapHit.x, tapHit.z) + 0.15, tapHit.z);
      marker.visible = true;
    }
  }
});

// ---------------------------------------------------------------------------
//  CAMERA
// ---------------------------------------------------------------------------
const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
const wantPos = new THREE.Vector3();
const wantLook = new THREE.Vector3();
const camAnchor = new THREE.Vector3();
let camFrac = 1;
// Podíl cesty od hráče ke kameře, který není zablokovaný budovou (1 = celá).
function camOcclusionFrac(ax, ay, az, bx, by, bz) {
  if (!camBlockers.length) return 1;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.001) return 1;
  let best = 1;
  for (let i = 0; i < camBlockers.length; i++) {
    const b = camBlockers[i];
    let t0 = 0, t1 = 1;
    // slab metoda pro úsečku vs AABB
    if (Math.abs(dx) < 1e-6) { if (ax < b.x0 || ax > b.x1) continue; }
    else {
      let a = (b.x0 - ax) / dx, c = (b.x1 - ax) / dx;
      if (a > c) { const tmp = a; a = c; c = tmp; }
      if (a > t0) t0 = a; if (c < t1) t1 = c;
      if (t0 > t1) continue;
    }
    if (Math.abs(dy) < 1e-6) { if (ay < b.y0 || ay > b.y1) continue; }
    else {
      let a = (b.y0 - ay) / dy, c = (b.y1 - ay) / dy;
      if (a > c) { const tmp = a; a = c; c = tmp; }
      if (a > t0) t0 = a; if (c < t1) t1 = c;
      if (t0 > t1) continue;
    }
    if (Math.abs(dz) < 1e-6) { if (az < b.z0 || az > b.z1) continue; }
    else {
      let a = (b.z0 - az) / dz, c = (b.z1 - az) / dz;
      if (a > c) { const tmp = a; a = c; c = tmp; }
      if (a > t0) t0 = a; if (c < t1) t1 = c;
      if (t0 > t1) continue;
    }
    if (t0 > 0.0001 && t0 < best) best = t0;
  }
  return clamp(best - 0.45 / len, 0.1, 1);
}
function followCamera(dt, instant = false) {
  const w = window.innerWidth, h = window.innerHeight;
  const portrait = h > w * 1.05;
  const off = portrait ? [-9.4, 5.4, 0.8] : [-9.0, 5.0, 2.0];
  wantPos.set(player.x + off[0], player.y + off[1], player.z + off[2]);
  wantLook.set(player.x + 3.8, player.y + 1.55, player.z - 0.2);
  const k = instant ? 1 : 1 - Math.exp(-dt * 3.6);
  camPos.lerp(wantPos, k);
  camLook.lerp(wantLook, k);
  // kamera nesmí vjet do budovy — zkrať úsečku od hráče ke kameře před překážku
  camAnchor.set(player.x, player.y + 1.55, player.z);
  const rawFrac = camOcclusionFrac(camAnchor.x, camAnchor.y, camAnchor.z, camPos.x, camPos.y, camPos.z);
  if (instant || rawFrac < camFrac) camFrac = rawFrac; // těsnění okamžitě (žádné projíždění zdí)
  else camFrac += (rawFrac - camFrac) * (1 - Math.exp(-dt * 2.2));
  camera.position.copy(camAnchor).lerp(camPos, camFrac);
  // nikdy nepod terén
  const minY = terrainHeight(camera.position.x, camera.position.z) + 0.9;
  if (camera.position.y < minY) camera.position.y = minY;
  camera.lookAt(camLook);
}
function lerpKeys(keys, t) {
  // keys: [[t, [x,y,z]], ...] rostoucí t
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (t <= b[0]) {
      const u = easeInOut(clamp01((t - a[0]) / Math.max(1e-4, b[0] - a[0])));
      return [a[1][0] + (b[1][0] - a[1][0]) * u, a[1][1] + (b[1][1] - a[1][1]) * u, a[1][2] + (b[1][2] - a[1][2]) * u];
    }
  }
  return keys[keys.length - 1][1];
}

// ---------------------------------------------------------------------------
//  SEQUENCES (jednotlivé vzpomínky — bez textu)
// ---------------------------------------------------------------------------
let seq = null;

let _voiceNoise = null;
function _vNoise(ac) {
  if (_voiceNoise) return _voiceNoise;
  const len = Math.floor(ac.sampleRate * 1.2);
  _voiceNoise = ac.createBuffer(1, len, ac.sampleRate);
  const d = _voiceNoise.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return _voiceNoise;
}
// Cute lidské hlasové projevy (radost, myšlení, smutek, vyděšení, láska)
function cuteVoice(who, n = 1, emph = 1, mood = 'happy') {
  if (state.muted) return;
  if (mood === 'happy') {
    const f = who === 'a' ? (Math.random() > 0.35 ? 'girl_happy' : 'girl_giggle2') : 'boy_happy';
    if (playSfx(f, 0.55 * Math.min(1.2, emph))) return;
  } else if (mood === 'scared') {
    if (playSfx(who === 'a' ? 'girl_no' : 'boy_scream', 0.6 * Math.min(1.2, emph))) return;
  } else if (mood === 'love') {
    if (playSfx('kiss', 0.55 * Math.min(1.2, emph))) return;
  }
  const ac = audio(); if (!ac) return;
  const female = who === 'a';
  const base = female ? 300 : 155;
  const t0 = ac.currentTime + 0.02;
  if (mood === 'gasp') {
    const t = t0, dur = 0.24;
    const src = ac.createBufferSource(); src.buffer = _vNoise(ac);
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.setValueAtTime(800, t); bp.frequency.linearRampToValueAtTime(2100, t + 0.16); bp.Q.value = 1.6;
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.11 * emph, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp); bp.connect(g); connectOut(ac, g);
    src.start(t); src.stop(t + dur + 0.02);
    return;
  }
  let plan;
  if (mood === 'sad') plan = [{ d: 0.36, f0: 0.86, f1: 0.74, v: 0.14 }];
  else if (mood === 'think') plan = [{ d: 0.2, f0: 0.95, f1: 1.02, v: 0.12 }, { d: 0.26, f0: 1.02, f1: 1.24, v: 0.15 }];
  else if (mood === 'scared') plan = [{ d: 0.14, f0: 1.5, f1: 1.9, v: 0.17 }, { d: 0.16, f0: 1.9, f1: 1.35, v: 0.16 }, { d: 0.24, f0: 1.3, f1: 0.8, v: 0.14 }];
  else if (mood === 'love') plan = [{ d: 0.5, f0: 0.9, f1: 0.84, v: 0.13 }];
  else if (mood === 'wow') plan = [{ d: 0.3, f0: 0.9, f1: 1.35, v: 0.15 }];
  else { // happy: jupí / hihí — 2-3 stoupavé slabiky
    const k = Math.max(1, Math.min(n, 3));
    plan = [];
    for (let i = 0; i < k; i++) plan.push({ d: i === k - 1 ? 0.26 : 0.15, f0: i === 0 ? 1.0 : (k === 2 ? 1.22 : 1.12), f1: i === k - 1 ? 1.45 : 1.18, v: 0.16 });
  }
  let t = t0;
  for (const s of plan) {
    const o = ac.createOscillator(), o2 = ac.createOscillator();
    o.type = 'triangle'; o2.type = 'sawtooth';
    const f0 = base * s.f0, f1 = base * s.f1;
    for (const [os, mul] of [[o, 1], [o2, 1]]) {
      os.frequency.setValueAtTime(f0, t);
      os.frequency.exponentialRampToValueAtTime(f1, t + s.d * 0.8);
    }
    // lehké vibrato
    const lfo = ac.createOscillator(), lg = ac.createGain();
    lfo.frequency.value = 6.2; lg.gain.value = 7;
    lfo.connect(lg); lg.connect(o.frequency); lg.connect(o2.frequency);
    lfo.start(t); lfo.stop(t + s.d + 0.05);
    const f1b = ac.createBiquadFilter(), f2b = ac.createBiquadFilter();
    f1b.type = 'bandpass'; f1b.frequency.value = female ? 720 : 520; f1b.Q.value = 1.8;
    f2b.type = 'bandpass'; f2b.frequency.value = female ? 1400 : 1050; f2b.Q.value = 2.2;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(s.v * emph, t + 0.045);
    g.gain.exponentialRampToValueAtTime(s.v * 0.55 * emph, t + s.d * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + s.d);
    const og2 = ac.createGain(); og2.gain.value = 0.18;
    o.connect(f1b); o2.connect(og2); og2.connect(f2b);
    f1b.connect(g); f2b.connect(g);
    // tělo hlasu (plný tón)
    const og = ac.createGain(); og.gain.value = 0.45;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = female ? 2200 : 1600;
    o.connect(og); og.connect(lp); lp.connect(g);
    connectOut(ac, g);
    // dech
    const src = ac.createBufferSource(); src.buffer = _vNoise(ac);
    const nbp = ac.createBiquadFilter(); nbp.type = 'bandpass'; nbp.frequency.value = female ? 1800 : 1200; nbp.Q.value = 1.0;
    const ng = ac.createGain();
    ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(0.028 * emph, t + 0.04); ng.gain.exponentialRampToValueAtTime(0.0001, t + s.d);
    src.connect(nbp); nbp.connect(ng); connectOut(ac, ng);
    src.start(t); src.stop(t + s.d + 0.02);
    o.start(t); o.stop(t + s.d + 0.08); o2.start(t); o2.stop(t + s.d + 0.08);
    t += s.d + 0.06;
  }
}
// --- herní zvuky: ráčna, start motoru, duch, tlučení na dveře ---
function sfxRatchet() {
  if (state.muted) return;
  if (playSfx('wrench', 0.55)) return;
  const ac = audio(); if (!ac) return;
  const t = ac.currentTime + 0.005;
  for (let i = 0; i < 2; i++) {
    const tt = t + i * 0.055;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'square'; o.frequency.value = 1400 + i * 260;
    g.gain.setValueAtTime(0.0001, tt); g.gain.exponentialRampToValueAtTime(0.06, tt + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.04);
    o.connect(g); g.connect(ac.destination); o.start(tt); o.stop(tt + 0.05);
    const src = ac.createBufferSource(); src.buffer = _vNoise(ac);
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 2;
    const ng = ac.createGain(); ng.gain.setValueAtTime(0.0001, tt); ng.gain.exponentialRampToValueAtTime(0.05, tt + 0.003); ng.gain.exponentialRampToValueAtTime(0.0001, tt + 0.03);
    src.connect(bp); bp.connect(ng); ng.connect(ac.destination); src.start(tt); src.stop(tt + 0.04);
  }
}
function sfxEngine() {
  if (state.muted) return;
  if (playSfx('engine', 0.7)) return;
  const ac = audio(); if (!ac) return;
  const t = ac.currentTime + 0.02;
  const o = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain(), lp = ac.createBiquadFilter();
  o.type = 'sawtooth'; o.frequency.setValueAtTime(42, t); o.frequency.linearRampToValueAtTime(118, t + 0.55); o.frequency.linearRampToValueAtTime(95, t + 1.4);
  o2.type = 'square'; o2.frequency.setValueAtTime(21, t); o2.frequency.linearRampToValueAtTime(59, t + 0.55);
  lp.type = 'lowpass'; lp.frequency.setValueAtTime(320, t); lp.frequency.linearRampToValueAtTime(900, t + 0.6);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.16, t + 0.12);
  // přerušované „putt-putt“ na start
  for (let i = 0; i < 5; i++) g.gain.setValueAtTime(0.13 - i * 0.012, t + 0.25 + i * 0.18);
  g.gain.setValueAtTime(0.15, t + 1.25);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
  o.connect(lp); o2.connect(lp); lp.connect(g); g.connect(ac.destination);
  o.start(t); o2.start(t); o.stop(t + 2.3); o2.stop(t + 2.3);
}
function sfxGhostScream() {
  if (state.muted) return;
  if (playSfx('ghost_impact', 0.85)) { playSfx('ghost_wind', 0.55); setTimeout(() => playSfx('ghost_creature', 0.6), 250); return; }
  const ac = audio(); if (!ac) return;
  const t = ac.currentTime + 0.01;
  // kvílivý duch + kvílení větru
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(900, t); o.frequency.exponentialRampToValueAtTime(520, t + 0.35); o.frequency.exponentialRampToValueAtTime(160, t + 0.95);
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 3;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.14, t + 0.06); g.gain.exponentialRampToValueAtTime(0.1, t + 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.0);
  o.connect(bp); bp.connect(g); connectOut(ac, g);
  o.start(t); o.stop(t + 1.05);
  const src = ac.createBufferSource(); src.buffer = _vNoise(ac);
  const nbp = ac.createBiquadFilter(); nbp.type = 'bandpass'; nbp.frequency.setValueAtTime(500, t); nbp.frequency.linearRampToValueAtTime(2400, t + 0.3); nbp.frequency.linearRampToValueAtTime(700, t + 0.9); nbp.Q.value = 1.4;
  const ng = ac.createGain(); ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(0.12, t + 0.08); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.95);
  src.connect(nbp); nbp.connect(ng); connectOut(ac, ng);
  src.start(t); src.stop(t + 1.0);
}
function sfxKnock(i = 0) {
  if (state.muted) return;
  const ac = audio(); if (!ac) return;
  const t = ac.currentTime + 0.005;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = 'triangle'; o.frequency.setValueAtTime(95 - i * 5, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.14);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
  o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + 0.25);
  const src = ac.createBufferSource(); src.buffer = _vNoise(ac);
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
  const ng = ac.createGain(); ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(0.14, t + 0.006); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
  src.connect(lp); lp.connect(ng); ng.connect(ac.destination); src.start(t); src.stop(t + 0.12);
}

function drawSit(kind, frame) {
  const isA = kind === 'a';
  return pxTexture(64, 64, (ctx) => {
    const S = 2;
    const R = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x * S, y * S, w * S, h * S); };
    const skin = isA ? '#f6d6b8' : '#efc9a6';
    const sw = frame === 1 ? 1 : 0; // střídavé houpání nohou
    if (isA) {
      R(7, 8, 5, 14, '#e8c26a'); R(20, 8, 5, 14, '#e8c26a');
      R(6, 12, 3, 10, '#c99a45'); R(23, 12, 3, 10, '#c99a45');
      // stehna na sedadle, lýtka visí dolů, boty u země
      R(10, 17, 12, 4, '#2a2f45');
      R(9 + sw, 21, 4, 7, '#2a2f45'); R(19, 21, 4, 7, '#2a2f45');
      R(8 + sw, 28, 5, 3, '#4a2f22'); R(19, 28, 5, 3, '#4a2f22');
      // vínový kabát
      R(11, 9, 10, 9, '#7a2333'); R(10, 12, 2, 6, '#63202c'); R(20, 12, 2, 6, '#63202c');
      // ruce složené v klíně
      R(12, 16, 8, 2, '#7a2333'); R(13, 18, 6, 2, skin);
      // smetanová šála
      R(11, 8, 10, 2, '#efe3c4'); R(15, 10, 2, 5, '#efe3c4');
      // hlava
      R(12, 3, 8, 7, skin);
      R(11, 5, 2, 6, '#e8c26a'); R(19, 5, 2, 6, '#e8c26a');
      R(13, 6, 1, 2, '#3d5a6e'); R(18, 6, 1, 2, '#3d5a6e');
      R(12, 8, 1, 1, '#e8a0a0'); R(19, 8, 1, 1, '#e8a0a0');
      R(15, 8, 3, 1, frame ? '#c46a6a' : '#a5585c');
      // černá pletená čepice s bambulí
      R(11, 0, 10, 4, '#25252d'); R(11, 3, 10, 1, '#3a3a46'); R(15, 0, 2, 1, '#e8e0d0');
    } else {
      // tmavé kudrny
      R(9, 2, 14, 4, '#3a2a1a'); R(8, 4, 4, 5, '#4a3520'); R(20, 4, 4, 5, '#4a3520');
      R(10, 1, 4, 2, '#4a3520'); R(16, 1, 4, 2, '#33241a');
      // džíny
      R(10, 17, 12, 4, '#2b3550');
      R(9 + sw, 21, 4, 7, '#2b3550'); R(19, 21, 4, 7, '#2b3550');
      R(8 + sw, 28, 5, 3, '#3a2a1c'); R(19, 28, 5, 3, '#3a2a1c');
      // tmavá péřovka
      R(10, 9, 12, 9, '#2f3749'); R(9, 11, 2, 8, '#20263a'); R(21, 11, 2, 8, '#20263a');
      R(11, 13, 10, 1, '#3e485e'); R(11, 16, 10, 1, '#3e485e');
      // ruka v klíně
      R(12, 17, 8, 2, '#2f3749'); R(14, 19, 5, 2, skin);
      // šála
      R(12, 8, 8, 2, '#d9a441'); R(15, 10, 2, 5, '#c7932f');
      // hlava
      R(12, 3, 8, 7, skin);
      R(13, 6, 1, 2, '#2b2b2b'); R(18, 6, 1, 2, '#2b2b2b');
      R(15, 8, 3, 1, frame ? '#a5585c' : '#8a4a4e');
    }
  });
}
let sitFramesA = null, sitFramesM = null, bouquetSprite = null, brokenHeartSprite = null;
function initParkSprites() {
  if (sitFramesA) return;
  sitFramesA = [0, 1].map(f => new THREE.MeshBasicMaterial({ map: drawSit('a', f), transparent: true, alphaTest: 0.45, side: THREE.DoubleSide }));
  sitFramesM = [0, 1].map(f => new THREE.MeshBasicMaterial({ map: drawSit('m', f), transparent: true, alphaTest: 0.45, side: THREE.DoubleSide }));
  const bTex = pxTexture(24, 28, (ctx) => {
    ctx.clearRect(0, 0, 24, 28);
    ctx.fillStyle = '#efe3c4'; ctx.beginPath(); ctx.moveTo(6, 16); ctx.lineTo(18, 16); ctx.lineTo(15, 27); ctx.lineTo(9, 27); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d8c8a2'; ctx.fillRect(13, 17, 3, 9);
    ctx.fillStyle = '#7a2333'; ctx.fillRect(8, 20, 8, 1);
    ctx.fillStyle = '#3e7a3e'; ctx.fillRect(11, 9, 2, 9); ctx.fillRect(7, 11, 2, 7); ctx.fillRect(15, 11, 2, 7);
    ctx.fillStyle = '#5aa04f'; ctx.fillRect(5, 13, 4, 2); ctx.fillRect(16, 14, 4, 2);
    const tul = (x, y, c1, c2) => { ctx.fillStyle = c1; ctx.fillRect(x, y, 6, 7); ctx.fillRect(x + 1, y - 2, 2, 3); ctx.fillRect(x + 3, y - 1, 2, 3); ctx.fillStyle = c2; ctx.fillRect(x + 2, y, 2, 4); };
    tul(9, 3, '#ff6b7a', '#ff9aa6'); tul(3, 6, '#ff8fab', '#ffc0cf'); tul(15, 6, '#ffd166', '#ffe9a6');
  });
  bouquetSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: bTex, transparent: true, alphaTest: 0.3 }));
  bouquetSprite.scale.set(1.05, 1.25, 1); bouquetSprite.visible = false; scene.add(bouquetSprite);
  // zlomené srdce — vizuální znak rozchodu (bez slov)
  const hTex = pxTexture(26, 24, (ctx) => {
    ctx.clearRect(0, 0, 26, 24);
    const half = (flip) => {
      ctx.save(); if (flip) { ctx.translate(26, 0); ctx.scale(-1, 1); }
      ctx.fillStyle = '#ff6b8a';
      ctx.beginPath(); ctx.moveTo(1, 8); ctx.arc(5, 8, 4, Math.PI, 0); ctx.lineTo(9, 7); ctx.lineTo(11, 10); ctx.lineTo(9, 13); ctx.lineTo(12, 16); ctx.lineTo(9, 19); ctx.lineTo(7, 22); ctx.lineTo(1, 15); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffb3c4'; ctx.fillRect(3, 6, 4, 2);
      ctx.restore();
    };
    ctx.save(); ctx.translate(2, 1); ctx.rotate(-0.12); half(false); ctx.restore();
    ctx.save(); ctx.translate(24, 1); ctx.rotate(0.12); half(true); ctx.restore();
  });
  brokenHeartSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: hTex, transparent: true, depthWrite: false, opacity: 0.9 }));
  brokenHeartSprite.scale.set(1.5, 1.4, 1); brokenHeartSprite.visible = false; scene.add(brokenHeartSprite);
}

const SEQ = [
  { // 0 — Javorník: noční výšlap na vrchol
    dur: 6.2,
    camP: [[0, [-10.5, 5.2, 10.5]], [0.45, [-5.0, 5.6, 11.0]], [1, [2.8, 4.0, 9.0]]],
    camL: [[0, [0, 1.6, -0.4]], [0.45, [0.4, 1.5, -0.4]], [1, [1.0, 1.5, -0.6]]],
    music() { melody([392, 440, 523, 587, 659, 784, 659, 587, 523], 0.22, 'triangle', 0.05); },
    update(t, d, f) {
      const z = ZONES[0], base = MOUNTAIN_H;
      // přiblížení druhé postavy (Martin) k Adélce
      companion.visible = true;
      martinActor.grp.visible = true;
      const cx = z.x + 1.1, cz = z.z + 0.55;
      companion.x = cx; companion.z = cz; companion.y = groundY(cx, cz);
      // světlo nahoře se rozzáří
      if (f.topGlow) f.topGlow.material.opacity = 0.45 + smooth01(t / 1.5) * 0.45 + Math.sin(t * 2) * 0.06;
      if (t > 0.4 && !f.b1) { f.b1 = true; spawnBurst({ x: z.x, y: base + 1.6, z: z.z - 0.6 }, 'snow', 60); spawnBurst({ x: z.x, y: base + 2.2, z: z.z - 0.8 }, 'sparks', 50); }
      if (t > 1.4 && !f.s1) { f.s1 = true; fireShootingStar(new THREE.Vector3(z.x - 8, base + 12, -18), new THREE.Vector3(z.x + 6, base + 9, -24)); }
      if (t > 2.6 && !f.h1) { f.h1 = true; spawnBurst({ x: z.x + 0.4, y: base + 2.4, z: z.z + 0.2 }, 'hearts', 46); }
      if (t > 3.4 && !f.s2) { f.s2 = true; fireShootingStar(new THREE.Vector3(z.x + 9, base + 13, -20), new THREE.Vector3(z.x - 4, base + 10.5, -26)); }
      if (t > 4.2 && !f.h2) { f.h2 = true; spawnBurst({ x: z.x + 0.8, y: base + 2.0, z: z.z + 0.4 }, 'sparks', 60); }
    },
  },
  { // 1 — Brno: koncert a odpoledne spolu
    dur: 5.8,
    camP: [[0, [-2.2, 2.7, 9.8]], [0.35, [-1.4, 2.6, 9.4]], [0.75, [-0.2, 2.5, 9.0]], [1, [0.6, 2.4, 8.6]]],
    camL: [[0, [0.0, 2.3, -0.6]], [0.35, [0.0, 2.3, -1.2]], [0.75, [0.0, 2.3, -2.2]], [1, [0.0, 2.2, -2.0]]],
    music() { if (state.started && !state.muted) playSfx('choir', 1.0); melody([523, 659, 784, 1047, 784, 659, 784, 1047], 0.17, 'triangle', 0.04); setTimeout(() => melody([392, 523, 659, 784], 0.3, 'triangle', 0.035), 900); },
    update(t, d, f) {
      const z = ZONES[1];
      const on = smooth01(t / 0.7);
      f.wins.forEach((m, i) => m.color.setHex(t > 0.15 + i * 0.12 ? 0xffd98a : 0x3a3148));
      f.marqueeMat.color.setHex(t > 0.3 ? 0xffffff : 0x8a7a70);
      f.bulbs.forEach((bm, i) => { const lit = t > 0.3 + i * 0.06; bm.color.setHex(lit ? ((Math.floor(t * 6 + i) % 2) ? 0xffe27a : 0xff8fab) : 0x6b5a4a); });
      f.glow.material.opacity = 0.35 + on * 0.35;
      f.spotA.material.opacity = on * (0.6 + Math.sin(t * 4) * 0.15);
      f.spotB.material.opacity = on * (0.6 + Math.sin(t * 4 + 2) * 0.15);
      // Martin se objeví u pódia a přistoupí k Adélce
      companion.visible = true; martinActor.grp.visible = true;
      const tx = z.x + 2.3, tz = z.z - 0.6;
      const u = smooth01((t - 0.3) / 1.0);
      companion.x = z.x + 2.6 + (tx - z.x - 2.6) * 0;
      companion.z = tz;
      companion.x = z.x + 2.5; // stojí vedle pódia
      companion.y = 0;
      if (t > 0.6 && !f.n1) { f.n1 = true; for (let i = 0; i < 3; i++) spawnBurst({ x: z.x - 1 + i * 1.2, y: 2.8, z: z.z - 2.2 }, 'sparks', 34); }
      if (t > 1.8 && !f.h1) { f.h1 = true; spawnBurst({ x: z.x + 0.3, y: 2.2, z: z.z - 0.8 }, 'hearts', 60); }
      if (t > 3.1 && !f.h2) { f.h2 = true; spawnBurst({ x: z.x + 1.4, y: 2.6, z: z.z - 1.2 }, 'sparks', 60); spawnBurst({ x: z.x + 0.4, y: 2.4, z: z.z - 0.4 }, 'hearts', 40); }
    },
  },
  { // 2 — odloučení: Adélka sama v dešti na lavičce, Martin přichází s kytkou → smíření
    dur: 12.2,
    camP: [[0, [-7.0, 3.8, 5.4]], [0.22, [-3.6, 3.2, 4.6]], [0.5, [-2.8, 2.9, 4.2]], [0.75, [1.2, 2.9, 4.4]], [1, [4.4, 3.5, 5.8]]],
    camL: [[0, [1.0, 1.4, -5.4]], [0.22, [1.0, 1.5, -7.0]], [0.5, [1.0, 1.4, -7.0]], [0.75, [1.2, 1.5, -6.8]], [1, [1.2, 2.1, -6.6]]],
    music() {
      melody([294, 349, 392, 330, 294], 0.4, 'sine', 0.032);
      setTimeout(() => melody([330, 392, 440, 523, 659], 0.35, 'sine', 0.03), 2600);
      setTimeout(() => melody([392, 494, 587, 659, 784, 988], 0.24, 'triangle', 0.045), 7200);
    },
    update(t, d, f) {
      const z = ZONES[2];
      initParkSprites();
      const sx = seq.start ? seq.start.x : player.x, sz = seq.start ? seq.start.z : player.z;
      const BZ = z.z - 7.15;
      const AX = z.x + 0.7;
      // 1) Adélka sama dojde k lavičce a sedne si (0–1.4)
      if (t < 1.4) {
        const u = smooth01(t / 1.3);
        player.x = sx + (AX - sx) * u; player.z = sz + (BZ - sz) * u;
        adelActor.grp.position.set(player.x, 0, player.z);
        adelActor.sprite.material = adelFrames[(Math.floor(t * 10) % 3) + 1] || adelFrames[0];
        adelActor.sprite.scale.set(1, 1, 1); adelActor.sprite.rotation.z = 0;
      } else if (t < 10.6) {
        // sedí na lavičce — jemně se pohupuje a hraje si ruce v klíně
        player.x = AX; player.z = BZ;
        adelActor.sprite.material = sitFramesA[Math.floor(t * 2.4) % 2];
        adelActor.sprite.scale.set(0.95, 0.95, 1);
        adelActor.grp.position.set(player.x, -0.05 + Math.sin(t * 2.1) * 0.015, player.z);
      } else {
        // vstane a postaví se před lavičku (ne do ní)
        player.x = z.x + 1.0; player.z = z.z - 6.0;
        adelActor.sprite.material = adelFrames[0];
        adelActor.sprite.scale.set(1, 1, 1);
        adelActor.grp.position.set(player.x, Math.abs(Math.sin(t * 6)) * 0.03, player.z);
      }
      player.y = 0;
      // 2) Martin zpočátku nikde; po pár sekundách přijde zleva s kytkou
      let mx = z.x - 9.5, mz = z.z - 1.4;
      if (t > 4.8) {
        const u = smooth01((t - 4.8) / 2.2);
        mx = (z.x - 9.5) + ((z.x + 1.78) - (z.x - 9.5)) * u;
        mz = (z.z - 1.4) + (BZ - (z.z - 1.4)) * u;
        companion.visible = true; martinActor.grp.visible = true;
        if (t < 7.0) {
          companion.frame = (Math.floor(t * 9) % 3) + 1;
          martinActor.sprite.material = martinFramesBack[companion.frame] || martinFramesBack[0];
          martinActor.sprite.scale.set(1, 1, 1); martinActor.sprite.rotation.z = 0;
          martinActor.grp.position.set(mx, 0, mz);
        } else if (t < 10.6) {
          martinActor.sprite.material = sitFramesM[Math.floor(t * 2.4) % 2];
          martinActor.sprite.scale.set(0.95, 0.95, 1);
          martinActor.grp.position.set(z.x + 1.78, -0.05 + Math.sin(t * 2.1 + 1) * 0.015, BZ);
        } else {
          martinActor.sprite.material = martinFrames[(Math.floor(t * 7) % 2) ? 1 : 0];
          martinActor.sprite.scale.set(1, 1, 1);
          martinActor.grp.position.set(z.x + 1.7, 0, z.z - 6.0);
        }
        companion.x = mx; companion.z = mz; companion.y = 0;
      } else {
        companion.visible = false; martinActor.grp.visible = false;
      }
      // zlomené srdce nad Adélkou (vizuálně rozchod, bez slov)
      if (brokenHeartSprite) {
        const showBH = t > 0.4 && t < 6.9;
        brokenHeartSprite.visible = showBH;
        if (showBH) {
          brokenHeartSprite.position.set(player.x, 3.35 + Math.sin(t * 1.8) * 0.06, player.z);
          brokenHeartSprite.material.opacity = (t > 6.2 ? 1 - smooth01((t - 6.2) / 0.7) : 0.92) * (0.82 + Math.sin(t * 2.4) * 0.1);
          brokenHeartSprite.scale.set(1.45 + Math.sin(t * 2.0) * 0.06, 1.38 + Math.sin(t * 2.0) * 0.05, 1);
        }
      }
      if (t > 2.6 && !f.v1) { f.v1 = true; if (!state.muted) cuteVoice('a', 1, 0.75, 'sad'); }
      // kytička: v jeho ruce, pak u Adélky
      if (bouquetSprite) {
        let bv = false;
        if (t >= 5.2 && t < 7.3) { bv = true; bouquetSprite.position.set(mx + 0.55, 1.35 + Math.sin(t * 8) * 0.03, mz + 0.15); }
        else if (t >= 7.3 && t < 10.4) { bv = true; bouquetSprite.position.set(z.x + 1.25, 1.55 + Math.sin(t * 2) * 0.03, BZ + 0.15); }
        bouquetSprite.visible = bv;
      }
      // mrak a déšť mizí, když přijde s kytkou
      const uRain = smooth01((t - 7.0) / 2.0);
      if (f.cloud) {
        f.cloud.position.y = uRain * 9; f.cloud.position.x = -uRain * 5;
        f.cloudMat.opacity = 0.95 * (1 - uRain);
        f.cloud.visible = t < 9.2;
      }
      const uSun = smooth01((t - 7.2) / 2.0);
      if (f.sun) f.sun.material.opacity = uSun * (0.78 + Math.sin(t * 1.4) * 0.06);
      if (f.flowers) f.flowers.forEach((fl, i) => {
        const grow = smooth01((t - 7.0 - (i % 9) * 0.1) / 1.6);
        const sc = 0.16 + grow * 0.84;
        const b = fl.userData.base || [0.9, 1.35];
        fl.scale.set(b[0] * sc, b[1] * sc, 1);
      });
      if (f.rainbow) f.rainbow.material.opacity = smooth01((t - 8.2) / 1.6) * 0.9;
      if (f.heart) f.heart.material.opacity = 0.35 + uSun * 0.4 + Math.sin(t * 3.4) * 0.15;
      // smutný obláček nad Adélkou
      if (f.sadA) {
        f.sadA.visible = t < 7.9;
        f.sadA.material.opacity = Math.max(0, 0.95 - smooth01((t - 7.0) / 1.0));
        f.sadA.position.set(player.x, (t < 1.4 ? 2.9 : 3.25) + Math.sin(t * 2) * 0.05, player.z);
      }
      if (f.sadB) f.sadB.visible = false;
      if (t > 2.5 && !f.m1) { f.m1 = true; if (!state.muted) beep(330, 0.4, 'sine', 0.03, 0, -60); }
      if (t > 7.2 && !f.h1) { f.h1 = true; spawnBurst({ x: z.x + 1.25, y: 2.1, z: BZ }, 'hearts', 7); if (!state.muted) { cuteVoice('m', 2, 0.85, 'happy'); setTimeout(() => cuteVoice('a', 2, 0.9, 'happy'), 260); } }
      if (t > 8.0 && !f.h2) { f.h2 = true; spawnBurst({ x: AX, y: 2.4, z: BZ }, 'sparks', 50); }
      if (t > 9.4 && !f.h3) { f.h3 = true; spawnBurst({ x: z.x + 3.4, y: 3.4, z: BZ - 1.2 }, 'hearts', 50); }
    },
  },
  { // 3 — strašidelný dům: bouchání na dveře → duch vyskočí jako jumpscare → Adélka ho 3× praští → zaleze
    dur: 40,
    camP: [[0, [-8.2, 3.0, 7.8]], [0.03, [-6.2, 2.4, 6.8]], [0.045, [-4.6, 2.1, 5.9]], [0.3, [-3.6, 2.0, 5.6]]],
    camL: [[0, [0, 2.3, -3.0]], [0.03, [0, 2.1, -2.6]], [0.045, [0, 1.9, -2.4]], [0.3, [0, 1.9, -2.3]]],
    music() { if (!state.muted) { beep(98, 0.5, 'sine', 0.05, 0, -50); } },
    update(t, d, f) {
      const z = ZONES[3];
      if (f.boss) f.boss.visible = false;
      if (f.winMats) f.winMats.forEach(m => m.color.setHex(Math.sin(t * 18) > 0.3 ? 0x8fe3a8 : 0x3a6a58));
      // --- fáze 1: bouchání na dveře (0–1.6 s) ---
      if (t <= 1.6) {
        const knocks = [0.15, 0.6, 1.05, 1.4];
        f.knock = f.knock || 0;
        while (f.knock < knocks.length && t >= knocks[f.knock]) {
          const kk = knocks[f.knock];
          f.knockT = t;
          if (!state.muted) sfxKnock(f.knock);
          if (f.doorGlow) { f.doorGlow.material.opacity = 0.7; }
          f.knock++;
        }
        if (f.door) {
          const dtk = t - (f.knockT === undefined ? -9 : f.knockT);
          const jolt = dtk >= 0 && dtk < 0.28 ? Math.sin((dtk / 0.28) * Math.PI) : 0;
          f.door.position.z = -2.75 + jolt * 0.55;
          f.door.rotation.z = Math.sin(dtk * 55) * 0.05 * (1 - dtk / 0.28) * (jolt > 0 ? 1 : 0);
          f.door.rotation.y = 0;
          if (f.doorGlow) f.doorGlow.material.opacity = Math.max(f.doorGlow.material.opacity, 0.18 + jolt * 0.55);
        }
        if (f.ghost) f.ghost.visible = false;
        const fb = document.getElementById('fightBtn'); if (fb) fb.classList.add('hidden');
        return;
      }
      // --- fáze 2: dveře vyletí, duch vyskočí (1.6 s) ---
      if (!seq.jump) {
        seq.jump = true;
        flashScreen();
        document.getElementById('app').classList.add('shake');
        setTimeout(() => document.getElementById('app').classList.remove('shake'), 520);
        if (navigator.vibrate) { try { navigator.vibrate([120, 50, 220]); } catch (e) {} }
        if (!state.muted) {
          sfxGhostScream();
          cuteVoice('a', 1, 1.0, 'scared'); setTimeout(() => cuteVoice('m', 1, 0.95, 'scared'), 140);
        }
        if (f.doorGlow) f.doorGlow.material.opacity = 0.95;
        spawnBurst({ x: z.x, y: 1.6, z: z.z - 2.4 }, 'sparks', 40);
      }
      if (!f.ghost) return;
      companion.visible = true; martinActor.grp.visible = true;
      companion.x = z.x - 3.8; companion.z = -0.2; companion.y = 0;
      const popT = t - 1.6;
      const sinceHit = t - (seq.hitTime === undefined ? -99 : seq.hitTime);
      const flee = (seq.hits >= 3 && sinceHit > 0.45);
      if (!flee) {
        if (f.door) {
          const u = clamp01(popT / 0.35);
          f.door.rotation.y = -1.15 * u;
          f.door.position.z = -2.75 - u * 0.3;
          f.door.rotation.z = 0;
        }
        const pop = smooth01(popT / 0.32);
        const recoil = sinceHit < 0.28 ? Math.sin(sinceHit * 34) * 0.4 : 0;
        const sc = 2.2 - (seq.hits || 0) * 0.42;
        f.ghost.visible = true;
        f.ghost.scale.set(sc, sc * 1.25, 1);
        f.ghost.material.opacity = 1;
        f.ghost.position.set((-2.1 * pop + recoil) + Math.sin(t * 7) * 0.06, 1.1 + 1.1 * pop + Math.sin(t * 5.2) * 0.12, -2.1 + 2.6 * pop);
      } else {
        const u = clamp01(sinceHit / 1.5);
        f.ghost.visible = u < 1;
        f.ghost.position.set(-2.1 + 2.1 * u, 2.25 - 1.0 * u + Math.sin(t * 9) * 0.05, 0.5 + (-2.6 - 0.5) * u);
        f.ghost.material.opacity = 1 - u;
        f.ghost.scale.set(2.2 * (1 - u * 0.7), 2.75 * (1 - u * 0.7), 1);
        if (f.door) f.door.rotation.y = -1.15 * (1 - smooth01((u - 0.55) / 0.45));
        if (u >= 1 && !f.closed) {
          f.closed = true; f.ghost.visible = false;
          if (f.door) { f.door.rotation.y = 0; f.door.position.z = -2.75; f.door.rotation.z = 0; }
          if (f.doorGlow) f.doorGlow.material.opacity = 0.1;
        }
        if (sinceHit > 1.9) { endSeq(); return; }
      }
      const fb = document.getElementById('fightBtn');
      if (fb) fb.classList.toggle('hidden', !(t > 2.1 && !flee));
    },
  },
  { // 4 — Picasso: kontrolka, výfuk a táborák
    dur: 6.0,
    camP: [[0, [-8.6, 3.8, 9.2]], [0.45, [-5.8, 3.4, 8.8]], [0.8, [2.0, 3.0, 8.8]], [1, [4.4, 2.8, 8.0]]],
    camL: [[0, [0, 1.9, -2.6]], [0.45, [0.2, 1.9, -2.4]], [0.8, [2.4, 1.4, 0.8]], [1, [3.2, 1.3, 1.6]]],
    music() { melody([330, 392, 494, 587, 659, 587, 494, 587, 659], 0.2, 'triangle', 0.048); },
    update(t, d, f) {
      const z = ZONES[4];
      // kontrolka bliká a pak zhasne (spraveno)
      if (t > 0.5 && !f.startSnd) { f.startSnd = true; if (!state.muted) playSfx('engine', 0.85); }
      if (f.engineLight) {
        if (t < 1.2) { f.engineLight.visible = Math.sin(t * 28) > 0; f.engMat.color.setHex(0xffb347); }
        else if (t < 1.9) { f.engineLight.visible = Math.sin(t * 12) > 0; f.engMat.color.setHex(0x8fe3a8); }
        else { f.engineLight.visible = false; }
      }
      if (t > 1.9 && !f.b1) { f.b1 = true; spawnBurst({ x: z.x + 0.9, y: 2.7, z: z.z - 2.9 }, 'sparks', 55); }
      if (f.flame) {
        const flare = t > 1.5 ? smooth01((t - 1.5) / 0.6) : 0;
        f.flame.material.opacity = 0.6 + flare * 0.35 + Math.sin(t * 11) * 0.08;
        f.flame.scale.setScalar(2.2 + flare * 0.9 + Math.sin(t * 7) * 0.15);
      }
      if (t > 2.4 && !f.pop) { f.pop = true; const p = f.exhaustPos; spawnBurst({ x: z.x + p.x, y: 0.4, z: z.z + p.z }, 'sparks', 36); }
      if (t > 3.0 && !f.lv) { f.lv = true; spawnBurst({ x: z.x + 2.8, y: 2.6, z: z.z - 1.2 }, 'leaves', 55); }
      if (t > 3.8 && !f.h1) { f.h1 = true; spawnBurst({ x: z.x + 3.2, y: 1.6, z: z.z + 1.6 }, 'hearts', 50); }
      companion.visible = true; martinActor.grp.visible = true;
      const cu = smooth01((t - 1.2) / 1.4);
      companion.x = z.x - 1.2 + cu * 2.4;
      companion.z = z.z + 1.8 + cu * 0.3;
      companion.y = 0;
    },
  },
  { // 5 — Vánoce: jen my dva šťastní, světýlka, dárky, pusinka a objetí
    dur: 10.6,
    camP: [[0, [-6.2, 3.6, 9.8]], [0.3, [-4.4, 3.2, 9.2]], [0.55, [-1.6, 3.0, 8.8]], [0.8, [0.8, 3.6, 10.8]], [1, [2.2, 4.6, 13.4]]],
    camL: [[0, [0, 1.8, -2.8]], [0.3, [-0.2, 1.7, -2.4]], [0.55, [-0.1, 1.55, -2.1]], [0.8, [0, 1.8, -2.4]], [1, [0, 2.2, -2.8]]],
    music() {
      melody([392, 494, 587, 784, 659, 784, 988, 784, 988, 1175], 0.18, 'triangle', 0.042);
      setTimeout(() => melody([294, 392, 494, 587, 494, 659, 784, 659, 784, 988], 0.32, 'sine', 0.038), 600);
    },
    update(t, d, f) {
      const z = ZONES[5];
      adelActor.sprite.material = adelFrames[0];
      if (f.ornMats) f.ornMats.forEach((m, i) => {
        if (t > 0.15 + i * 0.07) m.color.setHex([0xff8fab, 0xffd166, 0x8fd3ff, 0x8fe3a8, 0xff6b7a][i % 5]);
      });
      if (f.star) f.star.material.opacity = 0.45 + smooth01(t / 1.2) * 0.55 + Math.sin(t * 3) * 0.1;
      if (t > 0.9 && !f.lightFlash) { f.lightFlash = true; flashScreen(); }
      const bursts = [[1.0, 0, 3.4], [2.0, -3.5, 6.2], [3.0, 3.5, 6.8], [5.6, -3.6, 7.2], [7.2, 3.6, 7.6]];
      bursts.forEach(([bt, bx, by], i) => {
        const key = 'fw' + i;
        if (t > bt && !f[key]) {
          f[key] = true;
          spawnBurst({ x: z.x + bx, y: by, z: z.z - 5.0 }, i % 2 ? 'hearts' : 'sparks', 70);
          if (!state.muted) melody([523 + i * 40, 784 + i * 30, 1047], 0.1, 'sine', 0.03);
        }
      });
      if (t > 1.2 && !f.c1) { f.c1 = true; spawnBurst({ x: z.x, y: 2.2, z: z.z - 2.4 }, 'hearts', 70); }
      companion.visible = true; martinActor.grp.visible = true;
      const sx = seq.start ? seq.start.x : player.x, sz = seq.start ? seq.start.z : player.z;
      const PX = z.x - 0.15, PZ = z.z - 1.42;
      const CX = z.x + 0.55, CZ = z.z - 1.46;
      // 1) oba dojdou před stromek
      const u0 = smooth01(t / 1.6);
      const pxx = sx + (PX - sx) * u0, pzz = sz + (PZ - sz) * u0;
      player.x = pxx; player.z = pzz; player.y = 0;
      companion.x = z.x + 2.6 + (CX - (z.x + 2.6)) * u0;
      companion.z = z.z - 0.4 + (CZ - (z.z - 0.4)) * u0;
      companion.y = 0;
      // 2) šťastné poskakování
      let hop = 0;
      if (t > 1.4 && t < 3.6) hop = Math.abs(Math.sin((t - 1.4) * 4.2)) * 0.09;
      player.bob = hop; companion.bob = hop;
      adelActor.grp.position.set(player.x, hop, player.z);
      adelActor.sprite.position.y = 1.3 + Math.sin(t * 3) * 0.02;
      martinActor.grp.position.set(companion.x, hop + companion.y, companion.z);
      // 3) přiblížení, pusinka (4.3 s) a objetí
      const lean = 0;
      const sway = t > 4.4 ? Math.sin((t - 4.4) * 1.5) * 0.025 : 0;
      adelActor.sprite.rotation.z = -(lean + sway);
      martinActor.sprite.rotation.z = (lean + sway);
      if (t > 3.6 && t < 4.5) {
        companion.x = CX + (PX + 0.32 - CX) * smooth01((t - 3.6) / 0.8);
      }
      if (t > 4.3 && !f.kiss) {
        f.kiss = true;
        if (!state.muted) { cuteVoice('a', 1, 0.85, 'love'); setTimeout(() => cuteVoice('m', 1, 0.85, 'love'), 260); }
        spawnBurst({ x: z.x + 0.05, y: 2.35, z: z.z - 2.3 }, 'hearts', 90);
        spawnBurst({ x: z.x + 0.05, y: 2.6, z: z.z - 2.5 }, 'sparks', 60);
      }
      if (t > 4.4) {
        // jemné srdíčko mezi nimi a hřejivá záře objetí
        if (!f.kissGlow) {
          f.kissGlow = makeGlowSprite('#ff9ab0', 2.6, 0);
          scene.add(f.kissGlow);
        }
        f.kissGlow.position.set(z.x + 0.05, 2.45 + Math.sin(t * 1.8) * 0.06, z.z - 2.35);
        f.kissGlow.material.opacity = 0.35 + smooth01((t - 4.4) / 1.2) * 0.3 + Math.sin(t * 2.6) * 0.08;
        f.kissGlow.scale.setScalar(2.2 + Math.sin(t * 2.2) * 0.25);
      }
      if (t > 5.2 && !f.hh1) { f.hh1 = true; spawnBurst({ x: z.x + 0.05, y: 2.6, z: z.z - 2.0 }, 'hearts', 45); }
      if (t > 7.0 && !f.hh2) { f.hh2 = true; spawnBurst({ x: z.x - 1.2, y: 3.2, z: z.z - 2.6 }, 'hearts', 30); }
      if (t > 8.6 && !f.hh3) { f.hh3 = true; spawnBurst({ x: z.x + 1.2, y: 3.4, z: z.z - 2.6 }, 'hearts', 30); }
    },
  },
];

function triggerSeq(idx) {
  seq = { idx, t: 0, fired: {}, start: { x: player.x, z: player.z } };
  try { keys.clear(); } catch (e) {}
  adelActor.sprite.material = adelFrames[0]; adelActor.sprite.scale.set(1, 1, 1); adelActor.sprite.rotation.z = 0;
  martinActor.sprite.material = martinFrames[0]; martinActor.sprite.scale.set(1, 1, 1); martinActor.sprite.rotation.z = 0;
  if (fadeEl) {
    fadeEl.style.transition = 'none'; fadeEl.style.opacity = '0.5';
    requestAnimationFrame(() => { fadeEl.style.transition = 'opacity 0.45s ease-out'; fadeEl.style.opacity = '0'; });
  }
  document.body.classList.add('cinema');
  input.joyX = 0; input.joyY = 0; player.target = null; marker.visible = false;
  knobEl.style.transform = 'translate(0px, 0px)';
  SEQ[idx].music && SEQ[idx].music();
  if (idx === 2) save(); // kvůli klidnému průběhu
}
function endSeq() {
  const idx = seq.idx;
  state.progress = Math.max(state.progress, idx + 1);
  save();
  updateProgressHUD();
  if (idx < ZONES.length - 1) {
    const gate = gates[idx];
    if (gate) { gate.open = true; gate.t = 0; spawnBurst({ x: gateX(idx), y: 2.6, z: 0 }, 'sparks', 70); }
  }
  document.body.classList.remove('cinema');
  try { keys.clear(); } catch (e) {}
  const fb = document.getElementById('fightBtn'); if (fb) fb.classList.add('hidden');
  if (idx === 3) { const f = fx[ZONES[3].id]; if (f && f.ghost) f.ghost.visible = false; }
  seq = null;
  if (state.started && !state.muted && idx !== 5) {
    cuteVoice('a', 2, 0.95, 'happy');
    setTimeout(() => cuteVoice('m', 2, 0.9, 'happy'), 230);
  }
  if (idx === 2) {
    const z2 = ZONES[2];
    // oba se postaví PŘED lavičku, aby se s nimi dalo volně hýbat
    player.x = z2.x + 1.0; player.z = z2.z - 6.0;
    companion.x = z2.x + 1.7; companion.z = z2.z - 6.0; companion.y = 0;
    adelActor.sprite.material = adelFrames[0]; adelActor.sprite.scale.set(1, 1, 1); adelActor.sprite.rotation.z = 0;
    adelActor.grp.position.set(player.x, 0, player.z);
    martinActor.sprite.material = martinFrames[0]; martinActor.sprite.scale.set(1, 1, 1); martinActor.sprite.rotation.z = 0;
    companion.visible = true; martinActor.grp.visible = true;
    if (bouquetSprite) bouquetSprite.visible = false;
    document.body.classList.remove('seqhint');
  }
  // po vzpomínce zůstává Martin s Adélkou
  companion.visible = true; martinActor.grp.visible = true;
  if (idx === 5) {
    showEndScreen();
    adelActor.sprite.rotation.z = 0; martinActor.sprite.rotation.z = 0;
    martinActor.sprite.material = martinFrames[0]; adelActor.sprite.material = adelFrames[0];
    adelActor.sprite.scale.set(1, 1, 1); martinActor.sprite.scale.set(1, 1, 1);
    ending = true; endingT = 0;
  }
}
let ending = false, endingT = 0;

// ---------------------------------------------------------------------------
//  HUD / START / SOUND
// ---------------------------------------------------------------------------
const progressEl = $('progress');
if (progressEl) {
  for (let i = 0; i < ZONES.length; i++) {
    const d = document.createElement('span'); d.className = 'p-heart'; progressEl.appendChild(d);
  }
}
function updateProgressHUD() {
  if (!progressEl) return;
  [...progressEl.children].forEach((el, i) => el.classList.toggle('on', i < state.progress));
}
function showEndScreen() {
  if (state.ended) return;
  state.ended = true;
  input.joyX = 0; input.joyY = 0; player.target = null; marker.visible = false;
  const hb = document.getElementById('hintBar'); if (hb) hb.classList.add('hidden');
  const jy = document.getElementById('joystick'); if (jy) jy.style.display = 'none';
  const tw = document.getElementById('tramWindow'); if (tw) tw.classList.add('hidden');
  const el = document.getElementById('endScreen');
  const ttl = document.getElementById('endTitle');
  if (ttl) ttl.textContent = CONFIG.endTitle || 'Šťastné a veselé Vánoce ❤️';
  if (el) { el.classList.remove('hidden'); requestAnimationFrame(() => el.classList.add('show')); }
}
function flashScreen() {
  const a = $('app');
  a.classList.remove('flash'); void a.offsetWidth; a.classList.add('flash');
  setTimeout(() => a.classList.remove('flash'), 1150);
}
function toggleSound() { /* zvuk je stále zapnutý */ }
state.muted = false;
$('startTitle').textContent = CONFIG.startTitle;
if ($('startSubtitle')) $('startSubtitle').textContent = CONFIG.startSubtitle || '';
$('startBtn').textContent = CONFIG.startButton;
if ($('startControls')) {
  $('startControls').innerHTML = '';
  (CONFIG.startControls || []).forEach(line => { const d = document.createElement('div'); d.textContent = line; $('startControls').appendChild(d); });
}
document.title = CONFIG.pageTitle;
updateProgressHUD();

function beginExperience() {
  if (state.started || intro) return;
  audio(); musicStart();
  beep(523, 0.1, 'triangle', 0.05); beep(784, 0.16, 'triangle', 0.05, 0.1);
  $('startScreen').classList.add('fade');
  setTimeout(() => $('startScreen').classList.add('hidden'), 520);
  if (state.progress === 0 && !state.introSeen) {
    startIntro();
  } else {
    state.started = true;
    if (state.progress >= ZONES.length) { ending = true; showEndScreen(); }
    save();
  }
}
$('startBtn').addEventListener('click', (e) => { e.stopPropagation(); beginExperience(); });

// ---------------------------------------------------------------------------
//  INTRO — pokoj na soustředění: povídání → noc → Martin se jde seznámit →
//  společně vyrazí k Javorníku, kde hru převezme hráč. (bez textu)
// ---------------------------------------------------------------------------
const INTRO_Z = -320;
const INTRO_DUR = {
  chatEnd: 8.6,
  nightStart: 9.0,
  leaveStart: 9.8,
  leaveStagger: 0.55,
  meetStart: 14.2,
  meetEnd: 17.6,
  flashStart: 17.9,
  flashFull: 19.0,
  switchOut: 19.0,
  walkEnd: 24.6,
};
const NPC_PALS = [
  { hair: '#3a2a1a', coat: '#3e8e7e', scarf: '#e6e6e6', skin: '#f2d0b0' },
  { hair: '#7a3b1e', coat: '#c46a4a', scarf: '#ffd166', skin: '#f6d2b0' },
  { hair: '#221c2e', coat: '#5c6bc0', scarf: '#8fd3ff', skin: '#e8c2a2' },
  { hair: '#c9a45a', coat: '#7a5c9e', scarf: '#ff8fab', skin: '#f7d6bc' },
  { hair: '#2f2f2f', coat: '#8b8f9b', scarf: '#8fe3a8', skin: '#f2c9a8' },
];
function drawNpc(v, frame) {
  const pal = NPC_PALS[v % NPC_PALS.length];
  return pxTexture(48, 64, (ctx) => {
    const S = 2;
    const R = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x * S, y * S, w * S, h * S); };
    const bob = frame === 1 ? -1 : 0;
    R(6, 7, 12, 9, pal.hair);
    R(5, 9, 2, 7, pal.hair); R(17, 9, 2, 7, pal.hair);
    R(9, 25, 3, 4, '#2d3448'); R(12, 25, 3, 4, '#2d3448');
    R(8, 28, 4, 2, '#3a2a1c'); R(12, 28, 4, 2, '#3a2a1c');
    R(7, 16 + bob, 10, 10, pal.coat);
    R(7, 16 + bob, 2, 10, 'rgba(0,0,0,0.22)'); R(15, 16 + bob, 2, 10, 'rgba(0,0,0,0.22)');
    R(5, 17 + bob, 2, 6, pal.coat); R(17, 17 + bob, 2, 6, pal.coat);
    R(5, 23 + bob, 2, 2, pal.skin); R(17, 23 + bob, 2, 2, pal.skin);
    R(8, 15 + bob, 8, 2, pal.scarf);
    R(8, 10 + bob, 8, 6, pal.skin);
    R(7, 10 + bob, 1, 4, pal.hair); R(16, 10 + bob, 1, 4, pal.hair);
    R(10, 12 + bob, 1, 2, '#2a2030'); R(14, 12 + bob, 1, 2, '#2a2030');
    R(8, 13 + bob, 1, 1, '#e89a9a'); R(15, 13 + bob, 1, 1, '#e89a9a');
    R(12, 14 + bob, 2, 1, '#b35e6a');
  });
}
function bubbleTexture(kind) {
  return pxTexture(32, 32, (ctx) => {
    ctx.clearRect(0, 0, 32, 32);
    ctx.fillStyle = '#f6efe0'; ctx.fillRect(3, 4, 26, 18); ctx.fillRect(5, 22, 10, 3); ctx.fillRect(9, 25, 5, 3);
    ctx.fillStyle = '#2a2030'; ctx.fillRect(3, 4, 26, 1); ctx.fillRect(3, 4, 1, 18);
    if (kind === 'note') {
      ctx.fillStyle = '#c9643a'; ctx.fillRect(12, 8, 4, 10); ctx.fillRect(16, 8, 6, 3); ctx.fillRect(20, 11, 2, 3); ctx.fillRect(10, 17, 7, 3);
    } else if (kind === 'heart') {
      ctx.fillStyle = '#e05a6b'; ctx.fillRect(9, 10, 14, 5); ctx.fillRect(11, 15, 10, 3); ctx.fillRect(14, 18, 4, 2);
    } else {
      ctx.fillStyle = '#3e8e7e'; ctx.fillRect(9, 11, 4, 4); ctx.fillRect(15, 11, 4, 4); ctx.fillRect(21, 11, 4, 4);
    }
  });
}
let introGroup = null, introRefs = null, introBuilt = false;
function buildIntroRoom() {
  if (introBuilt) return;
  introBuilt = true;
  const G = new THREE.Group();
  G.position.set(0, 0, INTRO_Z);
  scene.add(G);
  introGroup = G;
  const wallTex = painterlyTexture(['#5a4030', '#6b4b36', '#7d5a40', '#8f6a4c'], 64, 211);
  wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping; wallTex.repeat.set(3, 1.3);
  const floorTex = painterlyTexture(['#523722', '#644630', '#77553a', '#8a6444'], 64, 217);
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(4, 3);
  const wallMat = stdMat(wallTex, 0xffffff);
  const floorMat = stdMat(floorTex, 0xffffff);
  const floor = new THREE.Mesh(new THREE.BoxGeometry(16.5, 0.3, 12), floorMat);
  floor.position.set(8, -0.15, 0); floor.receiveShadow = true; G.add(floor);
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(0.3, 5, 12), wallMat);
  backWall.position.set(16.4, 2.5, 0); G.add(backWall);
  const sideA = new THREE.Mesh(new THREE.BoxGeometry(16.5, 5, 0.3), wallMat);
  sideA.position.set(8, 2.5, -6); G.add(sideA);
  const sideB = new THREE.Mesh(new THREE.BoxGeometry(16.5, 5, 0.3), wallMat);
  sideB.position.set(8, 2.5, 6); G.add(sideB);
  const ceil = new THREE.Mesh(new THREE.BoxGeometry(16.5, 0.3, 12), stdMat(null, 0x22160f));
  ceil.position.set(8, 5.1, 0); G.add(ceil);
  for (const bx of [3.5, 7.5, 11.5, 15]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 12), stdMat(null, 0x2e1e13));
    beam.position.set(bx, 4.8, 0); G.add(beam);
  }
  const rugTex = pxTexture(64, 40, (ctx) => {
    ctx.fillStyle = '#6b2f3a'; ctx.fillRect(0, 0, 64, 40);
    ctx.fillStyle = '#8a4450'; ctx.fillRect(4, 4, 56, 32);
    ctx.fillStyle = '#d9a441'; ctx.fillRect(8, 8, 48, 2); ctx.fillRect(8, 30, 48, 2); ctx.fillRect(8, 8, 2, 24); ctx.fillRect(54, 8, 2, 24);
    ctx.fillStyle = '#f0d9a0'; ctx.fillRect(28, 16, 8, 8);
  });
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 4.8), stdMat(rugTex, 0xffffff));
  rug.rotation.x = -Math.PI / 2; rug.position.set(9.4, 0.02, 0.2); G.add(rug);
  const winMat = new THREE.MeshBasicMaterial({ color: 0x5c4a8f });
  const win = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.3), winMat);
  win.rotation.y = -Math.PI / 2; win.position.set(16.22, 2.75, -2.6); G.add(win);
  const frameMat = stdMat(null, 0x2a1c12);
  for (const [w, h, y, z] of [[0.16, 2.5, 2.75, -4.36], [0.16, 2.5, 2.75, -0.84], [0.16, 0.14, 3.92, -2.6], [0.16, 0.14, 1.58, -2.6], [0.12, 2.3, 2.75, -2.6]]) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.12), frameMat);
    f.position.set(16.16, y, z); G.add(f);
  }
  const winStars = [];
  for (let i = 0; i < 8; i++) {
    const st = makeGlowSprite('#eaf2ff', 0.35 + (i % 3) * 0.12, 0);
    st.position.set(16.12, 1.9 + (i % 4) * 0.42, -4.0 + i * 0.4);
    G.add(st); winStars.push(st);
  }
  const picCols = [0x3e8e7e, 0xd9a441, 0xc46a4a];
  for (let i = 0; i < 3; i++) {
    const fr = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 1.1), stdMat(null, 0x2a1c12));
    fr.position.set(16.2, 3.4, 2.0 + i * 1.35); G.add(fr);
    const inner = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.7), new THREE.MeshBasicMaterial({ color: picCols[i] }));
    inner.rotation.y = -Math.PI / 2; inner.position.set(16.14, 3.4, 2.0 + i * 1.35); G.add(inner);
  }
  for (let i = 0; i < 14; i++) {
    const i2 = i / 13;
    const sp = makeGlowSprite(['#ffd166', '#ff8fab', '#ffd166', '#8fd3ff'][i % 4], 0.55 + Math.sin(i) * 0.1, 0.75);
    sp.position.set(4 + i * 0.88, 4.55 - Math.sin(i2 * Math.PI) * 0.4, -4.9 + Math.sin(i * 1.7) * 0.25);
    G.add(sp);
  }
  const woodMat = stdMat(tex('wood'), 0x9a6a3c);
  const table = new THREE.Group();
  const top = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.16, 1.5), woodMat); top.position.y = 0.82; top.castShadow = true; table.add(top);
  for (const sx of [-1.1, 1.1]) for (const sz of [-0.55, 0.55]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.8, 0.14), woodMat); leg.position.set(sx, 0.4, sz); table.add(leg);
  }
  for (let i = 0; i < 4; i++) {
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.22, 8), stdMat(null, [0xe8dcc8, 0xc46a4a, 0x3e8e7e, 0xffd166][i]));
    mug.position.set(-0.9 + i * 0.6, 1.0, (i % 2 ? 0.3 : -0.25)); table.add(mug);
  }
  table.position.set(10.6, 0, 0.3); G.add(table);
  const sofaMat = stdMat(null, 0x7a4a5c);
  const sofaA = new THREE.Group();
  const sAseat = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.5, 0.9), sofaMat); sAseat.position.set(0, 0.35, 0); sofaA.add(sAseat);
  const sAback = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.8, 0.28), sofaMat); sAback.position.set(0, 0.85, -0.46); sofaA.add(sAback);
  for (const sx of [-1.65, 1.65]) { const arm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.65, 0.9), sofaMat); arm.position.set(sx, 0.55, 0); sofaA.add(arm); }
  sofaA.position.set(8.0, 0, -3.3); G.add(sofaA);
  const sofaMatB = stdMat(null, 0x4a5a78);
  const sofaB = new THREE.Group();
  const sBseat = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.5, 0.9), sofaMatB); sBseat.position.set(0, 0.35, 0); sofaB.add(sBseat);
  const sBback = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.8, 0.28), sofaMatB); sBback.position.set(0, 0.85, 0.46); sofaB.add(sBback);
  for (const sx of [-1.65, 1.65]) { const arm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.65, 0.9), sofaMatB); arm.position.set(sx, 0.55, 0); sofaB.add(arm); }
  sofaB.position.set(8.6, 0, 3.5); G.add(sofaB);
  // --- detaily místnosti: knihovna, krb, závěsy, polštáře, rostliny, lampička ---
  const shelf = new THREE.Group();
  const shelfMat = stdMat(tex('wood'), 0x7a5230, { roughness: 0.85 });
  const shelfBack = new THREE.Mesh(new THREE.BoxGeometry(0.35, 2.9, 2.0), shelfMat); shelfBack.position.set(0, 1.45, 0); shelf.add(shelfBack);
  for (let r = 0; r < 4; r++) {
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.1, 2.1), shelfMat); board.position.set(0.12, 0.35 + r * 0.72, 0); shelf.add(board);
    for (let b = 0; b < 12; b++) {
      const bh = 0.42 + ((r * 7 + b * 3) % 4) * 0.07;
      const bw = 0.1 + ((r + b) % 3) * 0.025;
      const book = new THREE.Mesh(new THREE.BoxGeometry(0.22, bh, bw), stdMat(null, [0xd64550, 0x3e8e7e, 0xd9a441, 0x5c6bc0, 0xc46a4a, 0x8a4f72][(r + b) % 6]));
      book.position.set(0.2, 0.42 + r * 0.72 + bh / 2, -0.86 + b * 0.155); shelf.add(book);
    }
  }
  shelf.position.set(15.55, 0, -4.5); G.add(shelf);

  // krb s plamínky
  const fireplace = new THREE.Group();
  const fpMat = stdMat(painterlyTexture(['#6a6472', '#7d7686', '#928b9b', '#a69fae'], 48, 731), 0xffffff);
  const fpBody = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.3, 1.9), fpMat); fpBody.position.y = 1.15; fireplace.add(fpBody);
  const fpTop = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.2, 2.15), stdMat(tex('wood'), 0x6b4226)); fpTop.position.y = 2.4; fireplace.add(fpTop);
  const fpOpening = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.15, 1.15), new THREE.MeshBasicMaterial({ color: 0x1b0f0a }));
  fpOpening.position.set(0.02, 0.72, 0); fireplace.add(fpOpening);
  const fireGlow = makeGlowSprite('#ff9a3c', 2.6, 0.85); fireGlow.position.set(0.25, 0.85, 0); fireplace.add(fireGlow);
  const fireGlow2 = makeGlowSprite('#ffd166', 1.3, 0.85); fireGlow2.position.set(0.3, 0.62, 0); fireplace.add(fireGlow2);
  fireplace.position.set(15.8, 0, 1.8); G.add(fireplace);
  // polena u krbu
  for (let i = 0; i < 3; i++) { const lg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.6, 7), stdMat(tex('bark'), 0x6b4226)); lg.rotation.x = Math.PI / 2; lg.position.set(15.0, 0.14 + i * 0.02, 2.45 - i * 0.02); lg.rotation.z = 0.2 * i; G.add(lg); }

  // záclony u okna
  const curtainMat = stdMat(null, 0x7a4a5c);
  for (const cz of [-4.55, -0.65]) {
    const cur = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.9, 0.5), curtainMat);
    cur.position.set(16.05, 2.7, cz); G.add(cur);
  }
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 4.8, 6), stdMat(null, 0x3a2a1c));
  rod.rotation.x = Math.PI / 2; rod.position.set(16.05, 4.15, -2.6); G.add(rod);

  // polštáře na pohovkách
  const pillowCols = [0xd9a441, 0x3e8e7e, 0xc46a4a, 0x8fd3ff];
  for (const [px, pz, i] of [[7.1, -3.62, 0], [8.9, -3.62, 1], [7.5, 3.82, 2], [9.6, 3.82, 3]]) {
    const pil = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.5, 0.2), stdMat(null, pillowCols[i]));
    pil.position.set(px, 0.78, pz); pil.rotation.y = (i % 2 ? 0.2 : -0.15); G.add(pil);
  }

  // pokojové rostliny
  for (const [px, pz, sc] of [[15.2, -5.4, 1.35], [3.2, -5.3, 1.1], [14.6, 5.3, 1.2]]) {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.22, 0.45, 8), stdMat(null, 0xb05a3c));
    pot.position.set(px, 0.22, pz); G.add(pot);
    const plant = new THREE.Sprite(new THREE.SpriteMaterial({ map: propTexture('bushGreen'), transparent: false, alphaTest: 0.45 }));
    plant.scale.set(1.5 * sc, 1.5 * sc, 1); plant.position.set(px, 0.95 * sc, pz); G.add(plant);
  }

  // lampička na stole + přikrývka na sedačce
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.12, 0.35, 8), stdMat(null, 0xd9a441));
  lampBase.position.set(11.4, 1.06, 0.5); G.add(lampBase);
  const lampShade = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.34, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xffe0a0, side: THREE.DoubleSide }));
  lampShade.position.set(11.4, 1.42, 0.5); G.add(lampShade);
  const lampGlow = makeGlowSprite('#ffd98a', 2.0, 0.55); lampGlow.position.set(11.4, 1.4, 0.5); G.add(lampGlow);
  const throwBlanket = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.14, 0.85), stdMat(null, 0xd9c7a6));
  throwBlanket.position.set(10.2, 0.68, -3.3); G.add(throwBlanket);
  // pár lahví a talířků na stole
  for (let i = 0; i < 3; i++) {
    const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.085, 0.36, 7), stdMat(null, [0x3a5a3a, 0x5a3a2a, 0x2f4a5a][i]));
    bottle.position.set(9.7 + i * 0.28, 1.1, 0.85); G.add(bottle);
  }
  for (let i = 0; i < 4; i++) {
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.17, 0.03, 10), stdMat(null, 0xe8e0d0));
    plate.position.set(9.6 + i * 0.55, 0.92, -0.1 + (i % 2) * 0.35); G.add(plate);
  }
  // dřevěná lavice / truhla u dveří + věšák
  const chestWood = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.6, 1.2), stdMat(tex('wood'), 0x7a5230));
  chestWood.position.set(4.6, 0.3, 4.6); G.add(chestWood);
  for (let i = 0; i < 3; i++) {
    const coat = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.0, 0.34), stdMat(null, [0x8a3a44, 0x3e5a7a, 0x4a6a4a][i]));
    coat.position.set(6.22, 1.6, 5.55 - i * 0.2); G.add(coat);
  }
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.8, 3.0, 0.14), stdMat(tex('wood'), 0x6b4a33));
  door.position.set(5.4, 1.5, 5.82); G.add(door);
  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(2.1, 3.25, 0.1), stdMat(null, 0x2a1c12));
  doorFrame.position.set(5.4, 1.62, 5.86); G.add(doorFrame);

  const l1 = new THREE.PointLight(0xffcf8a, 40, 22, 1.5); l1.position.set(8.5, 4.0, -1.2); G.add(l1);
  const l2 = new THREE.PointLight(0xffbf7a, 32, 22, 1.5); l2.position.set(11.0, 4.0, 1.5); G.add(l2);
  const l3 = new THREE.PointLight(0xffa0b0, 18, 16, 1.6); l3.position.set(7.5, 3.4, 3.2); G.add(l3);

  const mkActor = (frames, x, z) => {
    const grp = new THREE.Group();
    const sprite = new THREE.Mesh(new THREE.PlaneGeometry(1.95, 2.6), frames[0]);
    sprite.position.y = 1.3; sprite.rotation.y = -Math.PI / 2 + 0.14; grp.add(sprite);
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.05), new THREE.MeshBasicMaterial({ map: charTex, transparent: true, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2; sh.position.y = 0.03; sh.rotation.z = Math.PI / 2; grp.add(sh);
    grp.position.set(x, 0, z);
    G.add(grp);
    return { grp, sprite, frames, x, z, visible: true };
  };
  const npcFrames = NPC_PALS.map((_, i) => [0, 1].map(f => new THREE.MeshBasicMaterial({ map: drawNpc(i, f), transparent: true, alphaTest: 0.45, side: THREE.DoubleSide })));
  const npcs = [
    mkActor(npcFrames[0], 9.3, -3.6),
    mkActor(npcFrames[1], 7.6, 3.6),
    mkActor(npcFrames[2], 9.7, 3.6),
    mkActor(npcFrames[3], 11.2, -1.2),
    mkActor(npcFrames[4], 12.6, 1.4),
  ];
  const bubbles = [];
  npcFrames.forEach((_, i) => {
    const kind = ['note', 'chat', 'heart', 'chat', 'note'][i % 5];
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: bubbleTexture(kind), transparent: true, depthWrite: false, depthTest: false }));
    sp.scale.set(0.85, 0.85, 1); sp.visible = false;
    G.add(sp); bubbles.push(sp);
  });
  const introHearts = [];
  for (let i = 0; i < 4; i++) {
    const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: particleTex('heart'), transparent: true, depthWrite: false, depthTest: false, opacity: 0 }));
    h.scale.set(0.8, 0.8, 1); h.position.set(9.0, 3.0, -2.6); G.add(h); introHearts.push(h);
  }
  introRefs = { G, winMat, winStars, lights: [l1, l2, l3], npcs, bubbles, introHearts, fireGlow, fireGlow2 };
}
let intro = null;
let fadeEl = null;
function startIntro() {
  buildIntroRoom();
  intro = { t: 0, phase: 'room', walked: 0, walkT: 0 };
  document.body.classList.add('cinema');
  introRefs.G.visible = true;
  world.visible = false;
  snow.pts.visible = false; rain.pts.visible = false; notes.pts.visible = false;
  fireflies.pts.visible = false; firefliesXmas.pts.visible = false;
  leaves.pts.visible = false; sparkles.pts.visible = false;
  guide.visible = false; marker.visible = false;
  shootingStar.visible = false;
  for (const b of bursts) b.pts.visible = false;
  const R = introRefs;
  setCharIntro(adelActor, 7.2, -3.35, 0);
  setCharIntro(martinActor, 11.7, 2.3, 0);
  R.npcs.forEach((n) => { n.grp.visible = true; n.grp.scale.setScalar(1); n.grp.position.set(n.x, 0, n.z); n.visible = true; });
  R.bubbles.forEach(b => b.visible = false);
  R.introHearts.forEach(h => { h.material.opacity = 0; });
  R.lights[0].intensity = 40; R.lights[1].intensity = 32; R.lights[2].intensity = 18;
  R.winMat.color.setHex(0x5c4a8f);
  R.winStars.forEach(s => s.material.opacity = 0);
  if (fadeEl) fadeEl.style.opacity = '0';
  introCamPos.set(-3.6, 3.1, INTRO_Z - 3.2);
  introCamLook.set(9.5, 1.6, INTRO_Z + 0.6);
  camPos.copy(introCamPos); camLook.copy(introCamLook);
  camera.position.copy(introCamPos); camera.lookAt(introCamLook);
  melody([392, 440, 523, 587, 659], 0.35, 'triangle', 0.03);
}
function setCharIntro(actor, lx, lz, frame) {
  actor.grp.position.set(lx, 0, INTRO_Z + lz);
  actor.grp.visible = true;
  actor.sprite.scale.set(1, 1, 1);
  actor.sprite.material = actor.frames[frame] || actor.frames[0];
  actor.sprite.position.y = 1.3;
}
const introCamPos = new THREE.Vector3();
const introCamLook = new THREE.Vector3();
function updateIntro(dt, t) {
  const it = intro.t + dt;
  intro.t = it;
  const T = INTRO_DUR;
  const R = introRefs;
  if (intro.phase === 'room') {
    const keysP = [[0, [-3.6, 3.1, -3.2]], [0.3, [-2.4, 2.8, -1.0]], [0.6, [-2.0, 2.7, 1.2]], [0.85, [-1.2, 2.5, -0.2]], [1, [-1.4, 2.4, -0.4]]];
    const keysL = [[0, [9.5, 1.6, 0.6]], [0.3, [9.6, 1.5, 0.2]], [0.6, [9.4, 1.45, 0.2]], [0.85, [8.7, 1.35, -2.0]], [1, [8.5, 1.35, -2.1]]];
    const p = intro.t < T.meetStart ? Math.min(0.85, intro.t / T.flashStart * 0.85) : 1;
    const kp = lerpKeys(keysP, p), kl = lerpKeys(keysL, p);
    const k = intro.t < 0.8 ? 0.03 : 0.055;
    introCamPos.set(kp[0], kp[1], INTRO_Z + kp[2]);
    introCamLook.set(kl[0], kl[1], INTRO_Z + kl[2]);
    if (intro.snapNext) { camera.position.copy(introCamPos); camPos.copy(introCamPos); camLook.copy(introCamLook); intro.snapNext = false; camera.lookAt(camLook); }
    else {
      camera.position.lerp(introCamPos, k);
      camLook.lerp(introCamLook, k);
      camera.lookAt(camLook);
    }
    scene.background.set('#1a1220');
    scene.fog.color.set('#1a1226'); scene.fog.near = 70; scene.fog.far = 180;
    hemiLight.color.set('#8a7260'); hemiLight.groundColor.set('#3a2a30'); hemiLight.intensity = 1.4;
    dirLight.color.set('#9a8a80'); dirLight.intensity = 0.7;
    dirLight.position.set(-4, 8, INTRO_Z + 2); dirLight.target.position.set(8, 1, INTRO_Z); dirLight.target.updateMatrixWorld();
    warmLight.intensity = 0; accentLight.intensity = 0;

    const chatT = intro.t < T.chatEnd;
    R.npcs.forEach((n, i) => {
      if (n.visible) {
        const talk = intro.t < 10.2;
        n.sprite.material = n.frames[talk && Math.sin(intro.t * 3.1 + i * 1.7) > -0.2 ? 1 : 0];
        n.sprite.position.y = 1.3 + (talk ? Math.max(0, Math.sin(intro.t * 4 + i)) * 0.05 : 0);
      }
      const b = R.bubbles[i];
      if (chatT && n.visible) {
        const ph = (intro.t * 0.55 + i * 0.37) % 1;
        b.visible = ph < 0.45;
        b.position.set(n.grp.position.x - 0.2, 3.05 + Math.sin(intro.t * 2 + i) * 0.06, n.grp.position.z);
      } else b.visible = false;
    });

    const nightK = smooth01((intro.t - T.nightStart) / 2.2);
    const c1 = new THREE.Color(0x5c4a8f), c2 = new THREE.Color(0x0b1530);
    R.winMat.color.copy(c1).lerp(c2, nightK);
    R.winStars.forEach(s => { s.material.opacity = nightK * 0.9; });
    R.lights[0].intensity = 40 - nightK * 22; R.lights[1].intensity = 32 - nightK * 18; R.lights[2].intensity = 18 - nightK * 6;
    if (R.fireGlow) { R.fireGlow.material.opacity = 0.75 + Math.sin(intro.t * 9) * 0.15; R.fireGlow2.material.opacity = 0.8 + Math.sin(intro.t * 13 + 1) * 0.15; }
    hemiLight.intensity = 1.4 - nightK * 0.5;

    R.npcs.forEach((n, i) => {
      const t0 = T.leaveStart + i * T.leaveStagger;
      if (intro.t > t0 && n.visible) {
        const u = clamp01((intro.t - t0) / 1.7);
        const doorX = 5.4, doorZ = 5.5;
        n.grp.position.x = n.x + (doorX - n.x) * easeInOut(u);
        n.grp.position.z = n.z + (doorZ - n.z) * easeInOut(u);
        n.sprite.material = n.frames[(Math.floor(u * 10) % 2) ? 1 : 0];
        n.sprite.position.y = 1.3 + Math.abs(Math.sin(u * 14 + i)) * 0.06;
        if (u > 0.88) n.grp.scale.setScalar(Math.max(0.001, 1 - (u - 0.88) / 0.12));
        if (u >= 1) { n.visible = false; n.grp.visible = false; }
      }
    });

    const mStart = T.meetStart, mEnd = T.meetStart + 3.0;
    const mu = smooth01((intro.t - mStart) / (mEnd - mStart));
    const mx = 11.7 + (8.35 - 11.7) * mu;
    const mz = 2.3 + (-2.6 - 2.3) * mu;
    if (intro.t >= mStart) {
      martinActor.grp.position.set(mx, Math.abs(Math.sin(intro.t * 10)) * 0.05 * (mu < 1 ? 1 : 0), INTRO_Z + mz);
      martinActor.sprite.material = martinFrames[(mu < 1 && Math.floor(intro.t * 8) % 2) ? 2 : 0];
      adelActor.sprite.position.y = 1.3 + Math.max(0, Math.sin((intro.t - mEnd) * 4)) * 0.04;
    }
    if (intro.t > mEnd - 0.2) {
      R.introHearts.forEach((h, i) => {
        const u = clamp01((intro.t - (mEnd - 0.2) - i * 0.22) / 1.6);
        h.visible = u > 0;
        h.material.opacity = Math.sin(u * Math.PI) * 0.95;
        h.position.set(8.6 + (i - 1.5) * 0.42 + Math.sin(intro.t * 2 + i) * 0.12, 2.7 + u * 1.6 + (i % 2) * 0.25, -2.9 + (i - 1.5) * 0.2);
        h.scale.setScalar(0.5 + u * 0.7);
      });
      if (!intro.heartsFired) {
        intro.heartsFired = true;
        melody([523, 659, 784, 1047], 0.16, 'triangle', 0.05);
        if (!state.muted) { cuteVoice('a', 2, 0.8); setTimeout(() => cuteVoice('m', 2, 0.8), 170); }
      }
    }

    if (fadeEl) {
      if (intro.t > T.flashStart) fadeEl.style.opacity = String(clamp01((intro.t - T.flashStart) / (T.flashFull - T.flashStart)));
    }
    if (intro.t >= T.switchOut) {
      intro.phase = 'outside';
      R.G.visible = false;
      world.visible = true;
      player.x = -9.4; player.z = 0; player.y = 0; player.target = null;
      companion.x = -10.4; companion.z = 0.9; companion.visible = true;
      martinActor.grp.visible = true;
      adelActor.grp.visible = true;
      companion.frame = 0; companion.bob = 0;
      intro.walkT = 0;
      camPos.set(player.x - 9.4, 5.2, player.z + 0.8);
      camLook.set(player.x + 3.8, 1.6, player.z - 0.2);
      camera.position.copy(camPos); camera.lookAt(camLook);
      melody([392, 523, 659, 784, 1047], 0.3, 'triangle', 0.04);
    }
    return;
  }
  // ---- venku: oba jdou k hoře, pak předání ovládání ----
  const walkSpeed = 2.35;
  const targetX = -3.0;
  const moving = player.x < targetX;
  if (moving) {
    player.x = Math.min(targetX, player.x + walkSpeed * dt);
    player.y = groundY(player.x, player.z);
    intro.walkT += dt;
    player.frame = (Math.floor(intro.walkT * 6) % 3) + 1;
    player.bob = Math.abs(Math.sin(intro.walkT * 10)) * 0.07;
    player.stepT += dt;
    if (player.stepT > 0.3) {
      player.stepT = 0;
      const f = footprints[footIdx++ % footprints.length];
      f.life = 1; f.side *= -1;
      f.mesh.position.set(player.x + f.side * 0.18, groundY(player.x, 0) + 0.035, f.side * 0.3);
      f.mesh.visible = true;
    }
    companion.frameT = (companion.frameT || 0) + dt;
    if (companion.frameT > 0.16) { companion.frameT = 0; companion.frame = (companion.frame % 3) + 1; }
    companion.bob = Math.abs(Math.sin(intro.walkT * 10 + 1)) * 0.06;
  } else {
    player.frame = 0; player.bob *= 0.8; companion.frame = 0;
  }
  player.moving = moving;
  player.y = groundY(player.x, player.z);
  adelActor.sprite.material = adelFrames[player.frame] || adelFrames[0];
  adelActor.grp.position.set(player.x, player.y + player.bob, player.z);
  adelActor.sprite.position.y = 1.3 + Math.sin(t * 2.4) * 0.025;
  updateCompanion(dt, t);
  updatePalette(dt, t);
  updateParticles(dt, t, performance.now());
  const w = window.innerWidth, h = window.innerHeight;
  const portrait = h > w * 1.05;
  const off = portrait ? [-9.4, 5.4, 0.8] : [-9.0, 5.0, 2.0];
  introCamPos.set(player.x + off[0], off[1], player.z + off[2]);
  introCamLook.set(player.x + 3.8, 1.55, player.z - 0.2);
  const k = 1 - Math.exp(-dt * 3.0);
  camPos.lerp(introCamPos, k); camLook.lerp(introCamLook, k);
  camera.position.copy(camPos); camera.lookAt(camLook);
  if (fadeEl) fadeEl.style.opacity = String(clamp01(1 - (intro.t - T.switchOut) / 1.6));
  if (intro.t >= T.walkEnd || (!moving && intro.t > T.switchOut + 2.4)) {
    if (fadeEl) fadeEl.style.opacity = '0';
    document.body.classList.remove('cinema');
    intro = null;
    state.started = true;
    state.progress = 0;
    state.introSeen = true;
    save();
  }
}

// ---------------------------------------------------------------------------
//  UPDATE LOOP
// ---------------------------------------------------------------------------
const keys = input.keys;
function updatePlayer(dt, t) {
  if (state.ended) { player.bob = 0; return; }
  let mx = 0, mz = 0; // mx = dopředu (+x), mz = vpravo (+z)
  if (!seq) {
    if (keys.has('KeyW') || keys.has('ArrowUp')) mx += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) mx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) mz += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mz -= 1;
    const km = Math.hypot(mx, mz);
    if (km > 0) { mx /= km; mz /= km; player.target = null; marker.visible = false; }
    // joystick: nahoru = dopředu (+x), doprava = +z
    const jy = -input.joyY, jx = input.joyX;
    const jm = Math.hypot(jx, jy);
    if (jm > 0.16) {
      const mag = Math.min(1, jm);
      mx += (jy / jm) * mag;   // nahoru = dopředu (+x)
      mz += (jx / jm) * mag;   // doprava = +z
      const m = Math.hypot(mx, mz);
      if (m > 1) { mx /= m; mz /= m; }
    }
    if (player.target && Math.hypot(mx, mz) < 0.05) {
      const dx = player.target.x - player.x, dz = player.target.z - player.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.25) { player.target = null; marker.visible = false; }
      else { mx = dx / d; mz = dz / d; }
    }
  }
  const moving = Math.hypot(mx, mz) > 0.05;
  if (moving) {
    const nx = player.x + mx * SPEED * dt;
    const nz = player.z + mz * SPEED * dt;
    if (isAllowed(nx, nz)) { player.x = nx; player.z = nz; }
    else if (isAllowed(nx, player.z)) { player.x = nx; }
    else if (isAllowed(player.x, nz)) { player.z = nz; }
    else if (player.target) { player.target = null; marker.visible = false; }
    player.frameT += dt;
    if (player.frameT > 0.15) { player.frameT = 0; player.frame = player.frame % 4 + 1; }
    player.bob = Math.abs(Math.sin(t * 11)) * 0.08;
    player.stepT += dt;
    if (player.stepT > 0.27) {
      player.stepT = 0;
      /* tiché kroky — hudba hraje */
      const f = footprints[footIdx++ % footprints.length];
      f.life = 1; f.side *= -1;
      const side = 0.2 * f.side;
      const fx2 = player.x + side * 0.4, fz = player.z + side;
      f.mesh.position.set(fx2, groundY(fx2, fz) + 0.035, fz);
      f.mesh.visible = true;
    }
  } else {
    player.bob *= 0.8;
    if (player.frame !== 0) { player.frameT += dt; if (player.frameT > 0.1) { player.frame = 0; player.frameT = 0; } }
  }
  player.moving = moving;
  if (moving) { if (mx > 0.12) player.back = true; else if (mx < -0.12) player.back = false; }
  player.y = groundY(player.x, player.z);
  // jemné dýchání
  const breath = Math.sin(t * 2.4) * 0.025;
  if (!seq) { const aFr = player.back ? adelFramesBack : adelFrames; adelActor.sprite.material = aFr[player.frame] || aFr[0]; }
  adelActor.grp.position.set(player.x, player.y + player.bob, player.z);
  adelActor.sprite.position.y = 1.3 + breath;
  adelActor.shadow.position.y = 0.03;
  // stopy fade
  for (const f of footprints) {
    if (f.mesh.visible) {
      f.life -= dt * 0.14;
      f.mesh.material.opacity = Math.max(0, f.life) * 0.6;
      if (f.life <= 0) f.mesh.visible = false;
    }
  }
}

function hitGhost() {
  if (!seq || seq.idx !== 3) return;
  if (seq.t < 2.1 || (seq.hits || 0) >= 3) return;
  seq.hits = (seq.hits || 0) + 1;
  seq.hitTime = seq.t;
  const z = ZONES[3];
  const g = fx[z.id] && fx[z.id].ghost;
  const gx = g ? g.position.x : 0, gz = g ? g.position.z : 0, gy = g ? g.position.y : 1.5;
  spawnBurst({ x: z.x + gx, y: gy + 0.4, z: z.z + gz }, 'sparks', 34);
  if (!state.muted) { beep(170, 0.1, 'triangle', 0.07); beep(85, 0.16, 'triangle', 0.05, 0.04); }
  const app = document.getElementById('app');
  app.classList.remove('shake'); void app.offsetWidth; app.classList.add('shake');
  setTimeout(() => app.classList.remove('shake'), 320);
  if (seq.hits >= 3) {
    melody([392, 523, 659, 784, 1047], 0.13, 'triangle', 0.05);
    if (!state.muted) { cuteVoice('a', 2, 1.0, 'happy'); setTimeout(() => cuteVoice('m', 2, 0.95, 'happy'), 180); }
    spawnBurst({ x: z.x - 2.2, y: 2.4, z: z.z - 1.0 }, 'hearts', 60);
  }
}
document.getElementById('fightBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); hitGhost(); });


// --- ikony questů (bez textu) ---
const questIconCache = {};
function questIconTexture(kind) {
  if (questIconCache[kind]) return questIconCache[kind];
  const tex = pxTexture(24, 24, (ctx) => {
    ctx.clearRect(0, 0, 24, 24);
    if (kind === 'flag') {
      ctx.fillStyle = '#d9d0c0'; ctx.fillRect(5, 3, 2, 18);
      ctx.fillStyle = '#ff6b6b'; ctx.fillRect(7, 3, 12, 8);
      ctx.fillStyle = '#ffd166'; ctx.fillRect(7, 3, 12, 2);
    } else if (kind === 'note') {
      ctx.fillStyle = '#ffe9a6'; ctx.fillRect(9, 4, 3, 13); ctx.fillRect(12, 4, 8, 3); ctx.fillRect(17, 7, 3, 8);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(6, 16, 7, 4);
    } else if (kind === 'tram') {
      ctx.fillStyle = '#e8dfc8'; ctx.fillRect(5, 6, 14, 14);
      ctx.fillStyle = '#c8483f'; ctx.fillRect(6, 7, 12, 9);
      ctx.fillStyle = '#ffe9a6'; ctx.fillRect(8, 9, 3, 3); ctx.fillRect(13, 9, 3, 3);
      ctx.fillStyle = '#2a2c34'; ctx.fillRect(7, 18, 3, 2); ctx.fillRect(14, 18, 3, 2);
      ctx.fillRect(9, 2, 2, 4); ctx.fillRect(13, 2, 2, 4);
    } else if (kind === 'ghost') {
      ctx.fillStyle = '#e6e1ff'; ctx.fillRect(6, 4, 12, 14); ctx.fillRect(4, 8, 16, 8); ctx.fillRect(6, 18, 3, 3); ctx.fillRect(11, 18, 2, 4); ctx.fillRect(15, 18, 3, 3);
      ctx.fillStyle = '#1a1428'; ctx.fillRect(8, 9, 3, 4); ctx.fillRect(13, 9, 3, 4); ctx.fillRect(10, 15, 4, 2);
    } else if (kind === 'wrench') {
      ctx.save(); ctx.translate(12, 12); ctx.rotate(-Math.PI / 4);
      ctx.fillStyle = '#7a1420';
      ctx.fillRect(-11.5, -4.2, 14.5, 8.4);
      ctx.beginPath(); ctx.arc(6.2, 0, 6.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff4d5a';
      ctx.fillRect(-10.5, -3.1, 12.5, 6.2);
      ctx.beginPath(); ctx.arc(6.2, 0, 5.2, 0, Math.PI * 2); ctx.fill();
      ctx.clearRect(5.6, -2.4, 8, 4.8);
      ctx.fillStyle = '#ffb3b8';
      ctx.fillRect(-9.5, -2.5, 10.5, 1.3); ctx.fillRect(4.5, -4.4, 3.2, 1.4);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(-8.5, 0.5, 1.1, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    } else if (kind === 'box') {
      ctx.fillStyle = '#b4463f'; ctx.fillRect(4, 9, 16, 11);
      ctx.fillStyle = '#e0a13c'; ctx.fillRect(4, 9, 16, 2); ctx.fillRect(10, 5, 4, 4);
      ctx.fillStyle = '#ffe9a6'; ctx.fillRect(10, 12, 4, 3);
    } else if (kind === 'key') {
      ctx.fillStyle = '#ffd166'; ctx.fillRect(5, 8, 9, 9); ctx.fillRect(7, 10, 5, 5);
      ctx.fillStyle = '#1a1f33'; ctx.fillRect(8, 11, 3, 3);
      ctx.fillStyle = '#ffd166'; ctx.fillRect(13, 11, 8, 3); ctx.fillRect(17, 14, 2, 4); ctx.fillRect(20, 14, 2, 3);
      ctx.fillStyle = '#fff2b0'; ctx.fillRect(6, 9, 3, 2);
    } else if (kind === 'plug') {
      ctx.fillStyle = '#2f3749'; ctx.fillRect(5, 7, 12, 11);
      ctx.fillStyle = '#8fe3a8'; ctx.fillRect(7, 9, 6, 4);
      ctx.fillStyle = '#ffd166'; ctx.fillRect(17, 10, 4, 3); ctx.fillRect(9, 3, 2, 5); ctx.fillRect(12, 3, 2, 5);
    } else { // star / srdce
      ctx.fillStyle = '#ffd166'; ctx.fillRect(10, 3, 4, 18); ctx.fillRect(3, 10, 18, 4); ctx.fillRect(6, 6, 12, 12);
      ctx.fillStyle = '#fff4d8'; ctx.fillRect(10, 8, 4, 8); ctx.fillRect(8, 10, 8, 4);
    }
  });
  questIconCache[kind] = tex;
  return tex;
}
let questMarker = null, questMarkerKind = '', questRing = null;
function setQuestMarkerPos(x, y, z) {
  if (!questMarker) {
    questMarker = new THREE.Sprite(new THREE.SpriteMaterial({ map: questIconTexture('flag'), transparent: true, depthWrite: false, depthTest: false }));
    questMarker.scale.set(1.55, 1.55, 1); questMarker.renderOrder = 12;
    scene.add(questMarker);
  }
  questMarker.visible = true;
  questMarker.position.set(x, y + Math.sin(performance.now() / 360) * 0.12, z);
}

function updateCompanion(dt, t) {
  if (!companion.visible) { martinActor.grp.visible = false; return; }
  const prevCX = companion.x;
  martinActor.grp.visible = true;
  if (seq) {
    // pozici během sekvence řídí update sekvence
    companion.y = groundY(companion.x, companion.z);
  } else if (state.progress === 2 && !seq && player.x > ZONES[2].x - 13) {
    // odloučení: Adélka je sama až v letním parku, Martin ještě není na scéně
    companion.visible = false; martinActor.grp.visible = false;
    return;
  } else if (state.progress >= ZONES.length) {
    // po finále: Martin jde vedle Adélky (s animací nohou) a přitiskne se k ní
    const tx = player.x + 0.55, tz = player.z - 0.05;
    const d = Math.hypot(tx - companion.x, tz - companion.z);
    if (d > 0.2) {
      const sp = Math.min(d, (d > 2.2 ? 4.8 : 3.2) * dt);
      companion.x += (tx - companion.x) / d * sp;
      companion.z += (tz - companion.z) / d * sp;
      companion.frameT += dt;
      if (companion.frameT > 0.14) { companion.frameT = 0; companion.frame = companion.frame % 4 + 1; }
      companion.bob = Math.abs(Math.sin(t * 10 + 1)) * 0.06;
    } else {
      companion.frame = 0; companion.bob = Math.sin(t * 1.4) * 0.015;
    }
    companion.y = groundY(companion.x, companion.z);
    adelActor.sprite.rotation.z = 0; martinActor.sprite.rotation.z = 0;
  } else {
    // jde kousek za Adélkou
    const tx = player.x - 1.5, tz = player.z + 0.9;
    const d = Math.hypot(tx - companion.x, tz - companion.z);
    if (d > 0.15) {
      const sp = Math.min(d, (d > 3 ? 6.4 : 4.4) * dt);
      companion.x += (tx - companion.x) / d * sp;
      companion.z += (tz - companion.z) / d * sp;
      // obcházení kolizí: jednoduchý fallback
      if (!isAllowed(companion.x, companion.z, false)) {
        const okX = isAllowed(companion.x, companion.z - tz + companion.z, false);
        if (!isAllowed(companion.x, tz, false)) { companion.x = tx; companion.z = tz; }
        else companion.z = tz;
      }
      companion.frameT += dt;
      if (companion.frameT > 0.16) { companion.frameT = 0; companion.frame = companion.frame % 4 + 1; }
      companion.bob = Math.abs(Math.sin(t * 10 + 1)) * 0.06;
    } else {
      companion.frame = 0; companion.bob *= 0.8;
    }
    companion.y = groundY(companion.x, companion.z);
  }
  if (!seq) { const dx = companion.x - prevCX; if (Math.abs(dx) > 0.0005) companion.back = dx > 0; }
  const mFr = (!seq && companion.back) ? martinFramesBack : martinFrames;
  martinActor.sprite.material = mFr[companion.frame] || mFr[0];
  martinActor.grp.position.set(companion.x, companion.y + companion.bob, companion.z);
  martinActor.sprite.position.y = 1.3 + Math.sin(t * 2.6 + 1) * 0.025;
}

const TRIGGERS = [
  { cx: 0, cz: 0, r: 1.9 },    // vrchol hory — až přímo u rozcestníku
  { cx: 0, cz: -2.4, r: 2.6 }, // až před vstupem do sálu
  { cx: 1.2, cz: -7.6, r: 2.0 }, // až přímo u lavičky hluboko v parku
  { cx: 0, cz: -1.6, r: 2.6 }, // až u dveří
  { cx: 0, cz: -2.0, r: 2.0 },
  { cx: 0, cz: -2.0, r: 2.6 }, // až u stromku
];
function checkTriggers() {
  if (seq || state.progress >= ZONES.length) return;
  const idx = state.progress;
  if (idx === 4) return; // podzim: nejdřív posbírat věci na opravu auta
  const zn = ZONES[idx], tr = TRIGGERS[idx];
  const dx = player.x - (zn.x + tr.cx), dz = player.z - ((zn.z || 0) + tr.cz);
  if (idx === 0 && player.y < MOUNTAIN_H - 1.6) return; // na Javorník se musí nejdřív vystoupat
  if (Math.hypot(dx, dz) < tr.r) triggerSeq(idx);
}

function updateSeq(dt, t) {
  if (!seq) return;
  const def = SEQ[seq.idx];
  seq.t += dt;
  const zn = ZONES[seq.idx];
  const baseY = ZBASE[seq.idx];
  // kamera podle klíčových záběrů
  const p = clamp01(seq.t / def.dur);
  const kp = lerpKeys(def.camP, p), kl = lerpKeys(def.camL, p);
  wantPos.set(zn.x + kp[0], baseY + kp[1], (zn.z || 0) + kp[2]);
  wantLook.set(zn.x + kl[0], baseY + kl[1], (zn.z || 0) + kl[2]);
  const k = 1 - Math.exp(-dt * 3.2);
  camPos.lerp(wantPos, k); camLook.lerp(wantLook, k);
  camera.position.copy(camPos); camera.lookAt(camLook);
  def.update(seq.t, def.dur, fx[zn.id]);
  if (!seq) return;
  if (seq.t >= def.dur) endSeq();
}

function updateGates(dt, t) {
  gates.forEach((g, i) => {
    if (!g.grp.visible) return;
    if (!g.open) {
      g.mat.opacity = 0.16 + Math.sin(t * 2.2 + i) * 0.07;
      g.glows.forEach((gl, j) => { gl.material.opacity = 0.5 + Math.sin(t * 3 + i + j) * 0.2; });
    } else {
      g.t += dt;
      const u = clamp01(g.t / 0.9);
      g.grp.position.y = easeOut(u) * 6.5;
      g.mat.opacity = (1 - u) * 0.25;
      g.cols.forEach(c => { c.material.opacity = (1 - u) * 0.85; });
      g.glows.forEach(gl => { gl.material.opacity = (1 - u) * 0.6; });
      if (u >= 1) g.grp.visible = false;
    }
  });
}

function updateParticles(dt, t, now) {
  // sníh kolem hráče
  {
    const { data, pos, box } = snow;
    const cx = player.x, cz = player.z;
    for (let i = 0; i < data.length; i++) {
      const p = data[i];
      p.y -= dt * (1.6 + p.sp * 1.4);
      p.x += Math.sin(t * 0.9 + p.ph) * dt * 0.9;
      if (p.y < 0) { p.y = box[1]; p.x = (Math.random() - .5) * box[0] + cx; p.z = (Math.random() - .5) * box[2] + cz; }
      pos[i * 3] = p.x + cx; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z + cz;
    }
    snow.pts.geometry.attributes.position.needsUpdate = true;
    const idxNear = nearestZone();
    const snowy = (idxNear === 0 || idxNear === 5 || idxNear === -1) ? 1 : (idxNear === 2 ? 0.35 : 0.6);
    snow.pts.material.opacity = 0.9 * snowy;
  }
  // déšť (jen dokud letní vzpomínka neproběhla / neběží její útlum)
  {
    const z = ZONES[2];
    const near = Math.abs(player.x - (z.x - 1.5)) < 20 && player.x < z.x + 5.5;
    let op = 0.75;
    if (seq && seq.idx === 2) op = 0.75 * (1 - smooth01((seq.t - 6.9) / 2.0));
    else if (state.progress > 2) op = 0;
    rain.pts.visible = near && op > 0.02;
    if (rain.pts.visible) {
      rain.pts.material.opacity = op;
      const { data, pos, box } = rain;
      for (let i = 0; i < data.length; i++) {
        const p = data[i];
        p.y -= dt * (12 + p.sp * 8);
        p.x -= dt * 2.2;
        if (p.y < 0) { p.y = box[1]; p.x = (Math.random() - .5) * box[0] + box[3]; p.z = (Math.random() - .5) * box[2] + box[4]; }
        pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
      }
      rain.pts.geometry.attributes.position.needsUpdate = true;
    }
  }
  // noty (Brno)
  {
    const d = Math.abs(player.x - ZONES[1].x);
    const op = Math.max(0, 1 - Math.max(0, d - 16) / 8);
    const boost = (seq && seq.idx === 1) ? 0.9 : ((state.progress > 1 && d < 10) ? 0.4 : 0.75);
    notes.pts.visible = op > 0.02;
    if (notes.pts.visible) {
      const { data, pos, box } = notes;
      const spd = (seq && seq.idx === 1) ? 1.6 : 1;
      for (let i = 0; i < data.length; i++) {
        const p = data[i];
        p.y += dt * (0.45 + p.sp * 0.35) * spd;
        p.x += Math.sin(t * 0.8 + p.ph) * dt * 0.7;
        if (p.y > box[1]) { p.y = 0.2; p.x = (Math.random() - .5) * box[0] + box[3]; p.z = (Math.random() - .5) * box[2] + box[4]; }
        pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
      }
      notes.pts.geometry.attributes.position.needsUpdate = true;
      notes.pts.material.opacity = op * boost;
    }
  }
  // světlušky (léto vpravo, Vánoce)
  for (const sys of [fireflies, firefliesXmas]) {
    const centerX = sys === fireflies ? ZONES[2].x + 4 : ZONES[5].x;
    const d = Math.abs(player.x - centerX);
    let op = Math.max(0, 1 - Math.max(0, d - 16) / 8);
    if (sys === fireflies) {
      if (seq && seq.idx === 2) op *= smooth01((seq.t - 8.4) / 1.8);
      else if (state.progress < 3) op *= 0.15;
    } else if (state.progress < 5) op *= 0.2;
    sys.pts.visible = op > 0.02;
    if (!sys.pts.visible) continue;
    const { data, pos } = sys;
    for (let i = 0; i < data.length; i++) {
      const p = data[i];
      pos[i * 3] = p.x + Math.sin(t * 0.7 + p.ph) * 1.3;
      pos[i * 3 + 1] = 0.8 + (Math.sin(t * 1.1 + p.ph * 2) * 0.5 + 0.5) * 1.8;
      pos[i * 3 + 2] = p.z + Math.cos(t * 0.6 + p.ph) * 1.1;
    }
    sys.pts.geometry.attributes.position.needsUpdate = true;
    sys.pts.material.opacity = 0.9 * op * (0.75 + 0.25 * Math.sin(t * 3));
  }
  // listí (podzim)
  {
    const d = Math.abs(player.x - ZONES[4].x);
    let op = Math.max(0, 1 - Math.max(0, d - 16) / 8);
    if (seq && seq.idx === 4) op *= 1;
    leaves.pts.visible = op > 0.02;
    if (leaves.pts.visible) {
      const { data, pos, box } = leaves;
      for (let i = 0; i < data.length; i++) {
        const p = data[i];
        p.y -= dt * (1.2 + p.sp * 0.8);
        p.x += Math.sin(t * 1.2 + p.ph) * dt * 1.4;
        if (p.y < 0) { p.y = box[1]; p.x = (Math.random() - .5) * box[0] + box[3]; p.z = (Math.random() - .5) * box[2] + box[4]; }
        pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
      }
      leaves.pts.geometry.attributes.position.needsUpdate = true;
      leaves.pts.material.opacity = 0.9 * op;
    }
  }
  // zlaté jiskry (Vánoce)
  {
    const d = Math.abs(player.x - ZONES[5].x);
    let op = Math.max(0, 1 - Math.max(0, d - 16) / 8);
    if (seq && seq.idx === 5) op *= smooth01((seq.t - 0.3) / 1.2);
    else if (state.progress < 6) op *= 0.25;
    sparkles.pts.visible = op > 0.02;
    if (sparkles.pts.visible) {
      const { data, pos, box } = sparkles;
      for (let i = 0; i < data.length; i++) {
        const p = data[i];
        p.y += dt * (0.35 + p.sp * 0.4);
        if (p.y > box[1]) { p.y = 0.1; p.x = (Math.random() - .5) * box[0] + box[3]; p.z = (Math.random() - .5) * box[2] + box[4]; }
        pos[i * 3] = p.x + Math.sin(t * 1.4 + p.ph) * 0.4;
        pos[i * 3 + 1] = p.y;
        pos[i * 3 + 2] = p.z;
      }
      sparkles.pts.geometry.attributes.position.needsUpdate = true;
      sparkles.pts.material.opacity = 0.9 * op * (0.7 + 0.3 * Math.sin(t * 4));
    }
  }
  // mimořádné spršky
  for (let i = bursts.length - 1; i >= 0; i--) {
    const b = bursts[i];
    b.age += dt;
    const { vel, posArr } = b;
    for (let j = 0; j < vel.length; j++) {
      const v = vel[j];
      v.y += b.gravity * dt;
      posArr[j * 3] += v.x * dt; posArr[j * 3 + 1] += v.y * dt; posArr[j * 3 + 2] += v.z * dt;
      if (posArr[j * 3 + 1] < 0.05) { posArr[j * 3 + 1] = 0.05; v.y = Math.abs(v.y) * 0.25; }
    }
    b.pts.geometry.attributes.position.needsUpdate = true;
    b.mat.opacity = clamp01(1 - (b.age - b.life * 0.6) / (b.life * 0.4));
    if (b.age > b.life) {
      world.remove(b.pts); b.pts.geometry.dispose(); b.mat.dispose();
      bursts.splice(i, 1);
    }
  }
  // padající hvězda
  if (shoot.active) {
    shoot.t += dt;
    const u = clamp01(shoot.t / 0.65);
    shootingStar.position.lerpVectors(shoot.from, shoot.to, u);
    shootingStar.material.opacity = Math.sin(u * Math.PI);
    if (u >= 1) { shoot.active = false; shootingStar.visible = false; }
  }
}

function nearestZone() {
  let zi = -1, best = 1e9;
  ZONES.forEach((z, i) => { const d = Math.hypot(player.x - z.x, player.z - (z.z || 0)); if (d < best) { best = d; zi = i; } });
  return best < ISLAND_R + 2 ? zi : -1;
}

let palT = 0;
function updatePalette(dt, t) {
  const zi = nearestZone();
  let target = PALETTES.default;
  if (zi >= 0) {
    const zn = ZONES[zi];
    target = THEME_PAL[zn.theme];
    if (zn.theme === 'summer' && state.progress <= 2) {
      // před prožitím letní vzpomínky je zóna pod mrakem
      const inStorm = !(seq && seq.idx === 2 && seq.t > 7.0) && player.x < zn.x + 5.0;
      if (inStorm) target = PALETTES.storm;
      else if (seq && seq.idx === 2) target = PALETTES.summer;
    }
  }
  const k = 1 - Math.exp(-dt * 1.9);
  curPal.bg = lerpHex(curPal.bg, target.bg, k);
  curPal.fog = lerpHex(curPal.fog, target.fog, k);
  curPal.hemiSky = lerpHex(curPal.hemiSky, target.hemiSky, k);
  curPal.hemiGround = lerpHex(curPal.hemiGround, target.hemiGround, k);
  curPal.dirColor = lerpHex(curPal.dirColor, target.dirColor, k);
  curPal.warm = lerpHex(curPal.warm, target.warm, k);
  curPal.accent = lerpHex(curPal.accent, target.accent, k);
  curPal.fogNear += (target.fogNear - curPal.fogNear) * k;
  curPal.fogFar += (target.fogFar - curPal.fogFar) * k;
  curPal.hemiInt += (target.hemiInt - curPal.hemiInt) * k;
  curPal.dirInt += (target.dirInt - curPal.dirInt) * k;
  curPal.starOp += (target.starOp - curPal.starOp) * k;
  scene.background.set(curPal.bg);
  scene.fog.color.set(curPal.fog);
  scene.fog.near = curPal.fogNear; scene.fog.far = curPal.fogFar;
  hemiLight.color.set(curPal.hemiSky); hemiLight.groundColor.set(curPal.hemiGround); hemiLight.intensity = curPal.hemiInt * 1.75;
  dirLight.color.set(curPal.dirColor); dirLight.intensity = curPal.dirInt * 2.0;
  fx.stars.opacity = curPal.starOp;
  // lokální světla zóny
  if (zi >= 0) {
    const z = ZONES[zi];
    const isFire = z.theme === 'autumn';
    const isDoor = z.theme === 'haunted';
    warmLight.color.set(isFire ? '#ff9a3c' : curPal.warm);
    accentLight.color.set(isDoor ? '#8fe3a8' : curPal.accent);
    if (isFire) { warmLight.position.set(z.x + 3.8, 1.2, z.z + 2.0); warmLight.intensity = 2.6 + Math.sin(t * 9) * 0.5 + Math.sin(t * 13) * 0.3; }
    else if (isDoor) { warmLight.position.set(z.x, 1.4, z.z - 2.6); warmLight.intensity = 1.8; }
    else { warmLight.position.set(z.x, 2.4, z.z + 2.4); warmLight.intensity = 2.0; }
    accentLight.position.set(z.x, 3.0, z.z - 2.4);
    accentLight.intensity = 1.6 + Math.sin(t * 2.2) * 0.4;
  } else {
    warmLight.intensity = Math.max(0, warmLight.intensity - dt * 2);
    accentLight.intensity = Math.max(0, accentLight.intensity - dt * 2);
  }
  // světlo sleduje hráče
  dirLight.position.set(player.x - 10, player.y + 22, player.z + 10);
  dirLight.target.position.set(player.x, player.y - 1, player.z - 2);
  dirLight.target.updateMatrixWorld();
  // mírné pulzování hvězd
  palT = t;
  return zi;
}

function collectQuestItem(it) {
  const aut = fx[ZONES[4].id];
  if (!aut || it.taken) return;
  it.taken = true; it.sp.visible = false; it.gl.visible = false;
  const wx = ZONES[4].x + it.x, wz = ZONES[4].z + it.z;
  spawnBurst({ x: wx, y: 1.2, z: wz }, 'sparks', 36);
  if (!state.muted) melody([440, 554, 659, 784], 0.13, 'triangle', 0.04);
  if (aut.qItems.every(q => q.taken)) {
    aut.ready = true;
    spawnBurst({ x: ZONES[4].x, y: 2.0, z: ZONES[4].z - 3.2 }, 'hearts', 40);
    if (!state.muted) melody([392, 494, 587, 784, 988], 0.15, 'sine', 0.04);
  }
}
const minigame = { active: false, t: 0, bolt: 0, zone: 0.5, zoneW: 0.28, speed: 0.72 };
function openMinigame() {
  if (minigame.active || seq || !state.started) return;
  const aut = fx[ZONES[4].id];
  if (!aut || !aut.ready) return;
  minigame.active = true;
  minigame.bolt = 0; minigame.t = 0;
  minigame.zone = 0.18 + Math.random() * 0.44;
  minigame.zoneW = 0.28;
  document.querySelectorAll('.mg-bolt').forEach(b => b.classList.remove('on'));
  const zEl = document.getElementById('mgZone');
  zEl.style.left = (minigame.zone * 100) + '%';
  zEl.style.width = (minigame.zoneW * 100) + '%';
  document.getElementById('minigame').classList.remove('hidden');
  input.joyX = 0; input.joyY = 0; player.target = null; marker.visible = false;
}
function updateMinigame(dt) {
  if (!minigame.active) return;
  minigame.t += dt;
  const u = (Math.sin(minigame.t * minigame.speed * Math.PI) + 1) / 2;
  document.getElementById('mgNeedle').style.left = (u * 100) + '%';
}
function mgPress() {
  if (!minigame.active) return;
  const u = (Math.sin(minigame.t * minigame.speed * Math.PI) + 1) / 2;
  const center = minigame.zone + minigame.zoneW / 2;
  if (Math.abs(u - center) < minigame.zoneW * 0.62) {
    const bolts = document.querySelectorAll('.mg-bolt');
    if (bolts[minigame.bolt]) bolts[minigame.bolt].classList.add('on');
    minigame.bolt++;
    if (!state.muted) sfxRatchet();
    if (minigame.bolt >= 3) {
      document.getElementById('minigame').classList.add('hidden');
      minigame.active = false;
      const aut = fx[ZONES[4].id];
      if (aut) aut.questDone = true;
      spawnBurst({ x: ZONES[4].x, y: 1.6, z: ZONES[4].z - 3.4 }, 'sparks', 60);
      if (!state.muted) { cuteVoice('m', 2, 1.0, 'happy'); setTimeout(() => cuteVoice('a', 2, 1.0, 'happy'), 260); }
      setTimeout(() => { if (!seq && state.progress === 4) triggerSeq(4); }, 220);
    } else {
      minigame.t = 0;
      minigame.speed = 0.72 + minigame.bolt * 0.16;
      minigame.zone = 0.16 + Math.random() * 0.46;
      minigame.zoneW = Math.max(0.24, 0.28 - minigame.bolt * 0.015);
      const zEl = document.getElementById('mgZone');
      zEl.style.left = (minigame.zone * 100) + '%';
      zEl.style.width = (minigame.zoneW * 100) + '%';
    }
  } else {
    if (!state.muted) beep(160, 0.1, 'sine', 0.04);
    const p = document.querySelector('.mg-panel');
    p.style.transform = 'translateX(-6px)';
    setTimeout(() => { p.style.transform = 'translateX(4px)'; }, 70);
    setTimeout(() => { p.style.transform = 'translateX(0)'; }, 140);
  }
}
document.getElementById('mgBtn').addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); mgPress(); });

function nearestCarItem() {
  const aut = fx[ZONES[4].id];
  if (!aut || !aut.qItems) return null;
  let best = null, bd = 1e9;
  for (const it of aut.qItems) {
    if (it.taken) continue;
    const d = Math.hypot(player.x - (ZONES[4].x + it.x), player.z - (ZONES[4].z + it.z));
    if (d < bd) { bd = d; best = it; }
  }
  return best ? { it: best, d: bd } : null;
}
function clickableQuest() {
  const p = state.progress;
  if (p === 2 && !state.tramDone) {
    const st = fx[ZONES[1].id] && fx[ZONES[1].id].traffic && fx[ZONES[1].id].traffic.stop;
    if (st) {
      const x = ZONES[1].x + st.x, z = ZONES[1].z + st.z;
      if (Math.hypot(player.x - x, player.z - z) < 5.5) return { x, y: 2.8, z, act: () => startRide() };
    }
  } else if (p === 4) {
    const aut = fx[ZONES[4].id];
    if (aut && aut.qItems) {
      const ni = nearestCarItem();
      if (ni) {
        const it = ni.it;
        const x = ZONES[4].x + it.x, z = ZONES[4].z + it.z;
        if (ni.d < 6.5) return { x, y: 2.4, z, act: () => collectQuestItem(it) };
      } else if (!aut.questDone) {
        const x = ZONES[4].x, z = ZONES[4].z - 3.2;
        if (Math.hypot(player.x - x, player.z - z) < 7.0) return { x, y: 2.9, z, act: () => openMinigame() };
      }
    }
  }
  return null;
}
const _proj = new THREE.Vector3();
function tryQuestClick(cx, cy) {
  if (!state.started || intro || slide || ride || seq) return false;
  const q = clickableQuest();
  if (!q) return false;
  _proj.set(q.x, q.y, q.z).project(camera);
  if (_proj.z > 1) return false;
  const sx = (_proj.x * 0.5 + 0.5) * window.innerWidth;
  const sy = (-_proj.y * 0.5 + 0.5) * window.innerHeight;
  if (Math.hypot(cx - sx, cy - sy) < 104) { q.act(); return true; }
  return false;
}

function questHintInfo() {
  const p = state.progress;
  if (p === 0) return { text: HINTS.climb, x: ZONES[0].x, z: ZONES[0].z, r: 26 };
  if (p === 1) return { text: HINTS.concert, x: ZONES[1].x, z: ZONES[1].z - 2.2, r: 17 };
  if (p === 2 && !state.tramDone) return { text: HINTS.tram, x: ZONES[1].x + 4.2, z: ZONES[1].z + 2.5, r: 12 };
  if (p === 2 && state.tramDone) return { text: HINTS.rain, x: ZONES[2].x + 1.2, z: ZONES[2].z - 7.6, r: 24 };
  if (p === 3) return { text: HINTS.ghost, x: ZONES[3].x, z: ZONES[3].z - 2.4, r: 15 };
  if (p === 4) {
    const aut = fx[ZONES[4].id];
    if (aut && aut.qItems) {
      const ni = nearestCarItem();
      if (ni) return { text: HINTS.carParts, x: ZONES[4].x + ni.it.x, z: ZONES[4].z + ni.it.z, r: 16 };
      return { text: HINTS.carFix, x: ZONES[4].x, z: ZONES[4].z - 3.2, r: 13 };
    }
  }
  if (p === 5) return { text: HINTS.xmas, x: ZONES[5].x, z: ZONES[5].z - 3.2, r: 16 };
  return null;
}
let hintWas = false, lastThinkT = -99;
function updateHint() {
  const bar = document.getElementById('hintBar');
  if (!bar) return;
  const hide = () => { bar.classList.add('hidden'); };
  if (!state.started || intro || slide || ride || seq || minigame.active) { hide(); return; }
  if (state.progress === 1 && !slide && player.x < ZONES[0].x + 7 && player.y > 0.5) {
    document.getElementById('hintText').textContent = HINTS.slide;
    bar.classList.remove('hidden');
    return;
  }
  const info = questHintInfo();
  if (!info) { hide(); return; }
  const d = Math.hypot(player.x - info.x, player.z - info.z);
  if (d < info.r) {
    document.getElementById('hintText').textContent = info.text;
    bar.classList.remove('hidden');
    if (!hintWas && (performance.now() / 1000) - lastThinkT > 8) { lastThinkT = performance.now() / 1000; if (!state.muted) cuteVoice('a', 1, 0.8, 'think'); }
    hintWas = true;
  } else { hintWas = false; hide(); }
}
// jemná zlatá stopa po zemi k cíli (decentní, ne velká nápověda)
let guideDots = null;
function updateGuideTrail(t) {
  const active = state.started && !intro && !slide && !ride && !seq && !minigame.active && state.progress < ZONES.length;
  let tx = null, tz = null;
  if (active) {
    if (questMarker && questMarker.visible) { tx = questMarker.position.x; tz = questMarker.position.z; }
    else { const info = questHintInfo(); if (info) { tx = info.x; tz = info.z; } }
  }
  if (!guideDots) {
    guideDots = [];
    for (let i = 0; i < 13; i++) {
      const sp = makeGlowSprite('#ffe9a6', 0.5, 0.3);
      sp.visible = false; world.add(sp); guideDots.push(sp);
    }
  }
  const on = active && tx !== null && Math.hypot(tx - player.x, tz - player.z) > 3.5;
  guideDots.forEach((sp, i) => {
    if (!on) { sp.visible = false; return; }
    const k = (i + 1) / (guideDots.length + 1);
    const x = player.x + (tx - player.x) * k;
    const blend = smooth01((k - 0.55) / 0.45);
    const baseZ = routeZ(x) * (1 - blend) + tz * blend;
    const z = i === guideDots.length - 1 ? tz : baseZ + Math.sin(x * 0.55 + i * 0.4) * 0.45 * k;
    sp.position.set(x, terrainHeight(x, z) + 0.22 + Math.sin(t * 1.8 + i) * 0.04, z);
    sp.visible = true;
    sp.scale.setScalar(0.42 - k * 0.14);
    sp.material.opacity = (0.34 - k * 0.18) * (0.75 + Math.sin(t * 2.2 - i * 0.6) * 0.25);
  });
}

function updateQuestMarker(t) {
  if (!state.started || intro || slide || ride || seq) { if (questMarker) questMarker.visible = false; return; }
  let kind = '', x = 0, y = 0, z = 0;
  const p = state.progress;
  if (p === 0) { kind = 'flag'; x = ZONES[0].x; y = MOUNTAIN_H + 3.4; z = ZONES[0].z - 1; }
  else if (p === 1) { kind = 'note'; x = ZONES[1].x; y = 4.4; z = ZONES[1].z - 2.6; }
  else if (p === 2 && !state.tramDone) {
    const st = fx[ZONES[1].id] && fx[ZONES[1].id].traffic && fx[ZONES[1].id].traffic.stop;
    if (st) { kind = 'tram'; x = ZONES[1].x + st.x; y = 3.6; z = ZONES[1].z + st.z; }
  } else if (p === 2 && state.tramDone) { kind = 'note'; x = ZONES[2].x + 1.2; y = 3.6; z = ZONES[2].z - 7.6; }
  else if (p === 3) { kind = 'ghost'; x = ZONES[3].x; y = 3.6; z = ZONES[3].z - 2.6; }
  else if (p === 4) {
    const aut = fx[ZONES[4].id];
    if (aut && aut.qItems) {
      const ni = nearestCarItem();
      if (ni) { const it = ni.it; kind = it.kind; x = ZONES[4].x + it.x; y = 2.6; z = ZONES[4].z + it.z; }
      else { kind = 'wrench'; x = ZONES[4].x; y = 2.9; z = ZONES[4].z - 3.2; }
    }
  } else if (p === 5) { kind = 'star'; x = ZONES[5].x - 3.1; y = 8.6; z = ZONES[5].z - 5.6; }
  if (!kind) { if (questMarker) questMarker.visible = false; if (questRing) questRing.visible = false; return; }
  if (questMarker && questMarkerKind !== kind) { questMarkerKind = kind; questMarker.material.map = questIconTexture(kind); questMarker.material.needsUpdate = true; }
  else if (!questMarker) { questMarkerKind = ''; }
  setQuestMarkerPos(x, y, z);
  const qc = clickableQuest();
  const pul = qc ? 1.7 + Math.sin(t * 5.5) * 0.22 : 1.45;
  if (questMarker) questMarker.scale.set(pul, pul, 1);
  if (!questRing) {
    const ringTex = pxTexture(48, 48, (ctx) => {
      ctx.clearRect(0, 0, 48, 48);
      ctx.strokeStyle = '#ffe9a6'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(24, 24, 18, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(24, 24, 21, 0, Math.PI * 2); ctx.stroke();
    });
    questRing = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex, transparent: true, depthWrite: false, depthTest: false }));
    questRing.renderOrder = 11; scene.add(questRing);
  }
  questRing.visible = !!qc;
  if (qc) {
    questRing.position.copy(questMarker.position);
    const rs = 2.1 + Math.sin(t * 5.5) * 0.28;
    questRing.scale.set(rs, rs, 1);
    questRing.material.opacity = 0.75 + Math.sin(t * 5.5) * 0.2;
  }
  if (questMarkerKind !== kind) { questMarkerKind = kind; questMarker.material.map = questIconTexture(kind); questMarker.material.needsUpdate = true; }
}

function updateWorldAnims(dt, t) {
  // neustálé drobné animace objektů (i mimo sekvence)
  const zi = nearestZone();
  // Brno: provoz na ulici
  const tr = fx[ZONES[1].id] && fx[ZONES[1].id].traffic;
  if (tr && !ride) {
    tr.cars.forEach((c, i) => {
      const span = 28;
      let x = ((c.offset + t * c.speed * c.dir) % span + span) % span - span / 2;
      c.grp.position.set(x, 0, c.lane);
      c.grp.rotation.y = c.dir > 0 ? 0 : Math.PI;
    });
    const trX = ((t * 3.0 + 7) % 30) - 15;
    tr.tram.position.set(-trX, 0, 6.0);
    tr.tram.rotation.y = 0;
    tr.peds.forEach((p, i) => {
      const span = 26;
      let x = ((p.off + t * p.speed * p.dir) % span + span) % span - span / 2;
      p.sp.position.x = x;
      p.sp.position.y = 1.32 + Math.abs(Math.sin(t * 6 + i)) * 0.06;
    });
  }
  // léto: smutné obláčky před smířením
  const sum = fx[ZONES[2].id];
  if (sum && sum.sadA) {
    const sadPhase = state.progress === 2 && !seq && player.x > ZONES[2].x - 21 && player.x < ZONES[2].x + 3;
    sum.sadA.visible = sadPhase;
    sum.sadB.visible = sadPhase;
    sum.paperPlane.visible = false;
    if (sadPhase) {
      sum.sadA.material.opacity = 0.9;
      sum.sadB.material.opacity = 0.9;
      sum.sadA.position.set(player.x, 3.7 + Math.sin(t * 1.5) * 0.08, player.z);
      sum.sadB.position.set(companion.x, 3.7 + Math.sin(t * 1.5 + 1) * 0.08, companion.z);
    }
  }
  if (zi === 3) {
    const f = fx[ZONES[3].id];
    if (f && f.door && state.progress < 4 && (!seq || seq.idx !== 3)) {
      const knocking = (t % 4.2) > 2.9;
      const k = knocking ? Math.sin(t * 48) * 0.04 : 0;
      f.door.position.z = -2.75 + Math.abs(k) * 1.2;
      f.door.rotation.z = k * 0.25;
      if (f.boss && f.boss.visible) {
        f.boss.position.y = 1.05 + Math.sin(t * 1.8) * 0.16;
        f.boss.rotation.y = Math.sin(t * 0.8) * 0.25;
        f.boss.scale.setScalar(1 + Math.sin(t * 2.4) * 0.04);
      }
    }
  }
  if (zi === 4) {
    const f = fx[ZONES[4].id];
    if (f && f.flame && (!seq || seq.idx !== 4)) {
      f.flame.material.opacity = 0.6 + Math.sin(t * 11) * 0.1;
      f.flame.scale.setScalar(2.2 + Math.sin(t * 7) * 0.15);
    }
    if (f && f.engineLight && (!seq || seq.idx !== 4) && state.progress < 5) {
      f.engineLight.visible = Math.sin(t * 9) > 0.2;
    }
  }
  if (zi === 5) {
    const f = fx[ZONES[5].id];
    if (f && f.star) f.star.material.opacity = (state.progress >= 6 ? 0.95 : 0.55) + Math.sin(t * 3) * 0.1;
    if (f && f.clock) f.clock.material.opacity = 0;
  }
  // podzim: quest na opravu auta (3 předměty)
  const aut = fx[ZONES[4].id];
  if (aut && aut.qItems) {
    const qActive = state.progress === 4 && !seq && !ride && !slide;
    aut.qItems.forEach((it, qi) => {
      if (it.taken) { it.sp.visible = false; it.gl.visible = false; return; }
      it.sp.visible = qActive; it.gl.visible = qActive;
      if (!qActive) return;
      it.sp.position.y = 1.15 + Math.sin(t * 3 + qi * 1.3) * 0.12;
      it.gl.position.y = 1.05 + Math.sin(t * 2.2 + qi) * 0.08;
      // sbírá se kliknutím na ikonu předmětu (tryQuestClick)
    });
  }
  // značka aktuálního questu (ikonka bez textu), nápověda a decentní stopa
  updateQuestMarker(t);
  updateHint();
  updateGuideTrail(t);
  if (brokenHeartSprite && state.started && state.progress === 2 && !seq && !ride && !intro) {
    const z2 = ZONES[2];
    const near = Math.hypot(player.x - (z2.x + 1.2), player.z - (z2.z - 7.6)) < 24;
    brokenHeartSprite.visible = near;
    if (near) {
      brokenHeartSprite.position.set(z2.x + 1.2, 3.15 + Math.sin(t * 1.5) * 0.05, z2.z - 7.3);
      brokenHeartSprite.material.opacity = 0.72 + Math.sin(t * 1.9) * 0.12;
      brokenHeartSprite.scale.set(1.35, 1.28, 1);
    }
  }
  // průvodce cestou (zlatý praporek před hráčem)
  if (state.started && !seq && state.progress < ZONES.length) {
    const gx = player.x + 4.2, gz = 0;
    if (gx < ZONES[ZONES.length - 1].x + 4) {
      guide.visible = true;
      guide.position.set(gx, groundY(gx, 0) + 1.9 + Math.sin(t * 2.4) * 0.25, gz - 0.3);
      guide.material.opacity = 0.35 + Math.sin(t * 3) * 0.12;
    } else guide.visible = false;
  } else guide.visible = false;
  // finálový ohňostroj
  if (ending && state.started && !seq) {
    endingT += dt;
  }
}


// --- automatický pád/sklouznutí z Javorníku po prožití vzpomínky ------------
let slide = null;
function startSlide() {
  if (!state.muted) { cuteVoice('a', 2, 0.9); setTimeout(() => cuteVoice('m', 2, 0.8), 140); }
  slide = { t: 0, x0: player.x, z0: player.z, snowTick: -1 };
  document.body.classList.add('cinema');
  if (!state.muted) { beep(520, 0.12, 'triangle', 0.05, 0, -260); beep(240, 0.2, 'triangle', 0.045, 0.12, -120); }
}
function updateSlide(dt, t) {
  slide.t += dt;
  const it = slide.t;
  let x, z;
  if (it < 0.5) { x = slide.x0 + it * 0.6; z = slide.z0 - it * 0.3; }
  else if (it < 3.4) {
    const u = easeInOut((it - 0.5) / 2.9);
    x = slide.x0 + 0.3 + (20.4 - (slide.x0 + 0.3)) * u;
    z = slide.z0 - 0.15 + (routeZ(20.4) - 0.4 - slide.z0) * u;
  } else { const u = clamp01((it - 3.4) / 1.3); x = 20.4 + u * 1.6; z = routeZ(x) + 0.35; }
  const y = terrainHeight(x, z);
  player.x = x; player.z = z; player.y = y;
  const onButt = it > 0.35 && it < 4.3;
  const fr = Math.floor(it * 10) % 2;
  if (onButt) {
    // Adélka sedí na zadku a sjíždí po svahu — jasně čitelná póza ze strany
    adelActor.sprite.material = slideFrames[fr];
    adelActor.sprite.scale.set(1.18, 1.18, 1);
    adelActor.sprite.rotation.z = -0.22 + Math.sin(it * 6) * 0.04;
    adelActor.grp.position.set(x, y + 0.12, z - 0.55);
    // Martin sjíždí vedle ní, taky po zadku
    martinActor.grp.visible = true;
    martinActor.sprite.material = slideFramesM[1 - fr];
    martinActor.sprite.scale.set(1.18, 1.18, 1);
    martinActor.sprite.rotation.z = -0.2 + Math.sin(it * 6 + 1) * 0.04;
    martinActor.grp.position.set(x - 0.35, terrainHeight(x - 0.35, z + 0.75) + 0.12, z + 0.75);
    if (Math.floor(it * 8) !== slide.snowTick) {
      slide.snowTick = Math.floor(it * 8);
      spawnBurst({ x: x - 1.0, y: y + 0.35, z: z - 0.3 }, 'snow', 26);
      spawnBurst({ x: x - 1.0, y: terrainHeight(x - 0.35, z + 0.75) + 0.35, z: z + 1.0 }, 'snow', 18);
      if (!state.muted) beep(120 + Math.random() * 45, 0.06, 'sine', 0.022);
    }
  } else {
    adelActor.sprite.material = adelFrames[it < 0.35 ? 1 : 0];
    adelActor.sprite.scale.set(1, 1, 1);
    adelActor.sprite.rotation.z = 0;
    adelActor.grp.position.set(x, y, z);
    martinActor.grp.position.set(x - 0.5, terrainHeight(x - 0.5, z + 0.8), z + 0.8);
    martinActor.sprite.material = martinFrames[0];
    martinActor.sprite.scale.set(1, 1, 1);
    martinActor.sprite.rotation.z = 0;
  }
  companion.x = x - 0.35; companion.z = z + 0.75;
  companion.y = terrainHeight(companion.x, companion.z);
  companion.visible = true;
  updatePalette(dt, t);
  updateParticles(dt, t, performance.now());
  const w = window.innerWidth, h = window.innerHeight;
  const off = h > w * 1.05 ? [-5.6, 3.2, 6.4] : [-6.0, 3.0, 6.6];
  introCamPos.set(x + off[0], y + off[1], z + off[2]);
  introCamLook.set(x + 1.4, y + 1.0, z + 0.1);
  const k = 1 - Math.exp(-dt * 4.0);
  camPos.lerp(introCamPos, k); camLook.lerp(introCamLook, k);
  camera.position.copy(camPos); camera.lookAt(camLook);
  if (it >= 5.0) {
    for (const [a, fr2] of [[adelActor, adelFrames[0]], [martinActor, martinFrames[0]]]) {
      a.sprite.rotation.z = 0; a.sprite.scale.set(1, 1, 1); a.sprite.material = fr2;
    }
    player.x = 22.0; player.z = routeZ(22.0); player.y = terrainHeight(player.x, player.z);
    adelActor.grp.position.set(player.x, player.y, player.z);
    companion.x = player.x - 1.4; companion.z = player.z + 0.9;
    companion.y = terrainHeight(companion.x, companion.z);
    martinActor.grp.position.set(companion.x, companion.y, companion.z);
    document.body.classList.remove('cinema');
    slide = null;
  }
}

// --- šalina (tramvaj) v Brně: odveze naše dva dál do další etapy ------------
let ride = null;
function startRide() {
  if (ride) return;
  if (!state.muted) cuteVoice('a', 2, 0.85);
  ride = { t: 0, phase: 'arrive', boarded: false, arrived: false, darkOn: false };
  document.body.classList.add('cinema');
  input.joyX = 0; input.joyY = 0; player.target = null; marker.visible = false;
  knobEl.style.transform = 'translate(0px, 0px)';
}
function updateRide(dt, t) {
  ride.t += dt;
  const it = ride.t;
  const z = ZONES[1];
  const tr = fx[z.id] && fx[z.id].traffic;
  const sx = z.x + (tr ? tr.stop.x : 4.2);
  const TW = document.getElementById('tramWindow');
  // tram: přijede 0–2.0, stojí 2.0–3.2, odjíždí 3.2–8.6
  let tx = 4.2;
  if (it < 2.0) tx = -9 + (4.2 + 9) * easeOut(it / 2.0);
  else if (it < 3.2) tx = 4.2;
  else tx = 4.2 + Math.pow(Math.min(1, (it - 3.2) / 5.2), 1.7) * 34;
  if (tr) { tr.tram.position.set(z.x + tx, 0, 6.0); tr.tram.rotation.y = 0; }
  const tramZ = z.z + 6.0;

  if (it < 3.1 && !ride.boarded) {
    const u = smooth01((it - 1.2) / 1.4);
    player.x += (sx - player.x) * u;
    player.z += (4.5 - player.z) * u;
    player.y = 0;
    companion.x = sx - 0.8; companion.z = 4.5; companion.y = 0;
    companion.visible = true; martinActor.grp.visible = true; adelActor.grp.visible = true;
    adelActor.grp.position.set(player.x, 0, player.z);
    martinActor.grp.position.set(companion.x, 0, companion.z);
    adelActor.sprite.material = adelFrames[(Math.floor(it * 8) % 3) + 1] || adelFrames[0];
  } else if (!ride.boarded && it >= 3.1) {
    ride.boarded = true;
    adelActor.grp.visible = false; martinActor.grp.visible = false;
    if (!state.muted) { cuteVoice('a', 1, 0.8); setTimeout(() => cuteVoice('m', 1, 0.8), 200); }
  }
  // pohled z tramvaje přes okno (3.4–8.6)
  const windowPhase = it >= 3.4 && it < 8.7;
  if (TW) TW.classList.toggle('hidden', !windowPhase);
  if (!ride.arrived) {
    if (!ride.boarded || it < 3.4) {
      // kamera sleduje tramvaj zvenku
      const cx = z.x + 2.4 + Math.max(0, tx - 4.2) * 0.85;
      introCamPos.set(cx, 2.8, 10.6);
      introCamLook.set(z.x + 4.2 + Math.max(0, tx - 4.2) * 0.85, 1.5, 4.7);
      camera.position.copy(introCamPos); camPos.copy(introCamPos); camLook.copy(introCamLook); camera.lookAt(introCamLook);
    } else if (windowPhase) {
      // uvnitř tramvaje, díváme se oknem ven (ubíhající náměstí, světla, domy, pak stromy)
      const sway = Math.sin(t * 3.1) * 0.035;
      camera.position.set(z.x + tx + 0.4, 1.62 + Math.sin(t * 7.5) * 0.02 + sway, tramZ - 0.18);
      camera.lookAt(z.x + tx + 0.4, 1.72 + sway, tramZ - 14);
      camera.rotation.z = Math.sin(t * 2.3) * 0.012;
      camPos.copy(camera.position);
    } else {
      // ztmavení na konci jízdy — je jasné, že se jelo tramvají
      const u = clamp01((it - 8.7) / 0.8);
      camera.position.set(z.x + tx + 0.4, 1.62, tramZ - 0.18);
      camera.lookAt(z.x + tx + 0.4, 1.72, tramZ - 14);
      if (fadeEl) {
        if (!ride.darkOn) { fadeEl.style.background = '#05070f'; ride.darkOn = true; }
        fadeEl.style.opacity = String(u);
      }
    }
    if (fadeEl && it < 8.7 && ride.darkOn) { fadeEl.style.opacity = String(clamp01(1 - (it - 8.7) / 0.4)); }
    if (fadeEl && it < 8.7 && !ride.darkOn) fadeEl.style.opacity = '0';
    updateParticles(dt, t, performance.now());
  }
  if (it >= 9.5 && !ride.arrived) {
    ride.arrived = true;
    player.x = ZONES[2].x - 9; player.z = routeZ(player.x); player.y = terrainHeight(player.x, player.z);
    companion.x = player.x - 1.4; companion.z = player.z + 0.9; companion.y = terrainHeight(companion.x, companion.z);
    companion.visible = false; martinActor.grp.visible = false; adelActor.grp.visible = true;
    camPos.set(player.x - 9.4, 5.2, player.z + 0.8); camLook.set(player.x + 3.8, 1.6, player.z - 0.2);
    camera.position.copy(camPos); camera.lookAt(camLook);
    updatePalette(0.016, t);
    if (TW) TW.classList.add('hidden');
  }
  if (ride.arrived) {
    const out = clamp01((it - 9.8) / 1.4);
    if (fadeEl) fadeEl.style.opacity = String(1 - out);
    followCamera(dt);
    updatePlayer(dt, t);
    updateCompanion(dt, t);
    updatePalette(dt, t);
    updateParticles(dt, t, performance.now());
  }
  if (it >= 11.5) {
    if (fadeEl) { fadeEl.style.opacity = '0'; fadeEl.style.background = '#f6f1e4'; }
    if (TW) TW.classList.add('hidden');
    document.body.classList.remove('cinema');
    state.tramDone = true;
    save();
    ride = null;
  }
}


// ---------------------------------------------------------------------------
//  LOOP
// ---------------------------------------------------------------------------
function maybeRender() {
  if (window.__noRender) return;
  if (window.__manualRender && !window.__renderNow) return;
  window.__renderNow = false;
  renderer.setRenderTarget(rt);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderer.render(postScene, postCam);
}
let last = performance.now();
let tAcc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
  last = now; tAcc += dt;
  const t = tAcc;
  bgmUpdate(); ambUpdate(); introChatUpdate(!!intro);
  if (state.ended) { maybeRender(); return; }
  if (minigame.active) {
    updateMinigame(dt);
    maybeRender();
    return;
  }
  if (intro) {
    updateIntro(dt, t);
    maybeRender();
    return;
  }
  if (slide) {
    updateSlide(dt, t);
    maybeRender();
    return;
  }
  if (ride) {
    updateRide(dt, t);
    maybeRender();
    return;
  }
  if (!state.started) {
    // jemný náhled světa za startovací obrazovkou
    updatePalette(dt, t);
    followCamera(dt, true);
    maybeRender();
    return;
  }
  if (seq) updateSeq(dt, t);
  updatePlayer(dt, t);
  // po vrcholu: hráč musí kus sejít sám, pak uklouzne a sjede po zadku
  if (state.started && !seq && !slide && !ride && state.progress === 1 && !intro) {
    const z0 = ZONES[0];
    if (player.x > z0.x + 0.8 && player.y < MOUNTAIN_H - 1.15 && player.x < z0.x + 9.5) startSlide();
  }
  if (!seq) checkTriggers();
  if (!seq && !minigame.active && state.progress === 4) {
    const ni = nearestCarItem();
    if (ni && ni.d < 1.7) collectQuestItem(ni.it);
  }
  /* tramvaj se spouští kliknutím na ikonu na zastávce */
  updateCompanion(dt, t);
  if (!seq) followCamera(dt);
  updatePalette(dt, t);
  updateParticles(dt, t, now);
  updateGates(dt, t);
  updateWorldAnims(dt, t);
  maybeRender();
}

// ---------------------------------------------------------------------------
//  BOOT
// ---------------------------------------------------------------------------
async function boot() {
  try { await document.fonts.ready; } catch (e) {}
  preloadSfx(); initBgm(); initAmb();
  resize();
  fadeEl = document.getElementById('fadeOverlay');
  buildWorld();
  buildIntroRoom();
  player.x = state.x; player.z = state.z; player.y = groundY(player.x, player.z);
  companion.x = player.x - 1.5; companion.z = player.z + 0.9;
  if (state.progress >= ZONES.length) ending = true;
  followCamera(0.016, true);
  last = performance.now();
  requestAnimationFrame(frame);

  window.__game = {
    state, player, companion, ZONES, gates, camera,
    start() { beginExperience(); },
    skipIntro() { if (introRefs) introRefs.G.visible = false; world.visible = true; snow.pts.visible = true; intro = null; document.body.classList.remove('cinema'); const ss = document.getElementById('startScreen'); if (ss) ss.classList.add('hidden'); if (fadeEl) fadeEl.style.opacity = '0'; state.started = true; state.introSeen = true; followCamera(0.016, true); save(); },
    intro: () => intro ? { phase: intro.phase, t: intro.t } : null,
    finishIntro() { if (intro) intro.t = 999; },
    introSet(t) { if (intro) { intro.t = t; intro.snapNext = true; } },
    rideInfo: () => ride ? { t: ride.t, arrived: ride.arrived, boarded: ride.boarded } : null,
    rideSet(t) { if (ride) ride.t = t; },
    slideInfo: () => slide ? { t: slide.t } : null,
    slideSet(t) { if (slide) slide.t = t; },
    mgInfo() { return { active: minigame.active, bolt: minigame.bolt }; },
    mgHit() { const c = minigame.zone + minigame.zoneW / 2; const a = Math.asin(2 * c - 1); minigame.t = (a >= 0 ? a : Math.PI - a) / (minigame.speed * Math.PI); mgPress(); },
    hintText() { const b = document.getElementById('hintBar'); return b && !b.classList.contains('hidden') ? document.getElementById('hintText').textContent : ''; },
    questScreen() { const q = clickableQuest(); if (!q) return null; _proj.set(q.x, q.y, q.z).project(camera); return { x: (_proj.x * 0.5 + 0.5) * window.innerWidth, y: (-_proj.y * 0.5 + 0.5) * window.innerHeight, z: _proj.z }; },
    restartIntro() { intro = null; state.started = false; state.progress = 0; state.introSeen = false; const ss = document.getElementById('startScreen'); if (ss) ss.classList.add('hidden'); startIntro(); },
    teleport(x, z) { player.x = x; player.z = z; player.y = groundY(x, z); player.target = null; followCamera(0.016, true); },
    trigger() { if (!seq && state.progress < ZONES.length) triggerSeq(state.progress); },
    seq: () => seq ? { idx: seq.idx, t: seq.t } : null,
    seqJump(t) { if (seq) seq.t = Math.min(seq.t + t, SEQ[seq.idx].dur - 0.01); },
    isAllowed, OBSTACLES, camBlockers, camFrac: () => camFrac, routeZ, terrainHeight,
    renderer,
    renderOnce() { window.__renderNow = true; },
  };
}
boot();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then((reg) => reg.update().catch(() => {})).catch(() => {});
  });
  // Když nový service worker převezme kontrolu, stránku hned načteme znovu,
  // aby se nikdy nehrála stará cachovaná verze.
  if (navigator.serviceWorker.addEventListener) {
    let _swReloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (_swReloaded) return;
      _swReloaded = true;
      location.reload();
    });
  }
}
