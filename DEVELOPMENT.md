# Match Board development

For the moderator workflow from setup through the Grand Final, see the [Tournament lifecycle guide](TOURNAMENT_GUIDE.md).

This Devvit Web app creates one board post per tournament. Moderators choose **Manage tournament board** in the subreddit menu. Reddit post submissions and edits drive score and link updates. The board refreshes every 30 seconds while open.

## Preview

Run from this folder with Node.js 24.18+. The offline tournament tools use Python 3.10+.

~~~
npm.cmd ci
python -m pip install -r tools/requirements.txt
npm.cmd run preview
~~~

Open http://127.0.0.1:4173/?event=pgl-bucharest-2027 to preview PGL Bucharest. When the schedule is empty, the preview displays sample fixtures. The tournament board uses inclusive ISO dates from `startDate` through `endDate` in the event's `timeZone`. Choose a date to see its fixtures. Use View all on busy days to expand the full schedule. Switching between local time and UTC changes the displayed times while keeping each match on its tournament day.

Open http://127.0.0.1:4173/?event=pgl-bucharest-2027&daily=2027-01-17 to preview the daily match discussion with the January 17 fixtures. The preview shows the match panel. Reddit supplies the comment section on the published post.

## Prepare a tournament

Save the loaded Liquipedia Counter-Strike tournament page with SingleFile in tools/tournaments. Run the following from Devvit-Bounty, using the event's IANA time zone. The offline parsers live in `tools/parsers/`.

~~~powershell
python tools/prepare_event.py "tools/tournaments/BLAST Bounty Season 1 2027.html" --timezone Europe/Malta
npm.cmd run preview
~~~

Open the event URL printed by the importer. If BOUNTY_PREVIEW_PORT is set, use that port. Check the dates, teams, flags, format, talent and fixtures. The importer saves local configurations under `events/<id>.json` and adds missing flags and logos. Local files override the two bundled examples in the preview. They are ignored by Git and never registered in the Devvit build. Keep a backup of your configurations and keep the event IDs stable.

The two original boards in `events/examples/` remain available to existing installations. On Reddit, the moderator picker combines those examples with imported events stored in the subreddit's Redis. Import a new event using its export file to add it to that subreddit.

For later imports of the same title, omit --timezone. The tool keeps the saved schedule by default. Use --replace-schedule only when a fresh snapshot contains the full replacement schedule. That replaces manual match IDs too. A page without dated, named matchups keeps the previous schedule. Named matchups with only a bracket date show TBA for time.

Optional settings in an event file include names for recognized discussion title variants, hltv for an event link, and previewMatches for fictional local fixtures. Restart the preview after importing. An event with no saved fixtures and no previewMatches shows empty days.

## Import or update a tournament on Reddit

After installing the build with tournament imports, the same app can accept new events and revised guides. Local preparation does not change Reddit.

1. Open the generated `tools/exports/<id>.txt` file and copy the entire line starting with `MB1.`. This contains compressed tournament data without local sample fixtures or image files.
2. In the subreddit menu, choose **Manage tournament board**. Paste the export and optionally enter the PandaScore series ID for automatic updates. Choose **Save and open**. This creates a post if the tournament has no board yet. A blank series field preserves the current setup.
3. For updates, repeat with a new export. The event ID, title, source and time zone must match. Redis stores the imported version per subreddit. It takes precedence over the bundled configuration. The post ID, comments, discussions and separate matchday overrides stay in place. A nonempty tournament schedule replaces the underlying schedule. An empty schedule preserves it.

To open a saved tournament or create its first board without an export, choose it in the picker and leave the paste field empty. For fixture changes on one date, use **Import matchday fixtures** instead.

The app accepts exports up to 32,768 characters and 128 KiB uncompressed. Reddit clients may impose smaller form limits. New logos or flag images require a build. Missing images fall back to names.

## Team logos

