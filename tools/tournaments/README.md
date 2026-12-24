# Saved tournament pages

Save each Liquipedia event page here as a self-contained `.html` file using SingleFile. Use the tournament name in the filename so you can find it again.

From the Devvit-Bounty folder, run `python tools/prepare_event.py "tools/tournaments/PGL Bucharest 2027.html"` to update that event’s guide, available fixtures and logos. Run `python tools/import_logos.py` when you only want to import logos.

The saved pages stay local. The importer writes the PNGs used by the app to `client/logos`.
