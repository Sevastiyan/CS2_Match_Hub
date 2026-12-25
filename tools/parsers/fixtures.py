"""Extract confirmed fixtures without guessing times or unnamed opponents."""
from datetime import datetime, timezone

from bs4 import BeautifulSoup

from .liquipedia import clean_text


def scheduled_matches(soup: BeautifulSoup) -> list[tuple[datetime, tuple[str, str]]]:
    """Read published match times in UTC; never infer missing fixtures."""
    matches = {}
    for match in soup.select(".match-info"):
        timer = match.select_one(".timer-object[data-timestamp]")
        opponents = match.select(".match-info-opponent-identity .name")
        if timer is None or len(opponents) != 2:
            continue
        try:
            timestamp = int(timer["data-timestamp"])
            when = datetime.fromtimestamp(timestamp, timezone.utc)
        except (ValueError, OverflowError, OSError):
            continue
        first, second = (clean_text(node.get_text(" ", strip=True)) for node in opponents)
        names = (first, second)
        if any(name.casefold() in {"", "tbd", "tba", "to be determined", "to be announced"} for name in names):
            continue
        matches[(timestamp, tuple(sorted(names)))] = (when, names)
    return [value for _, value in sorted(matches.items())]


def dated_fixtures(soup, zone):
    """Read timed fixtures first, then named pairings under explicit date headers."""
    seen = set()
    for start, teams in scheduled_matches(soup):
        local_day = start.astimezone(zone).date()
        yield local_day, {"teams": list(teams), "startsAt": start.isoformat().replace("+00:00", "Z")}
        seen.add((local_day, tuple(sorted(teams))))
    for row in soup.select(".brkts-matchlist-match"):
        teams = [node.get_text(strip=True) for node in row.select(".brkts-matchlist-opponent .team-shortname")]
        if len(teams) != 2 or teams[0] == teams[1] or any(
            name.casefold() in {"", "tbd", "tba", "bye", "to be determined", "to be announced"} for name in teams
        ):
            continue
        header = row.find_previous_sibling(class_="brkts-matchlist-header")
        if not header:
            continue
        try:
            local_day = datetime.strptime(header.get_text(strip=True), "%B %d, %Y").date()
        except ValueError:
            continue
        key = (local_day, tuple(sorted(teams)))
        if key not in seen:
            yield local_day, {"teams": teams, "matchday": local_day.isoformat()}
            seen.add(key)
