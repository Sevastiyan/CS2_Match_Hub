"""List active CS2 series, inspect rosters or export a matchday from PandaScore."""
import argparse
import json
import os
import re
import sys
from datetime import date, datetime, timezone
from getpass import getpass
from http.client import HTTPSConnection, HTTPException
from urllib.parse import urlencode
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from files import EXPORTS, event_files, write_matchday

UNCONFIRMED = {"", "tbd", "tba", "bye", "to be determined", "to be announced"}


def fetch(token, path, **params):
    # Fixed origin, no redirects. Never put credentials in URLs or error output.
    rows = []
    for page in range(1, 11):
        query = urlencode({**params, "page": page, "per_page": 100})
        connection = HTTPSConnection("api.pandascore.co", timeout=15)
        try:
            connection.request("GET", f"{path}?{query}", headers={
                "Authorization": f"Bearer {token}", "Accept": "application/json",
            })
            response = connection.getresponse()
            if response.status != 200:
                reason = {401: "check the API token", 403: "access denied for this account",
                          429: "rate limit reached, try again later"}.get(response.status, "request failed")
                raise ValueError(f"PandaScore HTTP {response.status}: {reason}")
            batch = json.load(response)
            total = int(response.getheader("X-Total", "-1"))
        finally:
            connection.close()
        if not isinstance(batch, list):
            raise ValueError("Unexpected PandaScore response")
        rows.extend(batch)
        if len(rows) == total or (total < 0 and len(batch) < 100):
            return rows
        if not batch or (total >= 0 and len(rows) > total):
            break
    raise ValueError("Incomplete PandaScore data. Narrow the search or retry.")


def series_name(series, league):
    return f"{league['name']} {series['full_name']}".strip()


def board_name(name, labels):
    """Resolve short provider names only when a single board team matches."""
    def key(value):
        return "".join(value.casefold().split())

    if not labels:
        return name
    exact = [label for label in labels if key(label) == key(name)]
    short = exact or [label for label in labels if key(re.sub(
        r"^team | (team|gaming|esports)$", "", label, flags=re.I)) == key(name)]
    if len(short) != 1:
        raise ValueError(f"Cannot match {name!r} to one board team. Check the series and roster.")
    return short[0]


def matchday(matches, event, day):
    zone = ZoneInfo(event["timeZone"])
    if not event.get("startDate", day) <= day <= event.get("endDate", day):
        raise ValueError("Date outside the configured event")
    labels = [item["label"] for group in event["guide"] if group["title"] == "Teams"
              for item in group["items"]]
    fixtures = []
    seen = set()
    for match in matches:
        if match["status"] not in {"not_started", "running", "finished"} or not match["scheduled_at"]:
            continue
        start = datetime.fromisoformat(match["scheduled_at"].replace("Z", "+00:00"))
        if start.tzinfo is None:
            raise ValueError("Missing schedule time zone")
        if start.astimezone(zone).date().isoformat() != day:
            continue
        names = [entry["opponent"]["name"].strip() for entry in match["opponents"] if entry["type"] == "Team"]
        if len(names) != 2 or any(n.casefold() in UNCONFIRMED for n in names):
            print(f"Skipped unconfirmed pairing at {match['scheduled_at']}", file=sys.stderr)
            continue
        teams = [board_name(name, labels) for name in names]
        slot = (start, frozenset(team.casefold() for team in teams))
        if len(slot[1]) != 2 or any(len(name) > 100 for name in teams):
            raise ValueError("Invalid team pairing")
        if slot not in seen:
            seen.add(slot)
            # Match Board reserves matchId for discussion links from HLTV.
            utc = start.astimezone(timezone.utc).isoformat(timespec="seconds")
            fixtures.append({"teams": teams, "startsAt": utc.replace("+00:00", "Z")})
    if not 1 <= len(fixtures) <= 100:
        raise ValueError(f"Expected 1–100 confirmed matches on {day}, found {len(fixtures)}")
    return sorted(fixtures, key=lambda row: row["startsAt"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--search", help="Series slug fragment, e.g. pgl-masters-bucharest")
    mode.add_argument("--series", type=int, help="Show all stages and matches for this series ID")
    mode.add_argument("--teams", type=int, help="Show team rosters for a stage (tournament ID)")
    parser.add_argument("--event", help="Local board ID for export")
    parser.add_argument("--preview", action="store_true", help="Run the local ten-minute server refresh")
    parser.add_argument("--date", type=date.fromisoformat, help="Matchday in venue time (YYYY-MM-DD)")
    args = parser.parse_args()
    if args.event is not None or args.date is not None or args.preview:
        if not (args.series and args.event) or args.preview == bool(args.date):
            parser.error("Use --series and --event with either --date or --preview")
        path = event_files().get(f"{args.event}.json")
        if not path:
            parser.error("Unknown board ID")
        event = json.loads(path.read_text(encoding="utf-8"))
    token = os.getenv("PANDASCORE_TOKEN")
    if not token and sys.stdin.isatty():
        token = getpass("PandaScore token (hidden): ").strip()
    if not token:
        parser.error("Run in an interactive terminal or supply PANDASCORE_TOKEN")
    if args.preview:
        from tournament import preview
        os.environ["PANDASCORE_SERIES"] = str(args.series)
        os.environ["PANDASCORE_TOKEN"] = token
        return preview(event)
    if args.teams is not None:
        for team in fetch(token, f"/tournaments/{args.teams}/teams"):
            players = [f"{p['name']} ({p.get('nationality') or '?'})" for p in team.get("players", [])]
            print(team["name"], ", ".join(players) or "No roster available")
        return
    if args.series is None:
        if args.search:
            slug = "-".join(args.search.lower().split())
            rows = fetch(token, "/csgo/series", **{"search[slug]": slug, "sort": "-begin_at"})
        else:
            rows = fetch(token, "/csgo/series/running")
        for row in rows:
            print(row["id"], (row["begin_at"] or "TBA")[:10], series_name(row, row["league"]))
        print(f"{len(rows)} series. Use --series ID to inspect matches.")
        return
    rows = fetch(token, "/csgo/matches", **{"filter[serie_id]": args.series, "sort": "scheduled_at,id"})
    if not rows or any(m["serie_id"] != args.series for m in rows):
        raise ValueError("No matching CS2 series schedule")
    title = series_name(rows[0]["serie"], rows[0]["league"])
    print(title, f"({len(rows)} matches)")
    if args.event:
        day = args.date.isoformat()
        print(f"Board: {event['title']} | {day} in {event['timeZone']}")
        fixtures = matchday(rows, event, day)
        for fixture in fixtures:
            print(fixture["startsAt"], " vs ".join(fixture["teams"]))
        path = write_matchday(args.event, day, fixtures, EXPORTS / "pandascore")
        print(f"Check all {len(fixtures)} fixtures before replacing the day on Reddit: {path}")
        return
    for m in rows:
        score = ""
        if m["status"] == "finished":
            results = {r["team_id"]: r["score"] for r in m["results"]}
            score = "-".join(str(results.get(o["opponent"]["id"], "?")) for o in m["opponents"])
        print(m["scheduled_at"] or "TBA", f"[{m['tournament_id']}] {m['tournament']['name']}",
              m["name"], f"Bo{m['number_of_games']}", m["status"], score)


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        sys.exit("Stopped.")
    except (KeyError, TypeError, AttributeError):
        sys.exit("Unexpected PandaScore or board data. Check the event and try again.")
    except (OSError, HTTPException, ValueError, ZoneInfoNotFoundError) as error:
        sys.exit(str(error))
