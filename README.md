# Bloodpoint Tracker

A Windows app that shows how many bloodpoints you earn in Dead by Daylight per game, day, week and month, and how many games you play.

## Install

1. Download **Bloodpoint-Tracker-Setup-x.y.z.exe** from the [latest release](https://github.com/meowinthishoe/bloodpointsbloodpointsbloodpoints/releases/latest) and run it. The installer isn't code-signed, so Windows may warn you about it: choose **More info**, then **Run anyway**.
2. In the app, press **Open the stats site**, and sign in with your Behaviour account.
3. The app opens Match History for you and imports your last games (about 30). If nothing happens, open **Match History** there yourself. From then on it syncs when it starts and every 15 minutes while open, or when you press **Sync now**.

To update, use the button at the bottom of the window. The app also checks for updates when it starts.

## Where the numbers come from

Every number comes from the match history that [stats.deadbydaylight.com](https://stats.deadbydaylight.com/) sends for your account. Nothing is estimated.

- The site only lists your most recent matches (30 at the time of writing). The app saves each one, so your history grows from the first sync onwards. Older matches can't be recovered.
- If you play more matches between syncs than the site lists, the app warns you that some may be missing.
- A match with no bloodpoints value shows "–" and is left out of totals. Custom matches are listed but not counted.
- Matches count towards the day they started, in your computer's time zone. Weeks start on Monday.
- BP per hour runs from the end of the previous match to the end of this one, and only shows when that is under an hour.

## Importing without signing in to the app

Press **Import** and paste your games from your normal browser, where you're signed in to the stats site:

- **With the [DBD Detailed Match History](https://greasyfork.org/en/scripts/562996-dbd-detailed-match-history) script installed:** open Match History, press Ctrl+A then Ctrl+C, and paste. This includes your bloodpoints, category scores, map and match length, but not characters or loadouts. The script shows a missing value as 0, so a pasted 0 is saved as unknown. Copy on the same computer, or one set to the same time zone.
- **Without it, or for full details:** open Match History, press F12, choose **Console**, run the line the Import window shows you, and paste. It copies only your match history.

Games you already have aren't counted twice, and syncing later fills in the details of pasted games.

## Your data

Your matches are stored only on your computer, in `%APPDATA%\bloodpoint-tracker\matches.json`. The app never sees your password; you type it into the official site.

## Credits

Match details follow [DBD Detailed Match History](https://greasyfork.org/en/scripts/562996-dbd-detailed-match-history) by Snoggles (MIT), which also runs inside the app's stats window. This is an unofficial fan project, not affiliated with Behaviour Interactive.

## Development

```bash
npm install
npm start
npm test
```

To release a new version, raise `version` in `package.json` on the default branch. The [release workflow](.github/workflows/release.yml) builds the installer, tests installing and updating on Windows, and publishes it.
