// Builds profile/themes/footuner/recommended_stations.json from deroverda/recommended-radio-streams (CC0-1.0).
// Each station line in that README looks like:
//   - [Name](homepage): One-line description. [Stream](stream-url)
// under a "### Genre" heading inside "## The Station Directory" (plus the "## Experimental, Nerdy & Scanners" section).
// Usage: node tools/build_recommended_pack.mjs [path/to/README.md]   (no path: downloads the current README)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'deroverda/recommended-radio-streams';
const OUT = path.join(ROOT, 'profile', 'themes', 'footuner', 'recommended_stations.json');

export function parseRecommendedReadme(md) {
  const stations = [];
  const skipped = [];
  let genre = '';
  let inDirectory = false;
  for (const rawLine of md.split(/\r?\n/)) {
    const line = rawLine.trim();
    const h2 = line.match(/^##\s+(.+?)\s*(?:<a [^>]*><\/a>)?$/);
    if (h2 && !line.startsWith('###')) {
      const title = h2[1].trim();
      if (/^The Station Directory$/i.test(title)) { inDirectory = true; genre = ''; continue; }
      if (/^Experimental, Nerdy & Scanners$/i.test(title)) { inDirectory = true; genre = title; continue; }
      inDirectory = false;
      continue;
    }
    if (!inDirectory) continue;
    const h3 = line.match(/^###\s+(.+?)\s*(?:<a [^>]*><\/a>)?$/);
    if (h3) { genre = h3[1].trim(); continue; }
    // "- [Name](home): Bio. [Stream](url)", starred picks start with "⭐", and stations with several
    // channels end with "[Channel 1](url) / [Channel 2](url)"
    const m = line.match(/^- (?:⭐\s*)?\[([^\]]+)\]\(([^)\s]+)\):\s*(.*)$/);
    if (!m) continue;
    // Extra links after the streams ("and [mixtapes](...)", "([More BBC streams](...))") are pages, not streams
    m[3] = m[3].replace(/\s*(?:and\s+)?\(?\[(?:more\b[^\]]*|mixtapes?)\]\([^)\s]+\)\)?\.?\s*$/i, '');
    const tail = m[3].match(/\(?((?:\s*[\/,]?\s*\[[^\]]+\]\([^)\s]+\))+)\)?\s*$/);
    if (!tail) { skipped.push(line); continue; }
    const bio = m[3].slice(0, m[3].length - tail[0].length).replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
    const links = [...tail[1].matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)];
    for (const [, label, rawUrl] of links) {
      const url = rawUrl.trim();   // kept as published: Shoutcast links often end in "/," on purpose
      if (!/^https?:\/\//i.test(url)) continue;
      const key = url.toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
      const name = m[1].trim();
      stations.push({
        id: 'rrs_' + crypto.createHash('sha1').update(key).digest('hex').slice(0, 10),
        name: /^stream\b/i.test(label.trim()) ? name : `${name} - ${label.trim()}`,
        url,
        genre: genre || 'Internet Radio',
        homepage: m[2].trim(),
        bio,
        pack: 'rrs',
        starred: line.startsWith('- ⭐') || undefined,
        online: true,
      });
    }
  }
  // One entry per stream: the first genre it appears under wins
  const seen = new Set();
  const unique = stations.filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)));
  return { stations: unique, skipped };
}

async function main() {
  const src = process.argv[2];
  let md;
  let commit = '';
  if (src) {
    md = fs.readFileSync(src, 'utf8');
  } else {
    const api = await (await fetch(`https://api.github.com/repos/${REPO}/commits/main`, { headers: { 'User-Agent': 'footuner-pack-builder' } })).json();
    commit = String(api.sha || '');
    md = await (await fetch(`https://raw.githubusercontent.com/${REPO}/${commit || 'main'}/README.md`)).text();
  }
  const { stations, skipped } = parseRecommendedReadme(md);
  // foobar2000 plays the stream inside a .pls/.m3u link, so FooTuner could not match it back to the station.
  // Store that stream (first http link in the file, as FooTuner's resolvePlaylistUrl does) and keep the link.
  for (const s of stations) {
    if (!/\.(pls|m3u|asx|xspf)$/i.test(s.url.split(/[?#]/)[0])) continue;
    try {
      const body = await (await fetch(s.url, { signal: AbortSignal.timeout(8000) })).text();
      const inner = (body.match(/(?:^|[\s="'>])(https?:\/\/[^\s"'<>]+)/im) || [])[1];
      const hasToken = inner && /[?&](?:rj-tok|rj-ttl|token|access_token|auth|auth_token|sig|signature|expires|exp|hdnts|hdnea|wmsauthsign|session|sessionid|sid|jwt|x-amz-signature)=/i.test(inner);
      if (inner && !hasToken) { s.playlistUrl = s.url; s.url = inner.trim(); }
      else if (hasToken) console.log('keeping playlist URL (rotating auth token):', s.url);
      else console.log('no stream inside', s.url);
    } catch (e) {
      console.log('could not read', s.url, String(e.message || e));
    }
  }
  const pack = {
    version: 1,
    name: 'Recommended Radio Streams',
    source: `https://github.com/${REPO}`,
    sourceCommit: commit,
    license: 'CC0-1.0',
    builtAt: new Date().toISOString().slice(0, 10),
    count: stations.length,
    stations,
  };
  fs.writeFileSync(OUT, JSON.stringify(pack, null, 1) + '\n');
  const genres = {};
  for (const s of stations) genres[s.genre] = (genres[s.genre] || 0) + 1;
  console.log(`${stations.length} stations -> ${path.relative(ROOT, OUT)}`);
  console.log(genres);
  if (skipped.length) console.log(`skipped ${skipped.length}:\n` + skipped.map((l) => '  ' + l.slice(0, 160)).join('\n'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
