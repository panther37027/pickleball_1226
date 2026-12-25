#!/usr/bin/env node
/**
 * Turns the raw downloads into the small files the game loads (npm run assets).
 *
 *   Sources (git-ignored, see .gitignore):   quaternius/   downloads/
 *   Output (committed, listed in ASSETS.md):  public/assets/
 *
 * The raw packs are ~150 MB; the output is a couple of MB. Run this again after adding or
 * changing a download. ASSET_SRC=<folder> points it at another folder holding quaternius/
 * and downloads/ (used in cloud sessions). `npm run assets -- bodies` rebuilds only the bodies.
 *
 * Needs: the Quaternius "Universal Base Characters" and "Universal Animation Library"
 * (Standard, glTF), the "Ultimate Nature Pack" unzipped (OBJ folder), and the two Freesound
 * files named in SOUNDS below. Anything missing is skipped with a warning, and the game falls
 * back to its built-in shapes and generated sounds for that part.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  dedup,
  meshopt,
  prune,
  resample,
  simplify,
  textureCompress,
  weld,
} from '@gltf-transform/functions';
import ffmpegPath from 'ffmpeg-static';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.resolve(process.env.ASSET_SRC ?? ROOT);
const OUT = path.join(ROOT, 'public', 'assets');

await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

// ------------------------------------------------------------------ helpers

const warnings = [];
const warn = (msg) => {
  warnings.push(msg);
  console.warn(`  ! ${msg}`);
};
const kb = (file) => `${Math.round(fs.statSync(file).size / 1024)} KB`;

/** Every file under the source folders, found once. */
const allFiles = [];
for (const dir of ['quaternius', 'downloads']) {
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else allFiles.push(p);
    }
  };
  walk(path.join(SRC, dir));
}
/** The first source file with this name whose path contains every hint. */
function find(name, ...hints) {
  return allFiles.find(
    (f) => path.basename(f) === name && hints.every((h) => f.replaceAll('\\', '/').includes(h)),
  );
}

