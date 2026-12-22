# Bloodpoint Tracker

A Windows app that shows how many bloodpoints you earn in Dead by Daylight per game, day, week and month, and how many games you play.

## Install

1. Download **Bloodpoint-Tracker-Setup-x.y.z.exe** from the [latest release](https://github.com/meowinthishoe/bloodpointsbloodpointsbloodpoints/releases/latest) and run it. The installer isn't code-signed, so Windows may warn you about it: choose **More info**, then **Run anyway**.
2. In the app, press **Open the stats site**, sign in with your Behaviour account and open **Match History**.
3. Your last games (about 30) appear in the app. From then on it syncs when it starts and every 15 minutes while open, or when you press **Sync now**.

To update, use the button at the bottom of the window. The app also checks for updates when it starts.

## Where the numbers come from

Every number comes from the match history that [stats.deadbydaylight.com](https://stats.deadbydaylight.com/) sends for your account. Nothing is estimated.

- The site only lists your most recent matches (30 at the time of writing). The app saves each one, so your history grows from the first sync onwards. Older matches can't be recovered.
- If you play more matches between syncs than the site lists, the app warns you that some may be missing.
- A match with no bloodpoints value shows "–" and is left out of totals. Custom matches are listed but not counted.
- Matches count towards the day they started, in your computer's time zone. Weeks start on Monday.
- BP per hour runs from the end of the previous match to the end of this one, and only shows when that is under an hour.

## Importing a file

If signing in inside the app doesn't work, you can use your normal browser instead. Sign in on the stats site, open the developer tools (F12) and pick the **Network** tab, then open **Match History**. Click the request that starts with `bhvr?lang=`, copy everything in its **Response** tab into a text file, and choose that file with **Import file**. Games you already have aren't counted twice.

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
