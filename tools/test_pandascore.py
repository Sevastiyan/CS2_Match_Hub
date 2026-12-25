import unittest

from pandascore import matchday


class MatchdayTests(unittest.TestCase):
    day = "2026-10-24"
    event = {"timeZone": "Europe/Bucharest", "startDate": day, "endDate": "2026-10-31",
             "guide": [{"title": "Teams", "items": [{"label": "Team Liquid"}, {"label": "MOUZ"}]}]}
    match = {"id": 1234, "status": "not_started", "scheduled_at": "2026-10-23T21:00:00Z",
             "opponents": [{"type": "Team", "opponent": {"name": name}} for name in ("Liquid", "MOUZ")]}

    def test_venue_midnight_and_duplicate_slots(self):
        earlier = {**self.match, "scheduled_at": "2026-10-23T20:59:59Z"}
        reverse = {**self.match, "opponents": self.match["opponents"][::-1]}
        self.assertEqual(matchday([earlier, self.match, reverse], self.event, self.day), [
            {"teams": ["Team Liquid", "MOUZ"], "startsAt": "2026-10-23T21:00:00Z"}
        ])

    def test_no_empty_replacement(self):
        for change in ({"opponents": []}, {"status": "canceled"}, {"scheduled_at": None}):
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, "found 0"):
                matchday([{**self.match, **change}], self.event, self.day)

    def test_wrong_event_or_unknown_team(self):
        with self.assertRaisesRegex(ValueError, "outside"):
            matchday([self.match], self.event, "2026-11-01")
        with self.assertRaisesRegex(ValueError, "Cannot match"):
            matchday([self.match], {**self.event, "guide": [
                {"title": "Teams", "items": [{"label": "Other"}]}
            ]}, self.day)