async function write(doc, rel, { textureSize = 1024 } = {}) {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await doc.transform(
    dedup(),
    // Keep texture coordinates: the bodies' skins are loaded separately, so here they look unused.
    prune({ keepAttributes: true }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [textureSize, textureSize] }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  await io.write(file, doc);
  console.log(`  ${rel}  ${kb(file)}`);
}

/** Keep only what the game uses from a mesh: positions, normals, one UV set, skinning. */
function trimAttributes(doc) {
  const keep = new Set(['POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0']);
  for (const mesh of doc.getRoot().listMeshes())
    for (const prim of mesh.listPrimitives())
      for (const sem of prim.listSemantics()) if (!keep.has(sem)) prim.setAttribute(sem, null);
}

/** Drop normal and roughness maps: the low-poly look doesn't need them and they're most of the size. */
function baseColorOnly(doc) {
  for (const m of doc.getRoot().listMaterials()) {
    m.setNormalTexture(null);
    m.setMetallicRoughnessTexture(null);
    m.setOcclusionTexture(null);
    m.setMetallicFactor(0);
    m.setRoughnessFactor(0.75);
  }
}

/**
 * Read a .gltf keeping only base-colour images that exist. The packs reference normal and
 * roughness maps we don't use (and one file that isn't in the download at all).
 */
async function readLite(file) {
  const dir = path.dirname(file);
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  const keepTex = new Set();
  for (const m of json.materials ?? []) {
    for (const k of ['normalTexture', 'occlusionTexture', 'emissiveTexture']) delete m[k];
    const pbr = m.pbrMetallicRoughness ?? {};
    delete pbr.metallicRoughnessTexture;
    const t = pbr.baseColorTexture?.index;
    const uri = t !== undefined ? json.images?.[json.textures[t].source]?.uri : undefined;
    if (t !== undefined && uri && fs.existsSync(path.join(dir, decodeURIComponent(uri))))
      keepTex.add(t);
    else delete pbr.baseColorTexture;
  }
  const texMap = new Map();
  const imgMap = new Map();
  const textures = [];
  const images = [];
  for (const t of [...keepTex].sort((a, b) => a - b)) {
    const src = json.textures[t].source;
    if (!imgMap.has(src)) {
      imgMap.set(src, images.length);
      images.push(json.images[src]);
    }
    texMap.set(t, textures.length);
    textures.push({ ...json.textures[t], source: imgMap.get(src) });
  }
  for (const m of json.materials ?? []) {
    const ref = m.pbrMetallicRoughness?.baseColorTexture;
    if (ref) ref.index = texMap.get(ref.index);
  }
  json.textures = textures;
  json.images = images;
  if (!textures.length) {
    delete json.textures;
    delete json.images;
    delete json.samplers;
  }
  const resources = {};
  for (const b of json.buffers ?? [])
    resources[b.uri] = fs.readFileSync(path.join(dir, decodeURIComponent(b.uri)));
  for (const im of json.images ?? [])
    resources[im.uri] = fs.readFileSync(path.join(dir, decodeURIComponent(im.uri)));
  return io.readJSON({ json, resources });
}

// ------------------------------------------------------------------ players

const BASE = 'Universal Base Characters';
const BODIES = {
  male: {
    gltf: 'Superhero_Male_FullBody.gltf',
    // The pack's "Dark" files have the same skin (only the underwear differs): see src/render/skin.ts.
    skins: { light: 'T_Superhero_Male_Ligh.png' },
  },
  female: {
    gltf: 'Superhero_Female_FullBody.gltf',
    skins: { light: 'T_Superhero_Female_Light_BaseColor.png' },
  },
};
const HAIR = [
  'Hair_SimpleParted',
  'Hair_Buzzed',
  'Hair_Long',
  'Hair_Buns',
  'Hair_Beard',
  'Eyebrows_Regular',
  'Eyebrows_Female',
];
const CLIPS = [
  'Idle_Loop',
  'Crouch_Idle_Loop',
  'Walk_Loop',
  'Jog_Fwd_Loop',
  'Sprint_Loop',
  'Dance_Loop',
  'Jump_Start',
  'Jump_Loop',
  'Jump_Land',
  'Hit_Chest',
  'Sitting_Idle_Loop',
  'Sitting_Talking_Loop',
];

async function buildBodies() {
  console.log('Players');
  let built = 0;
  for (const [name, def] of Object.entries(BODIES)) {
    const src = find(def.gltf, BASE, 'Godot - UE');
    if (!src) {
      warn(`${def.gltf} not found: the ${name} player keeps the built-in shape`);
      continue;
    }
    for (const lod of [false, true]) {
      const doc = await readLite(src);
      trimAttributes(doc);
      baseColorOnly(doc);
      // The body's skin texture is loaded separately (one per skin tone), so drop it here.
      for (const m of doc.getRoot().listMaterials())
        if (/Superhero/.test(m.getName())) m.setBaseColorTexture(null);
      if (lod) {
        // A lighter body for the crowd, seen from 15 m and more.
        await doc.transform(
          weld(),
          simplify({ simplifier: MeshoptSimplifier, ratio: 0.22, error: 0.01 }),
        );
      }
      await write(doc, `players/${name}${lod ? '_lod' : ''}.glb`, { textureSize: 256 });
    }
    for (const [tone, file] of Object.entries(def.skins)) {
      const tex = find(file, BASE, 'Base Characters/Textures');
      if (!tex) {
        warn(`${file} not found`);
        continue;
      }
      const out = path.join(OUT, 'players', `${name}_${tone}.webp`);
      await sharp(tex).resize(1024, 1024).webp({ quality: 82 }).toFile(out);
      console.log(`  players/${name}_${tone}.webp  ${kb(out)}`);
    }
    built++;
  }
  return built;
}

async function buildPlayers() {
  const built = await buildBodies();

  // Hairstyles, all in one file: each is its own scene, skinned to the head bone.
  const hairDoc = new Document();
  hairDoc.createBuffer();
  let hairCount = 0;
  for (const h of HAIR) {
    const src = find(`${h}.gltf`, 'Rigged to Head Bone');
    if (!src) {
      warn(`${h}.gltf not found`);
      continue;
    }
    const doc = await readLite(src);
    trimAttributes(doc);
    baseColorOnly(doc);
    for (const s of doc.getRoot().listScenes()) s.setName(h);
    const { mergeDocuments, unpartition } = await import('@gltf-transform/functions');
    mergeDocuments(hairDoc, doc);
    await hairDoc.transform(unpartition());
    hairCount++;
  }
  if (hairCount) await write(hairDoc, 'players/hair.glb', { textureSize: 512 });

  // Animations: the skeleton and the clips we use, nothing else.
  const animSrc = find('UAL1_Standard.glb', 'Universal Animation Library');
  if (!animSrc) warn('UAL1_Standard.glb not found: players move with the built-in animation');
  else {
    const doc = await io.read(animSrc);
    const root = doc.getRoot();
    for (const m of root.listMeshes()) m.dispose();
    for (const s of root.listSkins()) s.dispose();
    const missing = new Set(CLIPS);
    for (const a of root.listAnimations()) {
      if (!CLIPS.includes(a.getName())) {
        for (const ch of a.listChannels()) ch.dispose();
        for (const sm of a.listSamplers()) sm.dispose();
        a.dispose();
        continue;
      }
      missing.delete(a.getName());
      for (const ch of a.listChannels()) {
        const target = ch.getTargetNode()?.getName() ?? '';
        const p = ch.getTargetPath();
        // Bones only rotate; the pelvis also moves up and down (crouch, bob, sit).
        if (p === 'scale' || (p === 'translation' && target !== 'pelvis')) {
          ch.getSampler().dispose();
          ch.dispose();
        }
      }
    }
    for (const c of missing) warn(`animation ${c} not in the pack`);
    await doc.transform(resample({ tolerance: 1e-4 }));
    await write(doc, 'players/anims.glb');
  }
  return built;
}

// ------------------------------------------------------------------ nature (beach props)

const NATURE = [
  'PalmTree_1',
  'PalmTree_2',
  'PalmTree_3',
  'PalmTree_4',
  'Bush_1',
  'Bush_2',
  'Plant_1',
  'Plant_2',
  'Plant_3',
  'Flowers',
  'Grass',
  'Rock_1',
  'Rock_2',
  'Rock_3',
  'Rock_4',
];

/** A minimal OBJ + MTL reader: Quaternius props are flat-coloured triangles and quads. */
function readObj(objFile) {
  const dir = path.dirname(objFile);
  const mats = new Map();
  const pos = [];
  const groups = new Map(); // material -> flat positions
  let current = 'default';
  for (const line of fs.readFileSync(objFile, 'utf8').split(/\r?\n/)) {
    const a = line.trim().split(/\s+/);
    if (a[0] === 'mtllib') {
      let name = null;
      const mtl = path.join(dir, a.slice(1).join(' '));
      if (!fs.existsSync(mtl)) continue;
      for (const l of fs.readFileSync(mtl, 'utf8').split(/\r?\n/)) {
        const b = l.trim().split(/\s+/);
        if (b[0] === 'newmtl') name = b[1];
        else if (b[0] === 'Kd' && name) mats.set(name, b.slice(1, 4).map(Number));
      }
    } else if (a[0] === 'v') pos.push(a.slice(1, 4).map(Number));
    else if (a[0] === 'usemtl') current = a[1];
    else if (a[0] === 'f') {
      const idx = a.slice(1).map((t) => {
        const i = parseInt(t.split('/')[0], 10);
        return i < 0 ? pos.length + i : i - 1;
      });
      const list = groups.get(current) ?? [];
      for (let i = 1; i + 1 < idx.length; i++)
        for (const k of [idx[0], idx[i], idx[i + 1]]) list.push(...pos[k]);
      groups.set(current, list);
    }
  }
  return { mats, groups };
}

function flatNormals(p) {
  const n = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 9) {
    const ux = p[i + 3] - p[i];
    const uy = p[i + 4] - p[i + 1];
    const uz = p[i + 5] - p[i + 2];
    const vx = p[i + 6] - p[i];
    const vy = p[i + 7] - p[i + 1];
    const vz = p[i + 8] - p[i + 2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    for (let k = 0; k < 3; k++) n.set([nx, ny, nz], i + k * 3);
  }
  return n;
}

async function buildNature() {
  console.log('Beach props');
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene('nature');
  const materials = new Map();
  let count = 0;
  for (const name of NATURE) {
    const src = find(`${name}.obj`, 'OBJ');
    if (!src) {
      warn(`${name}.obj not found (unzip the Ultimate Nature Pack into quaternius/ or downloads/)`);
      continue;
    }
    const { mats, groups } = readObj(src);
    const mesh = doc.createMesh(name);
    for (const [matName, list] of groups) {
      const kd = mats.get(matName) ?? [0.5, 0.5, 0.5];
      const key = kd.map((v) => v.toFixed(3)).join(',');
      let mat = materials.get(key);
      if (!mat) {
        mat = doc
          .createMaterial(matName)
          .setBaseColorFactor([...kd, 1])
          .setRoughnessFactor(0.85)
          .setMetallicFactor(0);
        materials.set(key, mat);
      }
      const p = new Float32Array(list);
      const prim = doc
        .createPrimitive()
        .setAttribute(
          'POSITION',
          doc.createAccessor().setType('VEC3').setArray(p).setBuffer(buffer),
        )
        .setAttribute(
          'NORMAL',
          doc.createAccessor().setType('VEC3').setArray(flatNormals(p)).setBuffer(buffer),
        )
        .setMaterial(mat);
      mesh.addPrimitive(prim);
    }
    scene.addChild(doc.createNode(name).setMesh(mesh));
    count++;
  }
  if (count) await write(doc, 'nature/beach.glb');
  return count;
}

// ------------------------------------------------------------------ sounds

const SOUNDS = {
  rally: '477653__bmccoy2__pickleball-lincoln-nebraska.mp3', // CC BY 4.0, credit required
  pingpong: '269718__michorvath__ping-pong-ball-hit.wav', // CC0
};

const RATE = 44100;
function decode(file) {
  const raw = execFileSync(
    ffmpegPath,
    ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'],
    { maxBuffer: 1 << 28 },
  );
  return new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
}
function encodeMp3(samples, out) {
  execFileSync(
    ffmpegPath,
    ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-'].concat([
      '-codec:a',
      'libmp3lame',
      '-b:a',
      '96k',
      out,
    ]),
    { input: Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength) },
  );
}

