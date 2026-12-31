#!/usr/bin/env python3
"""FooTuner Pro x64 — Free Live Radio Song Recognizer (ShazamIO).

Samples a short audio window directly from a live HTTP/HTTPS radio stream
(no microphone required), fingerprints it with the free `shazamio` library
(zero API key required), and atomically writes the matched track metadata
to a JSON file for `footuner_pro_hero.js`.
"""

from __future__ import annotations

import argparse
import asyncio
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import socket
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path


def write_result(out_path: Path, payload: dict) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_suffix(out_path.suffix + ".tmp")
    text = json.dumps(payload, ensure_ascii=False, indent=2)
    tmp_path.write_text(text, encoding="utf-8")
    os.replace(tmp_path, out_path)


def is_safe_http_url(url: str) -> bool:
    low = (url or "").strip().lower()
    if not (low.startswith("http://") or low.startswith("https://")):
        return False
    return not any(ch in url for ch in ('"', "'", "\r", "\n", "\x00"))


def find_ffmpeg() -> str | None:
    if os.environ.get("FOOTUNER_NO_FFMPEG") == "1":  # lets tests exercise the no-ffmpeg path
        return None
    found = shutil.which("ffmpeg")
    if found:
        return found
    here = Path(__file__).resolve().parent
    candidates = [
        here.parent / "bin" / "ffmpeg.exe",
        here.parent / "bin" / "ffmpeg" / "ffmpeg.exe",
    ]
    for c in candidates:
        if c.is_file():
            return str(c)
    local_app = os.environ.get("LOCALAPPDATA", "")
    if local_app:
        winget_hits = glob.glob(
            os.path.join(local_app, "Microsoft", "WinGet", "Packages", "*FFmpeg*", "**", "ffmpeg.exe"),
            recursive=True,
        )
        if winget_hits:
            return winget_hits[0]
    return None


