#!/usr/bin/env python3
"""
Optional Python ingestion helper for Pencil (zero API keys):
  - youtube <url_or_id>   : uses youtube-transcript-api (if installed)
  - markitdown <file>   : uses microsoft/markitdown (if installed)
Prints JSON to stdout so scripts/ingest.mjs can consume it cleanly.
"""
import json
import re
import sys


def extract_video_id(raw: str) -> str:
    m = re.search(r'(?:v=|youtu\.be/|shorts/|live/|embed/)([A-Za-z0-9_-]{11})', raw)
    return m.group(1) if m else raw.strip()


def cmd_youtube(raw: str):
    vid = extract_video_id(raw)
    try:
        from youtube_transcript_api import YouTubeTranscriptApi
    except ImportError:
        print(json.dumps({"ok": False, "error": "youtube-transcript-api not installed"}))
        sys.exit(2)
    try:
        api = YouTubeTranscriptApi()
        if hasattr(api, "fetch"):
            fetched = api.fetch(vid)
            segments = [{"startMs": int(round(s.start * 1000)), "durationMs": int(round(s.duration * 1000)), "text": s.text} for s in fetched]
        else:
            fetched = YouTubeTranscriptApi.get_transcript(vid)
            segments = [{"startMs": int(round(s["start"] * 1000)), "durationMs": int(round(s.get("duration", 0) * 1000)), "text": s["text"]} for s in fetched]
        print(json.dumps({"ok": True, "videoId": vid, "segments": segments}))
    except Exception as e:
        print(json.dumps({"ok": False, "error": str(e)}))
        sys.exit(1)


def cmd_markitdown(path: str):
    try:
        from markitdown import MarkItDown
    except ImportError:
        print(json.dumps({"ok": False, "error": "markitdown not installed"}))
        sys.exit(2)
    try:
        md = MarkItDown()
        res = md.convert(path)
        print(json.dumps({"ok": True, "title": getattr(res, "title", "") or "", "text": getattr(res, "text_content", "") or ""}))
    except Exception as e:
        print(json.dumps({"ok": False, "error": str(e)}))
        sys.exit(1)


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(json.dumps({"ok": False, "error": "usage: ingest_helper.py youtube|markitdown <arg>"}))
        sys.exit(1)
    mode, arg = sys.argv[1], sys.argv[2]
    if mode == "youtube":
        cmd_youtube(arg)
    elif mode == "markitdown":
        cmd_markitdown(arg)
    else:
        print(json.dumps({"ok": False, "error": f"unknown mode {mode}"}))
        sys.exit(1)
