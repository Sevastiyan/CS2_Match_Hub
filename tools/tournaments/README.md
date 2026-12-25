# Saved tournament pages

Save each Liquipedia event page here as a self-contained `.html` file using SingleFile. Use the tournament name in the filename so you can find it again.

Run `npm.cmd run tournament` from Devvit-Bounty to choose a saved page, prepare a tournament, export a matchday or preview a saved board. See the [quick start](../../TOURNAMENT_GUIDE.md#quick-start).

For direct commands, supply the tournament time zone on the first import.

~~~powershell
python tools/prepare_event.py "tools/tournaments/BLAST Bounty Season 1 2027.html" --timezone Europe/Malta
npm.cmd run preview
~~~

Open the event URL printed by the importer. To create or update the Reddit board, paste the generated `tools/exports/<id>.txt` contents into **Manage tournament board**. Reuse the same command without `--timezone` to refresh the guide. The importer preserves existing fixtures unless you specify `--replace-schedule`. See [the development guide](../../DEVELOPMENT.md) for updating one matchday on Reddit.

The saved pages stay local. The importer writes the PNGs used by the app to `client/logos`.
