"""Extract missing team and country PNGs from saved pages."""
import base64
import re
import struct

from bs4 import BeautifulSoup

from files import APP
from .liquipedia import country_code

PNG = r"data:image/png;base64,([A-Za-z0-9+/=]+)"


def team_images(page):
    html = page.read_text(encoding="utf-8")
    # SingleFile may store the actual PNG in a CSS variable behind a blank SVG.
    backgrounds = dict(re.findall(r"""(--sf-img-\d+):\s*url\(["']?""" + PNG, html))
    soup = BeautifulSoup(html[html.find("<body"):], "html.parser")
    for image in soup.select(".team-template-image-icon img"):
        link = image.find_parent("a")
        name = (link.get("title") if link else "") or image.get("alt", "")
        slug = re.sub("[^a-z0-9]", "", name.lower())
        if not slug or slug in {"betboomteam", "parivision", "1wteam"}:
            continue
        candidates = re.findall(PNG, image.get("srcset", "") + " " + image.get("src", ""))
        for ref in re.findall(r"--sf-img-\d+", image.get("style", "")):
            if ref in backgrounds:
                candidates.append(backgrounds[ref])
        for encoded in candidates:
            data = base64.b64decode(encoded, validate=True)
            if data.startswith(b"\x89PNG\r\n\x1a\n") and len(data) >= 24:
                width, height = struct.unpack(">II", data[16:24])
                if 0 < width <= 512 and 0 < height <= 512:
                    yield slug, height, data


def import_logos(pages):
    folder = APP / "client/logos"
    folder.mkdir(exist_ok=True)
    best = {}
    for page in pages:
        for slug, height, data in team_images(page):
            if height > best.get(slug, (0,))[0]:
                best[slug] = height, data
    added = 0
    for slug, (height, data) in sorted(best.items()):
        path = folder / (slug + ".png")
        if path.exists():
            continue
        path.write_bytes(data)
        print(f"Added {path.name} ({height}px)")
        added += 1
    return added, len(list(folder.glob("*.png")))


def import_flags(soup, countries):
    folder = APP / "client" / "flags"
    folder.mkdir(exist_ok=True)
    for image in soup.select(".flag img"):
        country = image.get("title") or image.get("alt")
        if country not in countries:
            continue
        code = country_code(country)
        if not re.fullmatch("[a-z]{2}", code):
            continue
        path = folder / f"{code}.png"
        if path.exists():
            continue
        match = re.search(PNG, image.get("srcset", "") + " " + image.get("src", ""))
        if match:
            raw = base64.b64decode(match[1])
            if raw.startswith(b"\x89PNG\r\n\x1a\n"):
                path.write_bytes(raw)
