"""Read tournament information from a saved Liquipedia Counter-Strike page."""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date
from urllib.parse import urlparse

import pycountry
from bs4 import BeautifulSoup, Tag

LIQUIPEDIA_ROOT = "https://liquipedia.net"
BLOCKED_OUTPUT_DOMAINS = {
    "docs.google.com",
    "drive.google.com",
    "t.me",
    "telegram.me",
}

COUNTRY_CODE_OVERRIDES = {
    "English Speaking": "en",
    "Europe": "eu",
    "Kosovo": "xk",
}

COUNTRY_NAME_ALIASES = {
    "Czech Republic": "Czechia",
    "Russia": "Russian Federation",
    "Turkey": "Türkiye",
}

PLATFORM_NAMES = {
    "kick.com": "Kick",
    "www.kick.com": "Kick",
    "twitch.tv": "Twitch",
    "www.twitch.tv": "Twitch",
    "youtube.com": "YouTube",
    "www.youtube.com": "YouTube",
}


@dataclass
class Person:
    name: str
    country: str = ""


@dataclass
class Team:
    name: str
    url: str = ""
    players: list[Person] = field(default_factory=list)
    coach: Person | None = None


@dataclass
class Stream:
    language: str
    channel: str
    platforms: list[tuple[str, str]]


@dataclass
class FormatItem:
    text: str
    children: list["FormatItem"] = field(default_factory=list)


@dataclass
class Tournament:
    title: str
    liquipedia_url: str
    organizer: str = ""
    organizer_url: str = ""
    location: str = ""
    location_country: str = ""
    venue: str = ""
    start_date: date | None = None
    end_date: date | None = None
    team_count: int = 0
    prize_pool: str = ""
    format_items: list[FormatItem] = field(default_factory=list)
    talent: dict[str, list[Person]] = field(default_factory=dict)
    teams: list[Team] = field(default_factory=list)
    streams: list[Stream] = field(default_factory=list)


class ParseError(ValueError):
    pass


def clean_text(value: str) -> str:
    return " ".join(value.replace("\xa0", " ").split())


def absolute_url(url: str | None) -> str:
    if not url:
        return ""
    if url.startswith("/"):
        return f"{LIQUIPEDIA_ROOT}{url}"
    return url


def is_blocked_output_url(url: str) -> bool:
    hostname = (urlparse(url).hostname or "").lower()
    return any(hostname == domain or hostname.endswith(f".{domain}") for domain in BLOCKED_OUTPUT_DOMAINS)


def country_from(node: Tag | None) -> str:
    if node is None:
        return ""
    flag = node.select_one(".flag img[title], .flag a[title], .flag img[alt]")
    if flag is None:
        return ""
    image = flag if flag.name == "img" else flag.select_one("img")
    return clean_text(flag.get("title") or (image.get("alt", "") if image else ""))


def country_code(country: str) -> str:
    if country in COUNTRY_CODE_OVERRIDES:
        return COUNTRY_CODE_OVERRIDES[country]
    lookup_name = COUNTRY_NAME_ALIASES.get(country, country)
    try:
        return pycountry.countries.lookup(lookup_name).alpha_2.lower()
    except LookupError:
        return ""


def parse_iso_date(value: str) -> date | None:
    try:
        return date.fromisoformat(clean_text(value))
    except ValueError:
        return None


def parse_infobox(soup: BeautifulSoup) -> tuple[dict[str, tuple[str, Tag]], Tag]:
    infobox = soup.select_one(".fo-nttax-infobox")
    if infobox is None:
        raise ParseError("no Liquipedia tournament infobox was found")

    fields: dict[str, tuple[str, Tag]] = {}
    for row in infobox.find_all("div", recursive=False):
        label_node = row.find("div", class_="infobox-description", recursive=False)
        if label_node is None:
            continue
        value_node = label_node.find_next_sibling("div")
        if value_node is None:
            continue
        label = clean_text(label_node.get_text(" ", strip=True)).rstrip(":")
        fields[label] = (clean_text(value_node.get_text(" ", strip=True)), value_node)
    return fields, infobox


