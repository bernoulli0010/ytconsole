'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const ejs = require('ejs');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const { STAGES } = require('../kanal');

const folders = new Map();
function normalize(value) {
  return String(value || '').toLowerCase().replace(/^@|[\s_-]/g, '');
}
for (const name of ['Couch to Strong', 'Desk Body Reset', 'Her Strong Years', 'PrimeYearsHealth', 'Strong After Forty']) {
  folders.set(normalize(name), ['videoHatti', 'kanallar', name]);
}
folders.set('wildblind', ['Depth Theory']);
folders.set('canopyfiles', ['Depth Theory Claude']);
folders.set('officialquietclues', ['Quiet Clues']);
folders.set('quietclues', ['Quiet Clues']);
const aliases = new Map([
  ['quietclues', 'officialquietclues'], ['wildblindd', 'wildblind'],
  ['couchtostrongofficial', 'couchtostrong'], ['primeyearshealth60', 'primeyearshealth'],
  ['strongafterfortyofficial', 'strongafterforty'],
]);

function mapping(info) {
  for (const value of [info.title, info.handle, info.key]) {
    const key = normalize(value);
    if (aliases.has(key)) return aliases.get(key);
    if (folders.has(key)) return key;
  }
  return 'yt-' + info.id;
}

async function workspace(info, desktop = path.join(os.homedir(), 'Desktop')) {
  if (!Number.isSafeInteger(info.id) || info.id < 1) throw Error('Geçersiz kanal');
  const key = info.binding || mapping(info);
  const known = folders.get(key);
  const base = path.join(desktop, ...(known || ['videoHatti', 'kanallar', 'YT-' + info.id]));
  if (!known) {
    for (const name of ['videolar', 'marka', 'tema']) await fs.mkdir(path.join(base, name), { recursive: true });
  }
  const flat = key === 'wildblind' || key === 'officialquietclues';
  const root = flat ? base : path.join(base, 'videolar');
  const entries = await fs.readdir(root, { withFileTypes: true });
  const projects = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    if (key === 'wildblind' && ['calisma', 'Wildblind Kanal', 'WildblindStudio'].includes(entry.name)) continue;
    if (key === 'officialquietclues') continue;
    projects.push(entry.name);
  }
  if (key === 'officialquietclues') projects.push('Quiet Clues');
  return { root, projects, key };
}

// Every videoHatti channel runs its own copy of the production studio on its own loopback port.
const studioPorts = new Map([
  ['herstrongyears', 49318], ['couchtostrong', 49341], ['deskbodyreset', 49342],
  ['primeyearshealth', 49343], ['strongafterforty', 49344],
  ['wildblind', 49345], ['canopyfiles', 49346], ['officialquietclues', 49347],
]);
function studio(info, desktop = path.join(os.homedir(), 'Desktop')) {
  if (!Number.isSafeInteger(info.id) || info.id < 1) return null;
  const key = info.binding || mapping(info);
  const pipeline = path.join(desktop, 'videoHatti');
  const code = path.join(pipeline, 'kanallar', 'Her Strong Years', '.hsy-editor', 'studio.py');
  if (studioPorts.has(key)) return { dir: path.join(desktop, ...folders.get(key)), port: studioPorts.get(key), code };
  if (key === 'yt-' + info.id && info.id < 100) {
    return { dir: path.join(pipeline, 'kanallar', 'YT-' + info.id), port: 49400 + info.id, code };
  }
  return null;
}

const media = /\.(mp4|webm|mov|mp3|m4a|wav|png|jpe?g|webp|srt|vtt|txt|md)$/i;
function allowed(part) {
  return part && !part.startsWith('.') && !part.includes(':') && !['work', 'node_modules', 'engine'].includes(part.toLowerCase());
}
async function files(folder, relative = '') {
  const result = [];
  const entries = await fs.readdir(path.join(folder, relative), { withFileTypes: true }).catch(error => {
    if (relative && ['EPERM', 'EACCES', 'ENOENT'].includes(error.code)) return [];
    throw error;
  });
  for (const entry of entries) {
    if (!allowed(entry.name)) continue;
    const name = path.join(relative, entry.name);
    if (entry.isDirectory()) result.push(...await files(folder, name));
    else if (entry.isFile() && media.test(entry.name)) result.push(name);
  }
  return result;
}

