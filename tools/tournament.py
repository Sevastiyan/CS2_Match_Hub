"""Guided local preparation, matchday export and preview."""
import json
import os
import subprocess
import sys
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from files import APP, EXPORTS, atomic_write
from parsers.fixtures import dated_fixtures
from prepare_event import prepare, read_page


def choose(prompt, options):
    print(f"\n{prompt}")
    for number, label in enumerate(options, 1):
        print(f"  {number}. {label}")
    while True:
        choice = input("Number (q to quit) > ").strip().lower()
        if choice == "q":
            raise SystemExit
        if choice.isdecimal() and 1 <= int(choice) <= len(options):
            return int(choice) - 1
        print("Choose a number from the list.")


def confirm(prompt):
    return input(prompt + " [y/N] ").strip().lower() in {"y", "yes"}


def preview(event):
    env = os.environ.copy()
    env["BOUNTY_PREVIEW_EVENT"] = event["id"]
    env.setdefault("BOUNTY_PREVIEW_PORT", "0")
    npm = "npm.cmd" if os.name == "nt" else "npm"
    subprocess.run([npm, "run", "preview"], cwd=APP, env=env, check=True)


def export_day(soup, event):
    zone = ZoneInfo(event.get("timeZone", "UTC"))
    days = {}
    for day, match in dated_fixtures(soup, zone):
        days.setdefault(day.isoformat(), []).append(match)
    if not days:
        raise ValueError("No confirmed pairings in this page. Save a fresh copy once matchups are available.")
    dates = sorted(days)
    labels = [f"{day} ({len(days[day])} matches)" for day in dates]
    day = dates[choose(f"Choose a matchday in {zone}", labels)]
    for match in days[day]:
        print("  " + " vs ".join(match["teams"]))
    EXPORTS.mkdir(parents=True, exist_ok=True)
    path = EXPORTS / f"{event['id']}-{day}.json"
    atomic_write(path, json.dumps({"eventId": event["id"], "date": day, "matches": days[day]}))
    print(f"Matchday export saved to {path}")
    return path


def main():
    pages = sorted((APP / "tools" / "tournaments").glob("*.html"), key=lambda page: page.name.casefold())
    if not pages:
        raise ValueError("Save a Liquipedia tournament page in tools/tournaments first.")
    page = pages[choose("Choose a saved Liquipedia page", [page.stem for page in pages])]
    soup, tournament, existing = read_page(page)
    print(tournament.title)
    timezone = None
    if existing:
        event = existing
        action = choose("What do you need?", ["Prepare tournament update", "Export one matchday", "Preview saved board"])
        if action == 2:
            return preview(event)
    else:
        action = 0
        timezone = input("New event. Enter its IANA time zone (e.g. Europe/Malta) > ").strip()
    if action == 1:
        path = export_day(soup, event)
        print("On the board post, choose Import matchday fixtures. This replaces that day's fixtures.")
    else:
        event, path = prepare(page, soup, tournament, existing, timezone)
        print("In the subreddit menu, choose Manage tournament board and paste the export.")
    if os.name == "nt" and confirm("Copy this export to the clipboard?"):
        subprocess.run(["clip.exe"], input=path.read_bytes(), check=True)
        print("Copied.")
    if action == 0 and confirm("Start the local preview?"):
        preview(event)


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        sys.exit("Stopped.")
    except (OSError, ValueError, ZoneInfoNotFoundError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
