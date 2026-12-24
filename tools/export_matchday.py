"""Extract one tournament matchday from a saved Liquipedia tournament page."""
import argparse
import json
import sys
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from bs4 import BeautifulSoup

APP = Path(__file__).resolve().parents[1]
EVENTS = APP / "events"
sys.path.insert(0, str(APP.parent / "Update_project"))
from main_api import scheduled_matches


def extract_matches(soup, day, zone):
    return [
        {"teams": list(teams), "startsAt": start.isoformat().replace("+00:00", "Z")}
        for start, teams, _ in scheduled_matches(soup)
        if start.astimezone(zone).date() == day
    ]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("page", type=Path, help="Liquipedia tournament HTML saved in the browser")
    parser.add_argument("event", help="Configured Devvit event ID")
    parser.add_argument("--date", type=date.fromisoformat, help="Tournament date, defaults to tomorrow")
    args = parser.parse_args()

    config = EVENTS / f"{args.event}.json"
    if config.parent != EVENTS or not config.is_file():
        parser.error("unknown Devvit event")
    event = json.loads(config.read_text(encoding="utf-8"))
    try:
        zone = ZoneInfo(event.get("timeZone", "UTC"))
    except ZoneInfoNotFoundError:
        parser.error("tournament time zone unavailable; install the Python tzdata package")
    day = args.date or datetime.now(zone).date() + timedelta(days=1)
    soup = BeautifulSoup(args.page.read_text(encoding="utf-8-sig"), "html.parser")
    heading = soup.select_one("#firstHeading")
    names = {name.casefold() for name in [event["title"], *event.get("names", [])]}
    if heading is None or heading.get_text(" ", strip=True).casefold() not in names:
        parser.error(f"save the loaded Liquipedia tournament page for {event['title']}")
    fixtures = extract_matches(soup, day, zone)
    if not fixtures:
        parser.error(f"no confirmed matchups with start times for {event['title']} on {day}")
    print(json.dumps({"eventId": event["id"], "date": day.isoformat(), "matches": fixtures}))


if __name__ == "__main__":
    main()