const stages = STAGES.filter(stage => stage.id !== 'published');
const writes = new Set();
const slug = text => crypto.createHash('sha256').update(text).digest('hex').slice(0, 24);

function classify(name) {
  if (/thumbnail|kapak|branding/i.test(name)) return 'thumbnail';
  if (/youtube|seo|etiket/i.test(name)) return 'seo';
  if (/başlık|baslik|brief|title/i.test(name)) return 'ideas';
  if (/seslendirme|voiceover|\.(mp3|wav|m4a)$/i.test(name)) return 'voice';
  if (/senaryo|script|narrative|metin|anlatim|\.txt$/i.test(name)) return 'script';
  return 'editing';
}

async function readState(folder) {
  try {
    return JSON.parse(await fs.readFile(path.join(folder, 'state.json'), 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
}

async function storeFile(req, folder, name) {
  if (!media.test(name) || !/^[^<>:"/\\|?*\x00-\x1f]{1,150}$/.test(name) || !allowed(name)) return 400;
  const temporary = path.join(folder, '.' + crypto.randomUUID());
  const dest = path.join(folder, crypto.randomUUID() + '-' + name);
  let bytes = 0;
  const limit = new Transform({
    transform(chunk, encoding, next) {
      bytes += chunk.length;
      if (bytes > 512 * 1024 * 1024) return next(Object.assign(Error(), { status: 413 }));
      next(null, chunk);
    },
  });
  try {
    const out = require('node:fs').createWriteStream(temporary, { flags: 'wx' });
    await pipeline(req, limit, out);
    if (!bytes) return 400;
    await fs.rename(temporary, dest);
    return 204;
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

async function update(req, res, folder, stage, upload) {
  if (writes.has(folder)) return res.sendStatus(409);
  writes.add(folder);
  try {
    await fs.mkdir(folder, { recursive: true });
    if (await fs.realpath(folder) !== folder) return res.sendStatus(403);
    if (upload) {
      const target = path.join(folder, stage);
      await fs.mkdir(target, { recursive: true });
      if (await fs.realpath(target) !== target) return res.sendStatus(403);
      return res.sendStatus(await storeFile(req, target, decodeURIComponent(upload)));
    }
    let body = '';
    req.setEncoding('utf8');
    for await (const part of req) {
      body += part;
      if (body.length > 150000) return res.sendStatus(413);
    }
    let data;
    try { data = JSON.parse(body); } catch { return res.sendStatus(400); }
    if (typeof data?.note !== 'string' || data.note.length > 60000 || typeof data.done !== 'boolean') return res.sendStatus(400);
    const state = await readState(folder);
    if ((state[stage]?.version || 0) !== data.version) return res.sendStatus(409);
    const version = data.version + 1;
    state[stage] = { note: data.note, done: data.done, version };
    const temporary = path.join(folder, '.' + crypto.randomUUID());
    await fs.writeFile(temporary, JSON.stringify(state), { flag: 'wx' });
    await fs.rename(temporary, path.join(folder, 'state.json'));
    res.json({ version });
  } finally {
    writes.delete(folder);
  }
}

async function describe(video, base, details) {
  const state = await readState(video.storage);
  const source = video.folder ? await files(video.folder) : [];
  const link = base + 'video/' + video.id;
  const assets = source.map(name => ({ name, stage: classify(name), url: link + '/dosya/' + encodeURIComponent(name) }));
  for (const name of await files(video.storage).catch(err => {
    if (err.code === 'ENOENT') return [];
    throw err;
  })) {
    const [stage, file] = name.split(path.sep);
    if (file) assets.push({ name: file.slice(37), stage, url: link + '/ek/' + encodeURIComponent(name) });
  }
  const cover = assets.find(a => /(^|[\\/])thumbnail\.(jpg|png|webp)$/i.test(a.name)) ||
    assets.find(a => a.stage === 'thumbnail' && /\.(png|webp|jpe?g)$/i.test(a.name));
  const final = assets.some(a => /\.(mp4|mov|webm)$/i.test(a.name) && !/taslak|preview|prova/i.test(a.name));
  const done = {};
  for (const { id } of stages) {
    const detected = id === 'ideas' || (id === 'editing' ? final : assets.some(a => a.stage === id));
    done[id] = state[id]?.done ?? detected;
  }
  return { ...video, state, link, cover: cover?.url, final, done, count: Object.values(done).filter(Boolean).length,
    assets: details ? assets : [] };
}

async function serve(req, res, info, route, site, refresh) {
  const { root, projects, key } = await workspace(info);
  const board = site + '/kanallar/' + info.id;
  const base = '/kanal/' + info.id + '/';
  const ordered = [...new Set([...info.order, ...stages.map(s => s.id)])]
    .map(id => stages.find(stage => stage.id === id)).filter(Boolean);
  const storage = path.join(root, '.ytconsole', String(info.id));
  const videos = projects.map(project => ({
    id: slug(project), title: project.replace(/ - \d{4}-\d{2}-\d{2}$/, ''),
    folder: key === 'officialquietclues' ? root : path.join(root, project), project,
  }));
  for (const card of info.cards) {
    const existing = videos.find(v => !v.card && v.title.toLowerCase() === card.title.toLowerCase());
    if (existing) existing.card = card.id;
    else videos.push({ id: 'kart-' + card.id, title: card.title, card: card.id });
  }
  for (const video of videos) video.storage = path.join(storage, video.id);
  const old = /^proje\/([^/]+)(?:\/dosya\/(.+))?$/.exec(route);
  if (old) route = 'video/' + slug(decodeURIComponent(old[1])) + (old[2] ? '/dosya/' + old[2] : '');
  const match = /^video\/([a-z0-9-]+)(?:\/(dosya|ek|kaydet|yukle)\/(.+))?$/.exec(route);
  const video = videos.find(v => v.id === match?.[1]);
  if (route && !video) return res.sendStatus(404);
  const action = match?.[2];
  if (req.method === 'POST') {
    if (!['kaydet', 'yukle'].includes(action)) return res.sendStatus(405);
    const [stage, name, extra] = match[3].split('/');
    if (!stages.some(s => s.id === stage) || extra || (action === 'yukle') !== !!name) return res.sendStatus(400);
    return update(req, res, video.storage, stage, name);
  }
  if (action) {
    if (!['dosya', 'ek'].includes(action)) return res.sendStatus(405);
    const folder = action === 'ek' ? video.storage : video.folder;
    const name = decodeURIComponent(match[3]);
    if (!folder || !media.test(name) || !name.split(/[\\/]/).every(allowed)) return res.sendStatus(404);
    const target = path.join(folder, name);
    if (await fs.realpath(target).catch(() => null) !== target) return res.sendStatus(404);
    return res.sendFile(target, { cacheControl: false, dotfiles: 'allow' });
  }
  const library = [];
  if (!video) {
    for (const entry of videos.reverse()) library.push(await describe(entry, base, false));
  }
  const page = await ejs.renderFile(path.join(__dirname, 'panel-arsiv.ejs'), {
    info, board, stages: ordered, library, video: video && await describe(video, base, true),
    base, refresh, legacy: info.id === 5 && key === 'herstrongyears', studio: !!studio(info),
  });
  res.type('html').send(page);
}

module.exports = { serve, workspace, mapping, studio };