/** One-pole high-pass: strips rumble and wind from the outdoor recording. */
function highpass(x, hz) {
  const a = 1 / (1 + (2 * Math.PI * hz) / RATE);
  const y = new Float32Array(x.length);
  let px = 0;
  let py = 0;
  for (let i = 0; i < x.length; i++) {
    py = a * (py + x[i] - px);
    px = x[i];
    y[i] = py;
  }
  return y;
}

/** Cut, fade and normalise one hit. */
function shape(x, start, length, peak = 0.89) {
  const out = x.slice(Math.max(0, start), Math.max(0, start) + length);
  const fadeIn = Math.round(0.002 * RATE);
  const fadeOut = Math.round(length * 0.6);
  for (let i = 0; i < out.length; i++) {
    let g = 1;
    if (i < fadeIn) g = i / fadeIn;
    const tail = i - (out.length - fadeOut);
    if (tail > 0) g *= Math.pow(1 - tail / fadeOut, 2);
    out[i] *= g;
  }
  let m = 0;
  for (const v of out) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < out.length; i++) out[i] *= peak / m;
  return out;
}

/**
 * Find paddle hits in a recording of a game: sharp, loud, bright transients with quiet on both
 * sides (so a bounce or a second paddle isn't caught in the cut). Returns the best few.
 */
