# Tournament lifecycle guide

Use one Reddit megathread for the entire tournament. Readers can switch dates, check results, browse rosters and follow links to individual discussions. The same board stays in place as new matchups are announced.

> **Before using this on Reddit**  
> Install a build that includes **Manage tournament board**. The workflow has been tested locally with simulated Reddit and Redis services. Verify the actual forms and paste limits in [r/match_board_dev](https://sh.reddit.com/r/match_board_dev/) before using it in a live subreddit. Preparing files and running the local preview do not publish anything.

## Quick start

On first use, install the dependencies described in [setup](#1-prepare-the-tournament). Save the full Liquipedia page as a SingleFile HTML file in `tools/tournaments/`. From `Devvit-Bounty`, run this command in PowerShell.

~~~powershell
npm.cmd run tournament
~~~

Choose the page by number. For a new event, enter the venue's IANA time zone once, such as `Europe/Malta`. For an existing event, choose an action.

| Action | What happens |
|---|---|
| Prepare tournament update | Refreshes the guide and assets, preserves existing fixtures, and writes a tournament export. Paste it into **Manage tournament board**. |
| Export one matchday | Lists dates with confirmed pairings in that page. Choose one, check the teams, then paste the JSON into **Import matchday fixtures** on the board. This replaces that day's list. |
| Preview saved board | Starts the local preview using the saved configuration and prints a link to the selected event. Use Ctrl+C to stop it. |

Windows users can copy the export to the clipboard when prompted. Files are saved in `tools/exports/` either way. A full preparation also offers to start the preview. No action in this menu posts to Reddit.

The sections below cover setup, direct commands for scripting and the Reddit workflow.

## Which action do I need?

| Task | Local tool | Reddit action |
|---|---|---|
| Start a tournament | `prepare_event.py` | Subreddit menu → **Manage tournament board** |
| Refresh rosters, talent, venue or format | `prepare_event.py` | Paste the new `MB1.` export into **Manage tournament board** |
| Add matchups or correct times for one day | `export_matchday.py` | Board post menu → **Import matchday fixtures** |
| Open an existing board | None | **Manage tournament board** → select the saved event |
| Preview a tournament | `npm.cmd run preview` | None |
| Add missing images | `import_logos.py` for logos or `prepare_event.py` for flags | Install a build containing the new assets |

## 1. Prepare the tournament

Run all commands in PowerShell from the `Devvit-Bounty` folder. Install Python 3.10+ and Node.js 24.18 or newer. Run these commands once to install the dependencies.

~~~powershell
npm.cmd ci
python -m pip install -r tools/requirements.txt
~~~

Open the full Liquipedia Counter-Strike tournament page. Wait for the participants and schedule to load, then use SingleFile to save a self-contained HTML copy under `tools/tournaments/`.

For a new tournament, supply its IANA time zone once. This example uses BLAST Bounty Season 1 2027 in Malta.

~~~powershell
python tools/prepare_event.py "tools/tournaments/BLAST Bounty Season 1 2027.html" --timezone Europe/Malta
~~~

The tool reads the available details, format, teams, players, coaches, talent, flags, logos and confirmed fixtures. The local preview discovers prepared events on startup. Reddit adds each event to the picker when you import it. A named pairing with a date but no start time appears as **TBA**. Unannounced opponents are skipped.

| Generated file | What to do with it |
|---|---|
| `events/blast-bounty-season-1-2027.json` | Keep this local configuration for previews and future updates. The filename without `.json` is the event ID. |
| `tools/exports/blast-bounty-season-1-2027.txt` | Copy the complete line beginning with `MB1.` into Reddit. It excludes local sample fixtures and image files. |

Keep the event ID, title, source URL and time zone stable. Use the filenames printed by the tool when preparing a different tournament.

## 2. Check the local preview

~~~powershell
npm.cmd run preview
~~~

Open the URL printed by the preparation tool. For this example, use [the BLAST preview](http://127.0.0.1:4173/?event=blast-bounty-season-1-2027). If you set `BOUNTY_PREVIEW_PORT`, substitute that port. Restart the preview after refreshing an event.

- **Matches** — Check date navigation, local and UTC times, logos, and the full schedule under **View all**. Dates follow the venue time zone even when the reader changes the displayed time.
- **Overview** — Check the venue, dates, prize pool, format, coverage links and announced talent.
- **Teams** — Open several teams and verify the players, coaches and flags.

The local preview reads files on your computer. It does not show changes made only in Reddit's Redis store. Check those on the Reddit board itself.

## 3. Create the megathread

After a successful preparation, copy the export from the text file or run the following command.

~~~powershell
Get-Content -Raw "tools/exports/blast-bounty-season-1-2027.txt" | Set-Clipboard
~~~

1. Open the target subreddit's moderator menu and choose **Manage tournament board**.
2. Leave **Choose a saved tournament** blank. Paste the entire export into **Or paste a tournament export**.
3. Choose **Save and open**. This creates a Reddit post if the tournament has no board in that subreddit. Otherwise, it updates and opens the existing post.
4. Check the post title and all three tabs. Pin the post and apply flair as appropriate.

To reopen an existing board without changing it, choose the saved tournament and leave the export field empty. The first time you select a saved event without a board, this action creates its post.

## 4. Add the next matchday or correct a time

Save a fresh copy of the **full** tournament page once the next pairings are announced. Each matchday import replaces the fixture list for that date. A partial page could leave matches out.

To export tomorrow's fixtures in the tournament time zone, run the following command.

~~~powershell
python tools/export_matchday.py "tools/tournaments/BLAST Bounty Season 1 2027.html" blast-bounty-season-1-2027
~~~

To target a particular date and copy the result, use `--date`. Replace the example date with a day that has confirmed fixtures.

~~~powershell
$fixtures = python tools/export_matchday.py "tools/tournaments/BLAST Bounty Season 1 2027.html" blast-bounty-season-1-2027 --date 2027-01-16
if ($LASTEXITCODE -eq 0) {
    $fixtures
    $fixtures | Set-Clipboard
}
~~~

1. Check the printed event ID, date and pairings. If the command reports no confirmed matchups, stop. The clipboard may still contain an older export.
2. Open the **tournament post** menu and select **Import matchday fixtures**.
3. Paste the matchday JSON. **Leave “Create or open the discussion for this date” unchecked** to keep one megathread.
4. Choose **Save fixtures**. Check that date on the board after its next refresh, normally within 30 seconds.

Repeat for corrections. A separate matchday import takes priority over the full tournament schedule for that date. No new app build is needed.

## 5. Check results and discussion links

The app listens for new and edited Reddit posts in the subreddit. A recognized match discussion can add a link. A post-match discussion with a matching title, valid score table and HLTV match URL can supply the final score.

Example title

> Team Spirit vs. Team Vitality / BLAST Bounty Season 1 2027 / Post-Match Discussion

If a score is missing, check the tournament name, team names, match ID and table against the [match thread example](DEVELOPMENT.md#match-thread-integration). Older submissions are not automatically backfilled. **Scheduled now** is based on the clock and does not confirm live play.

## 6. Refresh the tournament guide

For roster changes, newly announced talent or updated tournament details, save a new HTML snapshot and rerun preparation without the time zone.

~~~powershell
python tools/prepare_event.py "tools/tournaments/BLAST Bounty Season 1 2027.html"
~~~

Preview the changes, then repeat [the tournament import](#3-create-the-megathread) with the newly generated text file. The same post keeps its comments, votes and discussion references. Each subreddit's imported data takes precedence over the bundled version.

**Schedule precautions**

- Local preparation preserves a populated schedule by default. Use `--replace-schedule` only when the saved page contains the full replacement schedule. This can replace manually assigned match IDs.
- On Reddit, a nonempty full export replaces the underlying tournament schedule. An empty one preserves the previous schedule. Separately imported matchdays continue to take priority.
- For a correction to one day, use [the matchday workflow](#4-add-the-next-matchday-or-correct-a-time).

## 7. Finish and reuse

After the Grand Final, verify the result and discussion link, then unpin the megathread when appropriate. There is no separate completion action. After the event ends, the board opens on the latest populated date. Earlier dates and comments remain accessible.

For the next event, return to step 1 with its own page and time zone. Keep the previous event files. Each tournament has an independent board and schedule, so overlapping events can run in the same subreddit.

## First test in the development subreddit

The saved PGL Masters Bucharest 2026 page is a useful rehearsal because it has eight opening-day pairings, including three without published times.

~~~powershell
python tools/prepare_event.py "tools/tournaments/PGL Masters Bucharest 2026.html"
python tools/export_matchday.py "tools/tournaments/PGL Masters Bucharest 2026.html" pgl-masters-bucharest-2026 --date 2026-10-24
~~~

In [r/match_board_dev](https://sh.reddit.com/r/match_board_dev/), import the tournament text file, then the October 24 matchday JSON. Import the tournament text again. Confirm the URL is unchanged, the eight fixtures remain available in Expanded Mode, and no extra post was created.

## Limits to remember

- A fresh HTML snapshot is needed when the source changes. The app does not fetch new tournament pages automatically.
- The importer accepts up to 32,768 characters and 128 KiB of decompressed data. Reddit clients may impose smaller limits. For a large schedule, use separate matchday imports.
- New tournaments, guides and schedules can be imported without deploying again once the importer is installed. New image assets and UI changes still need a build. Names remain visible if an image is missing.