Save a tournament page from [Liquipedia Counter-Strike](https://liquipedia.net/counterstrike/) as a self-contained SingleFile HTML file in `tools/tournaments`. The existing logo collection was seeded from saved pages in `Update_project/source`. The marks belong to their respective teams. Check usage rights before public distribution.

From this folder, run `python tools/import_logos.py` to process all saved pages. Pass an HTML path to process one tournament. It reads embedded PNGs offline, preserves existing files and skips the branded BetBoom Team, PARIVISION and 1w Team variants. The saved HTML is gitignored. The app bundle includes the generated PNGs through `client/logos`. Restart the build or playtest after importing.

For a new team, add a transparent PNG named after the lowercase team name with spaces and punctuation removed. For example, Team Liquid uses `teamliquid.png`. Short names are mapped in `client/app.js`. Restart the build or playtest after adding files. Teams without a matching PNG display by name.

## PandaScore server setup

Use `npm.cmd run pandascore -- --series 11118 --event pgl-masters-bucharest-2026 --preview` to test the server adapter locally. The command prompts for the token. The preview fetches on startup and every ten minutes until stopped. The regular preview remains offline.

For a Reddit test, verify Devvit permits HTTP requests to `api.pandascore.co` and the PandaScore plan allows the intended use. After installing the development build, set the global secret from a private terminal with `.\node_modules\.bin\devvit.cmd settings set pandascoreToken`. The CLI may display what you type. Keep tokens out of the project, logs, screenshots and board forms. Link a series on a test board as described in the [tournament guide](TOURNAMENT_GUIDE.md#automatic-updates-on-a-linked-board).

The Devvit cron endpoint handles linked boards per installation. A series of up to 100 matches normally costs six requests per hour during its refresh window, plus the initial link. Each additional page adds a request per refresh. All installations share the app token. Board readers only query cached data. Verify the scheduled refresh and Old Reddit fallback on the development subreddit before release.

## Reddit playtest

Test the build on the development subreddit before requesting review.

~~~powershell
npm.cmd run playtest -- r/match_board_dev
~~~

Test **Manage tournament board** with the same export twice. Confirm that both submissions open the same post.

## Daily Match Discussion

On the tournament board, moderators can select **Create today's match discussion** from the post menu. This opens the existing daily post or creates one when the verified schedule has fixtures for that date. Today's date is based on the tournament's time zone. For PGL Bucharest that's Europe/Bucharest. Sample fixtures are available only in the local preview.

The daily post uses Reddit comments with **New** as the suggested sort. Its match panel lists that date's fixtures and links to the full tournament board. The panel refreshes every 30 seconds while open and picks up results from existing post-match discussions. **Scheduled now** is based on the schedule. Scores appear when the app finds a valid post-match result.

### Import the next matchday from Liquipedia

1. Once the next matchups are announced, open the event's Liquipedia page and save the loaded page as HTML (for example, with SingleFile).
2. From `Devvit-Bounty`, extract the fixtures and copy the JSON output.

   ~~~powershell
   python tools/export_matchday.py "tools/tournaments/PGL Bucharest 2027.html" pgl-bucharest-2027
   ~~~

   The script selects tomorrow in the tournament time zone. Use `--date 2027-01-17` to select a specific date. The export includes confirmed teams with published times or a confirmed date. If there are no confirmed fixtures for that date, try again when the next matchups are listed.
3. From the tournament board's post menu, select **Import matchday fixtures** and paste the JSON. Select **Create or open the discussion for this date** to publish immediately. Leave it unchecked to save the fixtures for later.
4. When Liquipedia adds matches or changes times, save a fresh page and re-import that date. This updates the tournament board and any existing daily post without a deployment. Each import replaces the fixture list for that date, so use the full tournament page.

The exporter reads a local HTML file. Automatic fetching requires an approved [LiquipediaDB API](https://liquipedia.net/api) plan or another source that permits it.

## Match thread integration

Test a thread using this title and Markdown body:

~~~text
Example A vs Example B / PGL Bucharest 2027 / Post-Match Discussion
~~~

~~~markdown
| Team | Score | Team |
| --- | --- | --- |
| Example A | [2-1](https://www.hltv.org/matches/9999999/example) | Example B |
~~~

The app expects a recognized tournament name in the title and a score in a table between the matching team names, with an HLTV match URL in the score cell. It uses that URL as an identifier without requesting the page. It does not backfill submissions from before installation. If a matching thread has no recognizable score, the reader can still follow the discussion link.

The scheduled time determines **Upcoming** and **Scheduled now**. After a three-hour window, an unmatched scheduled row shows **Result pending**. A discussion shows **Discussion open**, and a table with a valid result shows **Final**. The score is taken from the linked Reddit thread.

Run the parser and state tests with `npm.cmd test`. Run offline PandaScore export tests with `python -m unittest discover -s tools -p test_pandascore.py`.
