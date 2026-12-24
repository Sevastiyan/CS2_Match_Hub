# CS tournament match boards

This Devvit Web app creates one board post per configured tournament. Moderators choose **Create [tournament] board** from the subreddit menu. Each post is associated with its tournament, and only discussion threads naming that tournament are shown there. Existing Reddit post submissions and edits drive score and link updates. The board refreshes every 30 seconds while open.

## Preview

Run from this folder with Node.js 24.18+.

~~~
npm.cmd ci
npm.cmd run preview
~~~

Open http://127.0.0.1:4173 to preview PGL Bucharest. When the schedule is empty, the preview displays labeled sample fixtures. The board groups games by local date. Select UTC to switch time zones or Hide scores to avoid spoilers.

Open http://127.0.0.1:4173/?daily=2027-01-17 to preview the daily match discussion with the January 17 fixtures. The preview shows the match panel. Reddit supplies the comment section on the published post.

## Tournament configuration

Add one JSON file per event under `events/` and register it in `events/index.js` and `devvit.json`. Each file contains:

- a stable `id`, display `title`, recognized `names`, dates, location and the Liquipedia `source` URL
- an IANA `timeZone` for deciding which fixtures belong to each matchday (defaults to UTC)
- optional `hltv`, a direct link to the event page
- `matches`, the verified fixtures to show on Reddit
- `previewMatches`, clearly fictional local-preview fixtures only
- optional `watch` stream URL and `guide` tournament reference data.

From this folder, prepare a configured event from its saved Liquipedia page:

~~~powershell
python tools/prepare_event.py "tools/tournaments/PGL Bucharest 2027.html"
~~~

The command finds the event by its Liquipedia title, imports the guide and missing logos, and fills an empty schedule when the page includes named matchups and published start times. It preserves an existing schedule by default. Pass `--replace-schedule` to replace it with the fixtures present in a newer snapshot. That option replaces any manual match IDs as well. If the page has no usable fixtures, the existing schedule is preserved.

Restart the preview to read the updated configuration. Later stages and talent can be imported when the saved page includes them. In-event results still come from Reddit discussion threads.

Each tournament's Redis keys derive from its ID. The board post stores the same ID in Devvit post data, so opening one event's post loads only that event's schedule and discussion threads. The Bounty ID intentionally preserves the earlier `bounty-2027-s1-*` storage keys.

## Team logos

Save a tournament page from [Liquipedia Counter-Strike](https://liquipedia.net/counterstrike/) as a self-contained SingleFile HTML file in `tools/tournaments`. The existing logo collection was seeded from saved pages in `Update_project/source`. The marks belong to their respective teams. Check usage rights before public distribution.

From this folder, run `python tools/import_logos.py` to process all saved pages. Pass an HTML path to process one tournament. The importer uses Beautiful Soup from `../Update_project/requirements.txt`. It reads embedded PNGs offline, preserves existing files and skips the branded BetBoom Team, PARIVISION and 1w Team variants. The saved HTML is gitignored. The app bundle includes the generated PNGs through `client/logos`. Restart the build or playtest after importing.

For a new team, add a transparent PNG named after the lowercase team name with spaces and punctuation removed. For example, Team Liquid uses `teamliquid.png`. Short names are mapped in `client/app.js`. Restart the build or playtest after adding files. Teams without a matching PNG display by name.

## Reddit playtest

Sign in with the Reddit account you want to own the app. If Reddit prompts you to complete the developer profile, finish that in the browser using the same account. Then register this prototype in Reddit's app creation wizard.

~~~
npm.cmd exec -- devvit login
npm.cmd exec -- devvit init --force
~~~

The local project already has a `devvit.json`, so plain `devvit init` exits before opening the wizard. In this folder, the installed CLI's `--force` flow keeps the existing app code and updates the app name if you choose a different available name. Finish the wizard, then playtest in a dedicated subreddit you moderate. Replace the example subreddit name with yours.

~~~
npm.cmd run playtest -- r/YOUR_TEST_SUBREDDIT
~~~

In the subreddit, use the moderator menu to create the PGL Bucharest board. The app creates at most one board per event per subreddit. For a new tournament, add its config and menu entry, then upload the app update.

## Daily Match Discussion

On the tournament board, moderators can select **Create today's match discussion** from the post menu. This opens the existing daily post or creates one when the verified schedule has fixtures for that date. Today's date is based on the tournament's time zone. For PGL Bucharest that's Europe/Bucharest. Sample fixtures are available only in the local preview.

The daily post uses Reddit comments with **New** as the suggested sort. Its match panel lists that date's fixtures and links to the stream and full tournament board. The panel refreshes every 30 seconds while open and picks up results from existing post-match discussions. **Scheduled now** is based on the schedule. Scores appear when the app finds a valid post-match result.

### Import the next matchday from Liquipedia

1. Once the next matchups are announced, open the event's Liquipedia page and save the loaded page as HTML (for example, with SingleFile).
2. From `Devvit-Bounty`, extract the fixtures and copy the JSON output.

   ~~~powershell
   python tools/export_matchday.py "tools/tournaments/PGL Bucharest 2027.html" pgl-bucharest-2027
   ~~~

   The script selects tomorrow in the tournament time zone. Use `--date 2027-01-17` to select a specific date. The export includes confirmed teams and published start times. If there are no confirmed fixtures for that date, try again when the next matchups are listed.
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

Run the parser and state tests with `npm.cmd test`.
