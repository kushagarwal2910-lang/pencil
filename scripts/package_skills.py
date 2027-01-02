#!/usr/bin/env python3
"""
Builds and verifies all three mobile & cross-LLM distribution packages in docs/:
  1. docs/pencil.skill     -> Dedicated Claude Mobile APK / Desktop / Web bundle (zero-CSP inline 2D & 3D runtimes)
  2. docs/pencil-chat.zip  -> Strictly 3 pure Markdown files, ZERO scripts (Gemini Chat, DeepSeek, Kimi, Qwen)
  3. docs/pencil.zip       -> ChatGPT Mobile APK & Web bundle (Python stdlib encode_link.py + static_qa.py)
"""
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
DIST = ROOT / "dist"
DOCS.mkdir(exist_ok=True)


def make_zip(dest: Path, entries: list[tuple[Path, str]]) -> list[str]:
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for src, arcname in entries:
            if not src.is_file():
                raise FileNotFoundError(f"Missing required bundle asset: {src}")
            zf.write(src, arcname)
    with zipfile.ZipFile(dest, "r") as zf:
        names = zf.namelist()
    print(f"Built {dest.relative_to(ROOT)} ({dest.stat().st_size / 1024:.1f} KB): {names}")
    return names


# 1. Claude dedicated .skill bundle (root-level SKILL.md + references/ + scripts/ + runtime/)
claude_names = make_zip(
    DOCS / "pencil.skill",
    [
        (ROOT / "claude-skill" / "SKILL.md", "SKILL.md"),
        (ROOT / "references" / "draw-2d.md", "references/draw-2d.md"),
        (ROOT / "references" / "build-3d.md", "references/build-3d.md"),
        (ROOT / "scripts" / "build_artifact.py", "scripts/build_artifact.py"),
        (ROOT / "scripts" / "static_qa.py", "scripts/static_qa.py"),
        (DIST / "pencil-claude-2d.min.js", "runtime/pencil-claude-2d.min.js"),
        (DIST / "pencil-claude-3d.min.js", "runtime/pencil-claude-3d.min.js"),
    ],
)
assert set(claude_names) == {
    "SKILL.md",
    "references/draw-2d.md",
    "references/build-3d.md",
    "scripts/build_artifact.py",
    "scripts/static_qa.py",
    "runtime/pencil-claude-2d.min.js",
    "runtime/pencil-claude-3d.min.js",
}

# 2. Gemini Chat / DeepSeek / Kimi zero-script zip (STRICTLY 3 Markdown files, 0 scripts!)
chat_names = make_zip(
    DOCS / "pencil-chat.zip",
    [
        (ROOT / "chat-skill" / "SKILL.md", "pencil/SKILL.md"),
        (ROOT / "references" / "draw-2d.md", "pencil/references/draw-2d.md"),
        (ROOT / "references" / "build-3d.md", "pencil/references/build-3d.md"),
    ],
)
bad_scripts = [n for n in chat_names if n.endswith((".py", ".js", ".mjs", ".sh", ".bat", ".ps1"))]
assert not bad_scripts and len(chat_names) == 3, f"pencil-chat.zip violated zero-script rule: {chat_names}"

# 3. ChatGPT Mobile APK & Web zip (1-call Python encode_link.py + static_qa.py)
chatgpt_names = make_zip(
    DOCS / "pencil.zip",
    [
        (ROOT / "chatgpt-skill" / "SKILL.md", "pencil/SKILL.md"),
        (ROOT / "references" / "draw-2d.md", "pencil/references/draw-2d.md"),
        (ROOT / "references" / "build-3d.md", "pencil/references/build-3d.md"),
        (ROOT / "scripts" / "encode_link.py", "pencil/scripts/encode_link.py"),
        (ROOT / "scripts" / "static_qa.py", "pencil/scripts/static_qa.py"),
    ],
)
assert "pencil/scripts/encode_link.py" in chatgpt_names and "pencil/scripts/static_qa.py" in chatgpt_names
print("ALL 3 SKILL PACKAGES VERIFIED OK!")
