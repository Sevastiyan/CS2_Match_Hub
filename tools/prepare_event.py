"""Prepare a configured Devvit event from a saved Liquipedia page."""
import argparse
import base64
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

from bs4 import BeautifulSoup
from import_logos import PNG, import_logos

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP.parent / "Update_project"))
from main import country_code, format_date_range, is_blocked_output_url, parse_infobox, parse_tournament
from main_api import atomic_write, scheduled_matches


def label_key(text):
    return " ".join(text.casefold().split())


def item(label, text="", url=""):
    output = {"label": label}
    if text:
        output["text"] = text
    if url:
        parsed = urlsplit(url)
        if parsed.scheme == "https" and parsed.hostname and not parsed.username and not is_blocked_output_url(url):
            output["url"] = url
    return output


def format_notes(entries):
    for entry in entries:
        if entry.text:
            yield entry.text.rstrip(":")
        yield from format_notes(entry.children)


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


def roster_member(person):
    return {"name": person.name, "country": person.country, "code": country_code(person.country)}


def event_guide(tournament, soup):
    sections = []
    teams = []
    for team in tournament.teams:
        entry = item(team.name, url=team.url)
        entry["players"] = [roster_member(player) for player in team.players]
        if team.coach:
            entry["coach"] = roster_member(team.coach)
        teams.append(entry)
    if teams:
        sections.append({"title": "Teams", "items": teams})
    stages = [
        item(entry.text.rstrip(":"), " · ".join(format_notes(entry.children)))
        for entry in tournament.format_items if entry.text
    ]
    if stages:
        sections.append({"title": "Format", "items": stages})

    broadcast = [
        item(role, ", ".join(person.name for person in people))
        for role, people in tournament.talent.items() if people
    ]
    if not broadcast:
        broadcast.append(item("Broadcast talent", "TBA in the saved page"))
    streams = []
    for stream in tournament.streams:
        for platform, url in stream.platforms:
            entry = item(f"{stream.language} · {platform}", stream.channel, url)
            if "url" in entry:
                streams.append(entry)
    sections.append({"title": "Broadcast", "items": broadcast + streams})

    fields, _ = parse_infobox(soup)
    details = [
        item("Organizer", tournament.organizer, tournament.organizer_url),
        item("Venue", fields.get("Venue", ("",))[0]),
        item("Prize pool", tournament.prize_pool),
        item("Team slots", str(tournament.team_count) if tournament.team_count else ""),
    ]
    details = [entry for entry in details if "text" in entry or "url" in entry]
    if details:
        sections.append({"title": "Event details", "items": details})
    return sections, streams


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("page", type=Path, help="saved SingleFile HTML in tools/tournaments")
    parser.add_argument("--replace-schedule", action="store_true",
                        help="replace a populated schedule with the published fixtures in this snapshot")
    args = parser.parse_args()
    soup = BeautifulSoup(args.page.read_text(encoding="utf-8"), "html.parser")
    tournament = parse_tournament(soup)
    configs = []
    for path in sorted((APP / "events").glob("*.json")):
        config = json.loads(path.read_text(encoding="utf-8"))
        names = [config["title"], *config.get("names", [])]
        if label_key(tournament.title) in {label_key(name) for name in names}:
            configs.append((path, config))
    if len(configs) != 1:
        parser.error(f"expected one event configuration matching {tournament.title!r}, found {len(configs)}")
    path, config = configs[0]
    config["guide"], streams = event_guide(tournament, soup)
    if not config.get("watch") and streams:
        config["watch"] = streams[0]["url"]
    dates = format_date_range(tournament.start_date, tournament.end_date)
    if dates:
        config["dates"] = dates
    if tournament.location:
        config["location"] = tournament.location

    fixtures = [
        {"teams": list(teams), "startsAt": starts_at.isoformat().replace("+00:00", "Z")}
        for starts_at, teams, _ in scheduled_matches(soup)
    ]
    if fixtures and (not config.get("matches") or args.replace_schedule):
        config["matches"] = fixtures
        print(f"Imported {len(fixtures)} scheduled fixtures.")
    elif fixtures:
        print(f"Found {len(fixtures)} fixtures. Kept the existing schedule; use --replace-schedule to apply the snapshot.")
    else:
        print("No named fixtures with start times in this snapshot. Existing schedule preserved.")

    countries = {person.country for team in tournament.teams
                 for person in [*team.players, team.coach] if person and person.country}
    import_flags(soup, countries)
    added, total = import_logos([args.page])
    atomic_write(path, json.dumps(config, ensure_ascii=False, indent=2) + "\n")
    print(f"Updated {path.name}: {len(tournament.teams)} team entries, {len(streams)} stream links, "
          f"{added} new logos ({total} bundled).")


if __name__ == "__main__":
    main()
