"""Create or refresh a tournament from a saved Liquipedia page."""
import argparse
import base64
import gzip
import json
import re
import unicodedata
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from bs4 import BeautifulSoup

from files import EVENTS, EXPORTS, atomic_write, event_files
from parsers.assets import import_flags, import_logos
from parsers.fixtures import dated_fixtures
from parsers.liquipedia import country_code, format_date_range, is_blocked_output_url, parse_tournament


def label_key(text):
    return " ".join(text.casefold().split())


def new_event(tournament, timezone):
    title = tournament.title.strip()
    source = tournament.liquipedia_url
    if not title or not source or not source.startswith("https://liquipedia.net/counterstrike/"):
        raise ValueError("save the full Liquipedia Counter-Strike tournament page")
    if not timezone:
        raise ValueError("for a new tournament, supply its local time zone with --timezone (e.g. Europe/Bucharest)")
    ascii_title = unicodedata.normalize("NFKD", title.casefold()).encode("ascii", "ignore").decode()
    event_id = re.sub(r"[^a-z0-9]+", "-", ascii_title).strip("-")
    if not event_id or f"{event_id}.json" in event_files():
        raise ValueError(f"cannot create a unique event ID from {title!r}")
    return {"id": event_id, "title": title, "source": source, "timeZone": timezone, "matches": []}


def write_export(config):
    # Import only tournament data. The web client uses its bundled images.
    data = {key: value for key, value in config.items() if key != "previewMatches"}
    data["guide"] = [
        {**group, "items": [entry for entry in group["items"] if "members" in entry]}
        if group["title"] == "Broadcast" else group for group in config["guide"]
    ]
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
    payload = "MB1." + base64.b64encode(gzip.compress(raw, mtime=0)).decode()
    if len(raw) > 128 * 1024 or len(payload) > 32768:
        raise ValueError("tournament too large for one import; reduce the fixture list and import matchdays separately")
    EXPORTS.mkdir(parents=True, exist_ok=True)
    path = EXPORTS / (config["id"] + ".txt")
    atomic_write(path, payload)
    print(f"Reddit tournament import ({len(payload)} characters): {path}")
    return path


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
        # The plain-text guide has no destination for standalone link prompts.
        if entry.text and not entry.text.casefold().startswith("click here "):
            yield entry.text.rstrip(":")
        yield from format_notes(entry.children)


def roster_member(person):
    return {"name": person.name, "country": person.country, "code": country_code(person.country)}


def event_guide(tournament):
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
        {"label": role, "members": [roster_member(person) for person in people]}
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

    details = [
        item("Organizer", tournament.organizer, tournament.organizer_url),
        item("Venue", tournament.venue),
        item("Prize pool", tournament.prize_pool),
        item("Team slots", str(tournament.team_count) if tournament.team_count else ""),
    ]
    details = [entry for entry in details if "text" in entry or "url" in entry]
    if details:
        sections.append({"title": "Event details", "items": details})
    return sections, streams


def read_page(page):
    soup = BeautifulSoup(page.read_text(encoding="utf-8-sig"), "html.parser")
    tournament = parse_tournament(soup)
    configs = []
    for path in event_files().values():
        config = json.loads(path.read_text(encoding="utf-8"))
        if path.name != config["id"] + ".json":
            raise ValueError(f"mismatched tournament ID in {path.name}")
        names = [config["title"], *config.get("names", [])]
        if label_key(tournament.title) in {label_key(name) for name in names}:
            configs.append(config)
    if len(configs) > 1:
        raise ValueError(f"multiple configurations match {tournament.title!r}")
    return soup, tournament, configs[0] if configs else None


def prepare(page, soup, tournament, existing, timezone, replace_schedule=False):
    if existing:
        config = existing.copy()
        if timezone and timezone != config.get("timeZone", "UTC"):
            raise ValueError("the supplied time zone differs from the existing tournament configuration")
    else:
        config = new_event(tournament, timezone)
    path = EVENTS / (config["id"] + ".json")
    try:
        zone = ZoneInfo(config.get("timeZone", "UTC"))
    except (ZoneInfoNotFoundError, ValueError):
        raise ValueError("invalid or unavailable IANA time zone; check the name and Python tzdata installation")
    config["guide"], streams = event_guide(tournament)
    if not config.get("watch") and streams:
        config["watch"] = streams[0]["url"]
    dates = format_date_range(tournament.start_date, tournament.end_date)
    if dates:
        config["dates"] = dates
    if tournament.start_date and tournament.end_date:
        config["startDate"] = tournament.start_date.isoformat()
        config["endDate"] = tournament.end_date.isoformat()
    if tournament.location:
        config["location"] = tournament.location
        if tournament.location_country:
            config["country"] = tournament.location_country
            config["countryCode"] = country_code(tournament.location_country)

    fixtures = [match for _, match in dated_fixtures(soup, zone)]
    if fixtures and (not config.get("matches") or replace_schedule):
        config["matches"] = fixtures
        print(f"Imported {len(fixtures)} scheduled fixtures.")
    elif fixtures:
        print(f"Found {len(fixtures)} fixtures. Kept the existing schedule; use --replace-schedule to apply the snapshot.")
    else:
        print("No dated named fixtures in this snapshot. Existing schedule preserved.")

    countries = {person.country for team in tournament.teams
                 for person in [*team.players, team.coach] if person and person.country}
    countries.update(person.country for people in tournament.talent.values() for person in people if person.country)
    if tournament.location_country:
        countries.add(tournament.location_country)
    import_flags(soup, countries)
    added, total = import_logos([page])
    atomic_write(path, json.dumps(config, ensure_ascii=False, indent=2) + "\n")
    export = write_export(config)
    print(f"Updated {path.name}: {len(tournament.teams)} team entries, {len(streams)} stream links, "
          f"{added} new logos ({total} bundled).")
    return config, export


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("page", type=Path, help="saved SingleFile HTML in tools/tournaments")
    parser.add_argument("--timezone", help="IANA tournament time zone, required on first import")
    parser.add_argument("--replace-schedule", action="store_true",
                        help="replace a populated schedule with the published fixtures in this snapshot")
    args = parser.parse_args()
    try:
        config, _ = prepare(args.page, *read_page(args.page), args.timezone, args.replace_schedule)
    except (ValueError, OSError) as error:
        parser.error(str(error))
    print(f"Run npm run preview and open http://127.0.0.1:4173/?event={config['id']}")


if __name__ == "__main__":
    main()