function findHits(x, want) {
  const hop = Math.round(0.005 * RATE);
  const frames = Math.floor(x.length / hop);
  const env = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let s = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) s += x[i] * x[i];
    env[f] = Math.sqrt(s / hop);
  }
  const sorted = Float32Array.from(env).sort();
  const floor = sorted[Math.floor(sorted.length * 0.5)] + 1e-6;
  const cands = [];
  for (let f = 4; f < frames - 60; f++) {
    // A peak: louder than its neighbours and a sharp rise over 20 ms.
    if (env[f] < env[f - 1] || env[f] < env[f + 1]) continue;
    const before = Math.max(env[f - 4], 1e-6);
    const rise = env[f] / before;
    const snr = env[f] / floor;
    if (rise < 3 || snr < 8) continue;
    // Quiet from 30 ms to 300 ms after the hit, and for 150 ms before it.
    let after = 0;
    for (let k = 6; k < 60; k++) after = Math.max(after, env[f + k]);
    let pre = 0;
    for (let k = 5; k < 30 && f - k >= 0; k++) pre = Math.max(pre, env[f - k]);
    if (after > env[f] * 0.2 || pre > env[f] * 0.3) continue;
    // Brightness: share of energy above ~1.5 kHz (paddle pops are bright, bounces are dull).
    const start = f * hop;
    const seg = x.subarray(start, start + Math.round(0.03 * RATE));
    let all = 0;
    let hi = 0;
    let prev = 0;
    for (const v of seg) {
      all += v * v;
      const d = v - prev; // first difference ≈ high-pass
      hi += d * d;
      prev = v;
    }
    const bright = hi / (all + 1e-9);
    cands.push({ f, start, score: snr * Math.min(rise, 20) * Math.min(1, bright * 4), bright });
  }
  cands.sort((a, b) => b.score - a.score);
  const picked = [];
  for (const c of cands) {
    if (picked.some((p) => Math.abs(p.f - c.f) < 100)) continue;
    picked.push(c);
    if (picked.length === want) break;
  }
  return picked;
}