def section_content(soup: BeautifulSoup, section_id: str) -> list[Tag]:
    marker = soup.select_one(f"#{section_id}")
    if marker is None:
        return []
    level = int(marker.name[1]) if marker.name and re.fullmatch(r"h[1-6]", marker.name) else 6
    heading = marker.parent if marker.parent and "mw-heading" in (marker.parent.get("class") or []) else marker
    result: list[Tag] = []
    for sibling in heading.find_next_siblings():
        next_heading = sibling if sibling.name and re.fullmatch(r"h[1-6]", sibling.name) else sibling.find(re.compile(r"^h[1-6]$"), recursive=False)
        if next_heading is not None:
            sibling_level = int(next_heading.name[1])
            if sibling_level <= level:
                break
        result.append(sibling)
    return result


def format_item_text(item: Tag) -> str:
    parts: list[str] = []
    for child in item.children:
        if isinstance(child, Tag) and child.name == "ul":
            continue
        text = child.get_text(" ", strip=True) if isinstance(child, Tag) else str(child)
        if clean := clean_text(text):
            parts.append(clean)
    value = clean_text(" ".join(parts))
    return re.sub(r"(\d)\s+(st|nd|rd|th)\b", r"\1\2", value, flags=re.IGNORECASE)


def parse_format_item(item: Tag) -> FormatItem:
    nested = item.find("ul", recursive=False)
    children = [parse_format_item(child) for child in nested.find_all("li", recursive=False)] if nested else []
    return FormatItem(text=format_item_text(item), children=children)


def parse_format(soup: BeautifulSoup) -> list[FormatItem]:
    items: list[FormatItem] = []
    for root in (node for node in section_content(soup, "Format") if node.name == "ul"):
        items.extend(parse_format_item(item) for item in root.find_all("li", recursive=False))
    return items


def parse_talent(soup: BeautifulSoup) -> dict[str, list[Person]]:
    role_names = {
        "Host": "Desk Hosts",
        "Hosts": "Desk Hosts",
        "Desk Host": "Desk Hosts",
        "Desk Hosts": "Desk Hosts",
        "Analyst": "Analysts",
        "Analysts": "Analysts",
        "Caster": "Casters",
        "Casters": "Casters",
        "Commentator": "Casters",
        "Commentators": "Casters",
        "Interviewer": "Interviewers",
        "Interviewers": "Interviewers",
        "Observer": "Observers",
        "Observers": "Observers",
        "Commentators/Analysts": "Commentators/Analysts",
    }
    talent: dict[str, list[Person]] = {}
    boxes: list[Tag] = []
    for node in section_content(soup, "Broadcast_Talent"):
        if "template-box" in (node.get("class") or []):
            boxes.append(node)
        boxes.extend(node.select(".template-box"))
    for box in boxes:
        if box.select(".template-box"):
            continue
        role_node = box.select_one("b")
        if role_node is None:
            continue
        source_role = clean_text(role_node.get_text(" ", strip=True)).rstrip(":")
        output_role = role_names.get(source_role)
        if not output_role:
            continue

        people: list[Person] = []
        for item in box.select("li"):
            anchor = next(
                (
                    child
                    for child in item.find_all("a", recursive=False)
                    if "/counterstrike/" in (child.get("href") or "")
                    and "/Category:" not in (child.get("href") or "")
                ),
                None,
            )
            if anchor is None:
                continue
            people.append(
                Person(
                    name=clean_text(anchor.get_text(" ", strip=True)),
                    country=country_from(item),
                )
            )
        if people:
            talent.setdefault(output_role, []).extend(people)
    return talent


def parse_teams(soup: BeautifulSoup) -> list[Team]:
    teams: list[Team] = []
    for card in soup.select(".team-participant-card"):
        team_anchor = card.select_one(".team-participant-card__opponent-compact .name a[href]")
        if team_anchor is None:
            continue
        team = Team(
            name=clean_text(team_anchor.get_text(" ", strip=True)),
            url=absolute_url(team_anchor.get("href")),
        )
        for member in card.select(".team-participant-card__member"):
            name_anchor = member.select_one(".team-participant-card__member-name .name a[href]")
            if name_anchor is None:
                continue
            person = Person(
                name=clean_text(name_anchor.get_text(" ", strip=True)),
                country=country_from(member),
            )
            role = member.select_one(".team-participant-card__member-role-right")
            if role and clean_text(role.get_text(" ", strip=True)).lower() == "coach":
                team.coach = person
            else:
                team.players.append(person)
        teams.append(team)
    return teams


