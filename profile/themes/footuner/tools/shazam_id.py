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
import shutil
import subprocess
import sys
import tempfile
import time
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
                sample_path = capture_raw_http(args.url, args.duration, tmp_dir)
            except Exception as exc:
                write_result(out_path, {**base, "status": "error", "code": "capture_failed", "message": f"Stream capture failed: {exc}"})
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