async function buildSounds() {
  console.log('Sounds');
  const dir = path.join(OUT, 'sfx');
  fs.mkdirSync(dir, { recursive: true });
  const made = [];
  const rally = find(SOUNDS.rally);
  if (!rally) warn(`${SOUNDS.rally} not found: paddle hits stay generated`);
  else {
    const x = highpass(decode(rally), 300);
    const hits = findHits(x, 4);
    if (hits.length < 2) warn('found fewer than 2 clean hits in the rally recording');
    hits.forEach((h, i) => {
      const out = path.join(dir, `paddle_${i + 1}.mp3`);
      encodeMp3(shape(x, h.start - Math.round(0.004 * RATE), Math.round(0.15 * RATE)), out);
      made.push(path.basename(out));
      console.log(
        `  sfx/paddle_${i + 1}.mp3  ${kb(out)}  (at ${(h.start / RATE).toFixed(2)} s, score ${h.score.toFixed(0)})`,
      );
    });
  }
  const pp = find(SOUNDS.pingpong);
  if (!pp) warn(`${SOUNDS.pingpong} not found`);
  else {
    const x = highpass(decode(pp), 250);
    let peak = 0;
    let at = 0;
    for (let i = 0; i < x.length; i++)
      if (Math.abs(x[i]) > peak) {
        peak = Math.abs(x[i]);
        at = i;
      }
    // A ping-pong hit is a lighter version of the pickleball pop: used for soft shots (dinks).
    const out = path.join(dir, 'paddle_soft.mp3');
    encodeMp3(shape(x, at - Math.round(0.004 * RATE), Math.round(0.18 * RATE)), out);
    made.push(path.basename(out));
    console.log(`  sfx/paddle_soft.mp3  ${kb(out)}`);
  }
  return made;
}

// ------------------------------------------------------------------ run

// `npm run assets -- bodies`: only the character bodies, leaving every other file as it is.
if (process.argv[2] === 'bodies') {
  const built = await buildBodies();
  console.log(`\nRebuilt ${built} of ${Object.keys(BODIES).length} bodies.`);
  process.exit(built === Object.keys(BODIES).length ? 0 : 1);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
console.log(`Reading downloads from ${SRC}`);
const bodies = await buildPlayers();
const nature = await buildNature();
const sounds = await buildSounds();

// The game reads this to know what's there; anything absent falls back to the built-in version.
const manifest = {
  players: bodies === 2 && fs.existsSync(path.join(OUT, 'players', 'anims.glb')),
  hair: fs.existsSync(path.join(OUT, 'players', 'hair.glb')) ? HAIR : [],
  nature: nature > 0,
  paddle: sounds.filter((s) => /^paddle_\d/.test(s)),
  paddleSoft: sounds.includes('paddle_soft.mp3') ? 'paddle_soft.mp3' : null,
};
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

let total = 0;
const sum = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) sum(p);
    else total += fs.statSync(p).size;
  }
};
sum(OUT);
console.log(`\nDone: public/assets is ${(total / 1024 / 1024).toFixed(2)} MB.`);
if (warnings.length) console.log(`${warnings.length} warning(s) above.`);