def capture_with_ffmpeg(ffmpeg_exe: str, url: str, duration: int, out_wav: Path) -> bool:
    cmd = [
        ffmpeg_exe,
        "-y",
        "-loglevel",
        "error",
        "-reconnect",
        "1",
        "-reconnect_streamed",
        "1",
        "-t",
        str(max(6, min(14, duration))),
        "-i",
        url,
        "-ar",
        "44100",
        "-ac",
        "2",
        "-f",
        "wav",
        str(out_wav),
    ]
    kwargs: dict = {"stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL, "timeout": duration + 15}
    if os.name == "nt":
        kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
    res = subprocess.run(cmd, **kwargs)
    return res.returncode == 0 and out_wav.is_file() and out_wav.stat().st_size > 16384


def trim_adts_frames(raw: bytes) -> bytes:
    """Trim a raw ADTS AAC byte capture to complete frame boundaries so symphonia decodes cleanly."""
    n = len(raw)
    i = 0
    while i + 7 < n:
        if raw[i] == 0xFF and (raw[i + 1] & 0xF6) == 0xF0:
            break
        i += 1
    out = bytearray()
    while i + 7 <= n:
        if raw[i] != 0xFF or (raw[i + 1] & 0xF6) != 0xF0:
            i += 1
            continue
        frame_len = ((raw[i + 3] & 0x03) << 11) | (raw[i + 4] << 3) | ((raw[i + 5] & 0xE0) >> 5)
        if frame_len < 7 or i + frame_len > n:
            break
        out.extend(raw[i : i + frame_len])
        i += frame_len
    return bytes(out)


def capture_raw_http(url: str, duration: int, tmp_dir: Path) -> Path | None:
    req = urllib.request.Request(url, headers={"User-Agent": "FooTunerPro/2.1", "Icy-MetaData": "0"})
    buf = bytearray()
    ctype = ""
    with urllib.request.urlopen(req, timeout=10) as resp:
        ctype = (resp.headers.get("Content-Type") or "").lower()
        t0 = time.monotonic()
        while time.monotonic() - t0 < duration and len(buf) < 420_000:
            chunk = resp.read(8192)
            if not chunk:
                break
            buf.extend(chunk)
    if len(buf) < 8192:
        return None
    is_aac = ("aac" in ctype) or url.lower().split("?")[0].endswith(".aac")
    ext = ".aac" if is_aac else ".mp3"
    data = trim_adts_frames(bytes(buf)) if is_aac else bytes(buf)
    if len(data) < 4096:
        return None
    dest = tmp_dir / ("sample" + ext)
    dest.write_bytes(data)
    return dest


def is_hls_url(url: str) -> bool:
    return urllib.parse.urlsplit(url).path.lower().endswith((".m3u8", ".m3u"))


def http_get(url: str, timeout: int = 10) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "FooTunerPro/2.5"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read(4_000_000)


def hls_segment_urls(playlist_url: str, duration: int) -> list[str]:
    """Newest media segments covering about `duration` seconds (follows a master playlist once)."""
    url = playlist_url
    for _ in range(2):
        text = http_get(url).decode("utf-8", "ignore")
        lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
        variants = []
        for i, ln in enumerate(lines):
            if ln.startswith("#EXT-X-STREAM-INF") and i + 1 < len(lines) and not lines[i + 1].startswith("#"):
                bw = 0
                for part in ln.split(","):
                    if "BANDWIDTH=" in part:
                        try:
                            bw = int(part.split("=", 1)[1])
                        except ValueError:
                            pass
                variants.append((bw, urllib.parse.urljoin(url, lines[i + 1])))
        if variants:
            url = max(variants)[1]
            continue
        segs: list[tuple[float, str]] = []
        dur = 0.0
        for ln in lines:
            if ln.startswith("#EXTINF:"):
                try:
                    dur = float(ln[8:].split(",")[0])
                except ValueError:
                    dur = 6.0
            elif not ln.startswith("#"):
                segs.append((dur or 6.0, urllib.parse.urljoin(url, ln)))
        picked: list[str] = []
        total = 0.0
        for d, u in reversed(segs):
            picked.insert(0, u)
            total += d
            if total >= duration:
                break
        return picked
    return []


def ts_audio_payload(data: bytes) -> bytes:
    """Pull the audio elementary stream (ADTS AAC or MPEG audio) out of MPEG-TS packets."""
    out = bytearray()
    audio_pid = None
    for off in range(0, len(data) - 187, 188):
        pkt = data[off : off + 188]
        if pkt[0] != 0x47:
            continue
        pusi = bool(pkt[1] & 0x40)
        pid = ((pkt[1] & 0x1F) << 8) | pkt[2]
        afc = (pkt[3] >> 4) & 0x03
        if afc in (0, 2):
            continue
        start = 4
        if afc == 3:
            start = 5 + pkt[4]
        if start >= 188:
            continue
        payload = pkt[start:]
        if pusi and payload[:3] == b"\x00\x00\x01" and len(payload) > 9:
            stream_id = payload[3]
            if 0xC0 <= stream_id <= 0xDF:
                audio_pid = pid if audio_pid is None else audio_pid
                if pid == audio_pid:
                    out.extend(payload[9 + payload[8] :])
            continue
        if pid == audio_pid:
            out.extend(payload)
    return bytes(out)


def capture_hls(url: str, duration: int, tmp_dir: Path) -> Path | None:
    """No-ffmpeg capture for HLS radio (BBC and others): download the newest segments and unwrap their audio."""
    buf = bytearray()
    for seg_url in hls_segment_urls(url, duration):
        buf.extend(http_get(seg_url, timeout=15))
    raw = bytes(buf)
    if raw[:1] == b"\x47":
        raw = ts_audio_payload(raw)
    if len(raw) < 8192:
        return None
    adts = trim_adts_frames(raw)
    if len(adts) >= 4096:
        dest = tmp_dir / "sample.aac"
        dest.write_bytes(adts)
        return dest
    if raw[:3] == b"ID3" or (raw[0] == 0xFF and (raw[1] & 0xE0) == 0xE0):
        dest = tmp_dir / "sample.mp3"
        dest.write_bytes(raw)
        return dest
    return None


def capture_error(exc: BaseException) -> tuple[str, str]:
    """Short code + message for the hero's ID status line."""
    reason = getattr(exc, "reason", exc)
    if isinstance(exc, (socket.timeout, TimeoutError)) or isinstance(reason, (socket.timeout, TimeoutError)) or "timed out" in str(exc):
        return "network_timeout", "Network timeout"
    if isinstance(exc, urllib.error.HTTPError):
        return "stream_http_error", f"Stream refused (HTTP {exc.code})"
    if isinstance(exc, urllib.error.URLError):
        return "network_error", "Stream unreachable"
    return "capture_failed", "Could not read stream audio"


def spotify_track_url(track: dict) -> str:
    """Only accept a track identifier supplied by the provider, never a search URL."""
    def walk(value):
        if isinstance(value, dict):
            for child in value.values():
                yield from walk(child)
        elif isinstance(value, list):
            for child in value:
                yield from walk(child)
        elif isinstance(value, str):
            match = re.fullmatch(r"(?:spotify:track:|https://open\.spotify\.com/track/)([A-Za-z0-9]{22})(?:[?#].*)?", value.strip())
            if match:
                yield "https://open.spotify.com/track/" + match.group(1)

    for key in ("spotifyUrl", "hub", "share"):
        link = next(walk(track.get(key)), "")
        if link:
            return link
    return ""


def extract_album(track: dict) -> str:
    for sec in track.get("sections") or []:
        for meta in sec.get("metadata") or []:
            if str(meta.get("title") or "").strip().lower() == "album":
                return str(meta.get("text") or "").strip()
    return ""


async def recognize_file(audio_path: Path) -> dict:
    from shazamio import Shazam

    shazam = Shazam()
    try:
        return await shazam.recognize(str(audio_path))
    finally:
        # Cleanly close internal aiohttp client if present (prevents unclosed session warnings)
        client = getattr(shazam, "http_client", None)
        if client is not None:
            for meth in ("close", "aclose"):
                fn = getattr(client, meth, None)
                if callable(fn):
                    try:
                        res = fn()
                        if asyncio.iscoroutine(res):
                            await res
                    except Exception:
                        pass
                    break


async def run(args: argparse.Namespace) -> int:
    out_path = Path(args.out)
    base = {
        "token": str(args.token or ""),
        "url": str(args.url or ""),
        "source": "shazam",
        "ts": int(time.time()),
    }

    if not is_safe_http_url(args.url):
        write_result(out_path, {**base, "status": "error", "code": "invalid_url", "message": "Only HTTP(S) stream URLs are supported"})
        return 2

    try:
        import shazamio  # noqa: F401
    except Exception:
        write_result(out_path, {**base, "status": "error", "code": "missing_shazamio", "message": "Install: pip install shazamio"})
        return 3

    tmp_dir = Path(tempfile.mkdtemp(prefix="footuner_shazam_"))
    try:
        sample_path: Path | None = None
        ffmpeg_exe = find_ffmpeg()
        if ffmpeg_exe:
            wav_path = tmp_dir / "sample.wav"
            try:
                if capture_with_ffmpeg(ffmpeg_exe, args.url, args.duration, wav_path):
                    sample_path = wav_path
            except Exception:
                sample_path = None

        if sample_path is None:
            try:
                if is_hls_url(args.url):
                    sample_path = capture_hls(args.url, args.duration, tmp_dir)
                else:
                    sample_path = capture_raw_http(args.url, args.duration, tmp_dir)
            except Exception as exc:
                code, message = capture_error(exc)
                write_result(out_path, {**base, "status": "error", "code": code, "message": message})
                return 4

        if sample_path is None:
            write_result(out_path, {**base, "status": "error", "code": "capture_failed", "message": "Could not capture stream audio"})
            return 4

        result = await recognize_file(sample_path)
        track = result.get("track") or {}
        title = str(track.get("title") or "").strip()
        artist = str(track.get("subtitle") or "").strip()
        if not title and not artist:
            write_result(out_path, {**base, "status": "nomatch", "message": "No Shazam match right now"})
            return 0

        images = track.get("images") or {}
        cover_url = str(images.get("coverarthq") or images.get("coverart") or "").strip()
        write_result(
            out_path,
            {
                **base,
                "status": "ok",
                "artist": artist,
                "title": title,
                "album": extract_album(track),
                "coverUrl": cover_url,
                "spotifyUrl": spotify_track_url(track),
                "shazamUrl": str(track.get("url") or "").strip(),
            },
        )
        return 0
    except Exception as exc:
        write_result(out_path, {**base, "status": "error", "code": "shazam_error", "message": str(exc)})
        return 5
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="Identify a live radio stream track via ShazamIO")
    parser.add_argument("--url", required=True, help="Live HTTP/HTTPS radio stream URL")
    parser.add_argument("--out", required=True, help="Destination JSON file path")
    parser.add_argument("--duration", type=int, default=10, help="Capture duration in seconds (6-14)")
    parser.add_argument("--token", default="", help="Request correlation token")
    args = parser.parse_args()
    return asyncio.run(run(args))


if __name__ == "__main__":
    sys.exit(main())