def stream_channel(url: str) -> str:
    parsed = urlparse(url)
    path = parsed.path.strip("/")
    if parsed.netloc.endswith("youtube.com") and path:
        return path.split("/")[0]
    return path.split("/")[0] if path else parsed.netloc


def parse_streams(soup: BeautifulSoup) -> list[Stream]:
    content = section_content(soup, "Streams")
    table = next((node.select_one("table") for node in content if node.select_one("table")), None)
    if table is None:
        return []

    languages = [clean_text(img.get("title", "")) for img in table.select(".flag img[title]")]
    columns = table.select('td[style*="vertical-align"]')
    streams: list[Stream] = []
    for language, column in zip(languages, columns):
        platforms: list[tuple[str, str]] = []
        for anchor in column.select("a[href]"):
            nearest_column = anchor.find_parent("td", style=lambda value: value and "vertical-align" in value)
            if nearest_column is not column:
                continue
            url = absolute_url(anchor.get("href"))
            host = urlparse(url).netloc.lower()
            platforms.append((PLATFORM_NAMES.get(host, host or "Stream"), url))
        if platforms:
            streams.append(Stream(language, stream_channel(platforms[0][1]), platforms))
    return streams


def parse_tournament(soup: BeautifulSoup) -> Tournament:
    fields, infobox = parse_infobox(soup)
    title_node = soup.select_one("#firstHeading")
    title = clean_text(title_node.get_text(" ", strip=True)) if title_node else ""
    if not title:
        raise ParseError("the tournament title is missing")

    og_url = soup.select_one('meta[property="og:url"]')
    liquipedia_url = absolute_url(og_url.get("content")) if og_url else ""

    def field_value(name: str) -> str:
        return fields.get(name, ("", infobox))[0]

    def field_node(name: str) -> Tag | None:
        return fields.get(name, ("", None))[1]

    organizer_node = field_node("Organizer")
    organizer_anchor = organizer_node.select_one("a[href]") if organizer_node else None
    location_node = field_node("Location")
    team_count_text = field_value("Teams")
    try:
        team_count = int(re.search(r"\d+", team_count_text).group()) if team_count_text else 0
    except (AttributeError, ValueError):
        team_count = 0

    tournament = Tournament(
        title=title,
        liquipedia_url=liquipedia_url,
        organizer=field_value("Organizer"),
        organizer_url=absolute_url(organizer_anchor.get("href")) if organizer_anchor else "",
        location=field_value("Location"),
        location_country=country_from(location_node),
        venue=field_value("Venue"),
        start_date=parse_iso_date(field_value("Start Date")),
        end_date=parse_iso_date(field_value("End Date")),
        team_count=team_count,
        prize_pool=field_value("Prize Pool"),
        format_items=parse_format(soup),
        talent=parse_talent(soup),
        teams=parse_teams(soup),
        streams=parse_streams(soup),
    )
    return tournament


def ordinal(day: int) -> str:
    if 10 < day % 100 < 14:
        suffix = "th"
    else:
        suffix = {1: "st", 2: "nd", 3: "rd"}.get(day % 10, "th")
    return f"{day}{suffix}"


def format_date_range(start: date | None, end: date | None) -> str:
    if not start and not end:
        return ""
    if start and not end:
        return f"{start.strftime('%B')} {ordinal(start.day)}, {start.year}"
    if end and not start:
        return f"{end.strftime('%B')} {ordinal(end.day)}, {end.year}"
    assert start is not None and end is not None
    start_text = f"{start.strftime('%B')} {ordinal(start.day)}"
    end_text = f"{end.strftime('%B')} {ordinal(end.day)}"
    if start.year != end.year:
        start_text += f", {start.year}"
    return f"{start_text} - {end_text}, {end.year}"
