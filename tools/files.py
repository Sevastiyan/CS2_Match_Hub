"""Paths and safe writes shared by the local commands."""
import os
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
EVENTS = APP / "events"
EXPORTS = APP / "tools" / "exports"


def event_files():
    """Local updates override examples by filename, without changing bundled data."""
    paths = {path.name: path for path in (EVENTS / "examples").glob("*.json")}
    paths.update({path.name: path for path in EVENTS.glob("*.json")})
    return paths


def atomic_write(path: Path, content: str) -> None:
    temporary = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    try:
        temporary.write_text(content, encoding="utf-8", newline="\n")
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)
