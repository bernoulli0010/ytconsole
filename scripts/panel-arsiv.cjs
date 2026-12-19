'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const ejs = require('ejs');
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

function mapping(info) {
  for (const value of [info.handle, info.title, info.key]) {
    const key = normalize(value);
    if (folders.has(key)) return key === 'quietclues' ? 'officialquietclues' : key;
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

async function serve(req, res, info, route, site, refresh) {
  const { root, projects, key } = await workspace(info);
  const board = site + '/kanallar/' + info.id;
  const base = '/kanal/' + info.id + '/';
  const stages = [...new Set([...info.order, ...STAGES.map(s => s.id)])]
    .map(id => STAGES.find(s => s.id === id)).filter(Boolean);
  const match = /^proje\/([^/]+)(?:\/dosya\/(.+))?$/.exec(route);
  if (route && !match) return res.sendStatus(404);
  let project = '';
  let assets = [];
  if (match) {
    project = decodeURIComponent(match[1]);
    if (!projects.includes(project)) return res.sendStatus(404);
    const folder = key === 'officialquietclues' ? root : path.join(root, project);
    if (match[2]) {
      const name = decodeURIComponent(match[2]);
      if (!media.test(name) || !name.split(/[\\/]/).every(allowed)) return res.sendStatus(404);
      const target = path.join(folder, name);
      if (await fs.realpath(target).catch(() => null) !== target) return res.sendStatus(404);
      return res.sendFile(target, { cacheControl: false, dotfiles: 'deny' });
    }
    assets = await files(folder);
  }
  const page = await ejs.renderFile(path.join(__dirname, 'panel-arsiv.ejs'),
    { info, board, stages, projects, project, assets, base, refresh, legacy: info.id === 5 && key === 'herstrongyears' });
  res.type('html').send(page);
}

module.exports = { serve, workspace, mapping };
