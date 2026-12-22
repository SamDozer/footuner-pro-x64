#!/usr/bin/env node
'use strict';

// FooTuner Pro x64 — Station Catalog & M3U8 Synchronizer
// Scans user-data/mtags/*/*.tags, generates native x64 .m3u8 per station,
// deduplicates by station name (preferring live audio streams when --check is passed,
// plus HTTPS, logo, and highest bitrate), and refreshes stations_catalog.json & Internet Radio.m3u8.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const CHECK_LIVE = args.includes('--check');
const ROOT = args.find((a) => !a.startsWith('--')) || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mtagsDir = path.join(ROOT, 'user-data', 'mtags');
const stationsDir = path.join(ROOT, 'user-data', 'stations');

fs.mkdirSync(stationsDir, { recursive: true });

function findLogo(dir) {
    try {
        for (const f of fs.readdirSync(dir)) {
            if (/\.(jpg|jpeg|png|webp|bmp)$/i.test(f) && !f.startsWith('temp')) {
                return path.join(dir, f);
            }
        }
    } catch {}
    return '';
}

async function probeStream(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4500);
    try {
        const res = await fetch(url, {
            method: 'GET',
            redirect: 'follow',
            signal: ctrl.signal,
            headers: { 'User-Agent': 'foobar2000/2.26.3', 'Icy-MetaData': '1' },
        });
        const ct = String(res.headers.get('content-type') || '');
        try { await res.body?.cancel(); } catch {}
        const isAudio = res.ok && /audio|mpeg|aac|ogg|opus|octet-stream|flac/i.test(ct);
        return { online: isAudio, status: res.status, contentType: ct };
    } catch {
        return { online: false, status: 0, contentType: '' };
    } finally {
        clearTimeout(timer);
    }
}

function stationScore(s) {
    let sc = 0;
    if (s.online === true) sc += 100;
    if (/^https:/i.test(s.url)) sc += 20;
    if (s.logo) sc += 15;
    if (s.bitrate) sc += Math.min(10, Number(s.bitrate) / 32);
    if (s.tuneinId) sc += 5;
    return sc;
}

const rawList = [];
if (fs.existsSync(mtagsDir)) {
    for (const entry of fs.readdirSync(mtagsDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const sub = path.join(mtagsDir, entry.name);
        const tagFile = fs.readdirSync(sub).find((f) => f.toLowerCase().endsWith('.tags'));
        if (!tagFile) continue;
        try {
            const raw = fs.readFileSync(path.join(sub, tagFile), 'utf8').replace(/^\uFEFF/, '');
            const parsed = JSON.parse(raw);
            const rec = Array.isArray(parsed) ? parsed[0] : parsed;
            if (!rec || !rec['@']) continue;
            const url = String(rec['@']).trim();
            const folderName = entry.name.replace(/\s*-\s*\d+$/, '').trim();
            const name = String(rec.STREAM_TUNEIN_NAME || rec.STREAM_CRB_NAME || folderName || rec.STREAM_FFPROBE_NAME).trim();
            const genre = String(rec.STREAM_FFPROBE_GENRE || rec.STREAM_CRB_GENRE || rec.GENRE || 'Internet Radio').trim();
            const format = String(rec.STREAM_FFPROBE_FORMAT || '').trim();
            const bitrate = String(rec.STREAM_FFPROBE_BITRATE || rec.STREAM_CRB_BITRATE || '').trim();
            const crc32 = String(rec.STREAM_ID_CRC32 || '').trim();
            const tuneinId = String(rec.STREAM_TUNEIN_ID || '').trim();
            const reverse = String(rec.STREAM_REVERSE || '0') === '1' ? 1 : 0;
            const logo = findLogo(sub);
            const stem = path.basename(tagFile, '.tags');
            const m3uPath = path.join(sub, stem + '.m3u8');

            fs.writeFileSync(m3uPath, `#EXTM3U\r\n#EXTINF:-1,${name}\r\n${url}\r\n`, 'utf8');
            rawList.push({
                id: crc32 || stem,
                name,
                url,
                genre,
                format,
                bitrate,
                tuneinId,
                reverse,
                online: true,
                folder: sub.replace(/\//g, '\\'),
                m3u8: m3uPath.replace(/\//g, '\\'),
                logo: logo ? logo.replace(/\//g, '\\') : '',
            });
        } catch {}
    }
}

if (CHECK_LIVE && rawList.length) {
    const probes = await Promise.all(rawList.map((s) => probeStream(s.url)));
    for (let i = 0; i < rawList.length; i++) {
        rawList[i].online = probes[i].online;
    }
}

const byName = new Map();
for (const s of rawList) {
    const key = s.name.toLowerCase();
    if (!key) continue;
    if (!byName.has(key) || stationScore(s) > stationScore(byName.get(key))) {
        byName.set(key, s);
    }
}

const clean = [...byName.values()].sort((a, b) => {
    if (a.online !== b.online) return a.online ? -1 : 1;
    return a.name.localeCompare(b.name);
});

const catalogPath = path.join(stationsDir, 'stations_catalog.json');
if (fs.existsSync(catalogPath)) fs.copyFileSync(catalogPath, catalogPath + '.bak');
fs.writeFileSync(
    catalogPath,
    JSON.stringify({ version: 2, updatedAt: new Date().toISOString(), count: clean.length, stations: clean }, null, 2),
    'utf8'
);

const m3uLines = ['#EXTM3U'];
for (const s of clean) {
    if (CHECK_LIVE && s.online === false) continue;
    m3uLines.push(`#EXTINF:-1,${s.name}`);
    m3uLines.push(s.url);
}
fs.writeFileSync(path.join(stationsDir, 'Internet Radio.m3u8'), m3uLines.join('\r\n') + '\r\n', 'utf8');

const liveCount = clean.filter((s) => s.online !== false).length;
console.log(`Synced ${rawList.length} .tags -> ${clean.length} unique x64 stations (${liveCount} online${CHECK_LIVE ? ', verified' : ''}).`);
