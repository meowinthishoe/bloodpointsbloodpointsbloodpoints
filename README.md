# Bloodpoint Tracker

A Windows app that shows how many bloodpoints you earn in Dead by Daylight per game, day, week and month, and how many games you play.

## Install

1. Download **Bloodpoint-Tracker-Setup-x.y.z.exe** from the [latest release](https://github.com/meowinthishoe/bloodpointsbloodpointsbloodpoints/releases/latest) and run it. The installer isn't code-signed, so Windows may warn you about it: choose **More info**, then **Run anyway**.
2. In the app, press **Open the stats site**, and sign in with your Behaviour account.
3. The app opens Match History for you and imports your last games (about 30). If nothing happens, open **Match History** there yourself. From then on it syncs when it starts and every hour, or when you press **Sync now**. If the site says no platform is linked, press **Link Platforms** there first.

Closing the window keeps the app running next to the clock, where it uses less memory. Right-click its icon to quit. In **Settings** (the sliders at the top) you can have it start with Windows.

The app checks for updates when it starts, each time you open its window, once a day while it runs, and when you press **Check for updates** at the bottom of the window. After an update it shows what changed; see also [CHANGELOG.md](CHANGELOG.md).

## Where the numbers come from

Every number comes from what [stats.deadbydaylight.com](https://stats.deadbydaylight.com/) sends for your account: your match history, and for the Stats tab its statistics. Nothing is estimated, apart from a BP per hour with a "~". These totals include offerings and event bonuses. The one exception is games read from your screen, described below.

- The site only lists your most recent matches (30 at the time of writing). The app saves each one, so your history grows from the first sync onwards. Older matches can't be recovered.
- If you play more matches between syncs than the site lists, the app warns you that some may be missing. Press **Hide** when you've seen it.
- A match with no bloodpoints value shows "–" and is left out of totals. Custom matches are listed but not counted.
- Matches count towards the day they started, in your computer's time zone. Weeks start on Monday.
- BP per hour runs from the end of the previous match to the end of this one. When that isn't known or is an hour or more, such as for your first game of the day, it is an estimate with a "~": how long the match took plus your usual wait as survivor or killer. Insights leaves those games out of BP per hour.

## Reading the scoreboard

The app also reads your score from the end-game scoreboard, so a game shows up as soon as it ends instead of at the next sync. It works without the stats site too. Leave it running, and stay on the scoreboard for about five seconds after each game.

- The scoreboard leaves out offerings (cakes, streamers) and event bonuses. The app works out what you were really paid from how much your bloodpoint balance rose: the balance in the menu or lobby before the match, against the balance after it. Anything else the game pays out at the same moment, such as a finished challenge, is included.
- If it can't measure that, for example because the app was started mid-match, it saves the plain score and marks the game "without bonuses".
- It needs the game in fullscreen or borderless mode at a 16:9 or wider resolution, the default UI scale, and a normal five-player match. If a number is unclear it records nothing.
- It only looks at the Dead by Daylight window. Pictures are never saved, and never sent, unless you let it post your prestiges to Discord. You can turn it off in **Settings**.
- When the same game arrives from the stats site, the site's version replaces the one read from the screen, so it counts once. Open the game to see whether both numbers agreed. Games are paired by score and by when they ended.

You can also add a single game by pasting or choosing a full-screen screenshot of the scoreboard in **Import**.

To remove a game that was read from the scoreboard or pasted, open it and press **Remove this game**. Games from the stats site can't be removed, because the next sync would bring them back. Restoring an older backup brings a removed game back too.

## More than one account

Turn on **Track more than one account** in **Settings**, then press **Add account** and sign in to the stats site with your other Behaviour account. You can have up to 10. This is off by default.

- Each account has a nickname, its own sign-in, and its own games, statistics, balance, goals, challenges and random builds. The other settings, and **Your builds**, are shared.
- Pick the account you play on at the top of the window, or by right-clicking the icon next to the clock. The window, the small window on top of the game and your Discord profile show that account.
- The app syncs every account when it starts, every hour, and when you press **Sync now**, one after the other.
- The app can't see which account the game is signed in to, so what it reads from your screen goes to the one you picked. When the stats site lists that game for another account, with the same score, it moves there. A balance doesn't move.
- An account that turns out to be signed in as one you already track saves nothing. Sign out in its stats window, and sign in with the other account.
- Games that you already synced from two accounts into one before this stay together, because the app can't tell them apart.
- With this on, posts about a session to Discord have the nickname in their title.
- **Remove** signs an account out and forgets its games, after saving them in a file in the backup folder. The first account can't be removed. Turning the option off keeps the others for when you turn it on again.

## Stats

The **Stats** tab shows your escape rate, kill rate and other totals for all time and the last 30 days, with a list of characters and perks.

- These come from the Statistics page of the stats site, which counts every game since September 1, 2020, in all game modes. So they go back further than the games saved in the app.
- The site gives details such as escapes only for each game mode. The app gets them all: **All modes** adds them up, or you can pick one.
- The site counts them once a day. The app gets them during a sync, at most every six hours.
- To get them yourself, press **Match history site** and then **Import statistics into Bloodpoint Tracker** in that window.
- The rate for **saved games** beside them is worked out from the games in the app. A disconnect doesn't count as an escape. The two differ when the app has only some of your games.
- The site only gives its latest numbers, so the app saves them each day to show them **over time**. The line starts 30 days before the first day it saved: that is all-time without the last 30 days. Only the longest chase starts on that first day itself. It is part of the backup.
- **Best survivor** and **Usual place** compare the four scores on the scoreboard, without offerings and bonuses. They need the full details of a game from the stats site.
- After linking a platform, it can take a day before the site has statistics for you.

## Insights, goals and notes

- **Insights** compares characters, maps, offerings, perks, pairs of perks, whole builds, items and killer powers, add-ons, how many you killed, your notes, the killers you faced, the perks used against you, and the time you play. BP per hour divides all bloodpoints by all the time they took, using only games where that time is known. Rows with fewer than 5 games are listed apart, because one lucky game says little.
- Escapes and kills use the result the stats site gives for each player. A result the app doesn't recognise is left out, and the Insights tab names it. Kills need the usual four survivors, and someone who disconnected doesn't count as a kill.
- Type **4K**, **3K** and so on down to **0K** in the search box of the Game tab to find your games as killer with exactly that many kills. Add other words to narrow it down, such as "4k legion". It needs the results from the stats site, which doesn't say how many generators were left.
- **Probably farming** and **Normal games** can be picked in Insights, Stats, the search in the Game tab, Compare and the page of a character. A game counts as farming when you maxed at least 3 of the 4 score categories, and everyone who stayed got at least 3 of theirs to 8,000 or more. A game without all those scores, such as one read from the scoreboard, is in neither. The stats site only counts all games together, so in Stats these numbers come from the saved games.
- Pick a **character** in Insights to compare only the games you played with it.
- Click a **character** in the All tab or in Insights for a page with everything about it: results, best game, and the builds, perks and maps that went best. A killer under **Killers faced** has one too, with the perks it usually brings. Something needs 5 games with a known result before it can be one of your best.
- **Time** in Insights also shows the usual time between games: the scoreboard, menus, queue and lobby together, from the end of one game to the start of the next. Breaks of an hour or more are left out.
- **Goals** to earn an amount can start with bloodpoints you already have, and can have a last day. The app then shows how much you need per day, and compares what you have with earning evenly from the day you set the goal. How many games are left goes by what your last 5 games paid on average.
- The **All** tab shows your streaks. A game without a known result neither adds to a streak nor ends it.
- **Milestones** in the All tab are at 100, 250, 500, 1,000, 2,500 games and so on, in total and per character, and at 1, 2.5, 5, 10 million bloodpoints and so on. They use the numbers of the stats site where those go back further than the saved games.
- **Compare** sets two periods side by side. For this week and this month, the one before it stops at the same day and time.
- **On this day** in the All tab has the games of the same day 1, 3 and 6 months ago, and in earlier years.
- **Spending plan** estimates what it costs to level a character. Bloodwebs are random, so it goes by about 1,350,000 bloodpoints per prestige, which you can change, plus 20,000 for the prestige itself.
- **Random build** picks four perks, a character, an item and add-ons. Good builds take perks from the S and A tiers of the [dbdbuilds.com tier list](https://www.dbdbuilds.com/tiers), OK ones from B, and ass ones from C and D. Complete random picks from every perk in the game. As survivor, a good build also gets one of the best med-kits or toolboxes, with add-ons for more charges or speed. The other kinds can have any item, and a killer any add-ons. Press **I'll play this** to see how the games go in which you used those four perks.
- **Your builds** keeps the builds you like under a name, and shows how you do with each. It counts every saved game with exactly those perks.
- **Challenge** gives you something to try, such as "Kill all four". Take it on and it shows at the top of the window until a game does it, with how many games you tried. You can have one as survivor and one as killer. It needs the details of a game from the stats site. With **Make your own** you pick what to do, the character and the perks yourself. Then only games with that character and those perks count as a try.
- **Goals**, **Compare**, **Spending plan**, **Your builds**, **Random build**, **Challenge** and **Recap picture** are at the bottom of the window. The picture is made on your computer and only goes where you paste or save it.
- **This week in the game** shows the perks in the Shrine of Secrets and the events that are on. It comes from [dbd.tricky.lol](https://dbd.tricky.lol/), a fan site, which the app asks every few hours. Blood Feasts, Blood Hunts and Blood Rushes that it misses come from the [Dead by Daylight Wiki](https://deadbydaylight.wiki.gg/), which only gives the day, so the app counts them from 11 AM in New York, when these events usually start and end. Nothing about you is sent. Turn it off with **Show shrine and events**, and the app stops asking, unless you turned on **Note events** yourself or ticked the event for your Discord profile. Events the site has no name for are left out.
- **Note events** in **Settings** gives games you play during an event its name as a note, also those you already have. A note you take off by hand stays off. Turning the setting off takes all of them off again.
- Open a game to give it a **note**. The search box in the Game tab finds notes too. Separate several with commas to compare each of them in Insights. The button beside it puts the note on every game of that session.
- **Balance** shows the bloodpoints the scoreboard reader sees in the game's menus. It misses what happens while the app is closed.
- A session is over 30 minutes after its last game. In **Settings** you can make that 15 minutes or an hour, for everything in the app that is about sessions. A match that starts before then still belongs to the session. **Last session** at the top shows the latest one. You can turn on a message about it in **Settings**, which needs scoreboard reading.

## Rift Pass

Turn on **Track my Rift Pass** in **Settings**, and type the tier that the game shows in the ring at the top left of the Rift Pass screen. Press **+** each time you get one.

To have it read instead, also turn on **Read my Rift Pass tier off the game**. Then open the Rift Pass in the game and stay there for a few seconds. This needs scoreboard reading, works in any language, and only looks at the Dead by Daylight window. You can still type it.

- The game shows the tier you are working on, so at tier 36 you have 35. After tier 100 it shows ∞, and you have them all.
- The main pass is tier 1 to 70, and the deep pass 71 to 100. For both you see how many tiers are left, and how many a day that is until the pass ends.
- Which pass is open and when it ends comes from the [Dead by Daylight Wiki](https://deadbydaylight.wiki.gg/), which the app asks once a day while this is on. Nothing about you is sent. The wiki only gives the day, so the app counts to 11 AM in New York, when a pass usually ends.
- When a new pass starts, your tier starts over.
- With more than one account, each has its own tier.
- It also works before the app has any games, and so do goals.

## What perks and add-ons do

Point at a perk, item, killer power, add-on or offering to read what it does. The text comes from the [Dead by Daylight Wiki](https://deadbydaylight.wiki.gg/). The app asks for one name at a time, when you point at it, and keeps the answer for a week in `%APPDATA%\bloodpoint-tracker\wiki.json`. When the wiki can't be reached, refuses to answer or has no text, the one of [dbd.tricky.lol](https://dbd.tricky.lol/), a fan site, shows instead. **Random build** gets its lists of perks, characters, items and add-ons there too, and a perk without a picture on the stats site gets the one of the wiki. Long texts are shortened, and quotes are left out.

Some perks got a new name in the game: Decisive Strike became Will to Live. The app shows the new names, or the old ones with **Use old perk names** in **Settings**, and finds a perk by both. A backup keeps the names the stats site sent.

## On top of the game

In **Settings** you can turn on a small window over a corner of the game, with today's bloodpoints, your session, your goals and your last game. You pick the lines; BP per hour this session and your balance are there too. Clicks and keys go through it to the game. It shows while Dead by Daylight is open, also when you switch to another window. It needs scoreboard reading, and can't show over exclusive fullscreen.

The **note hotkey** in **Settings** is off by default. It puts a note, such as "with friends", on every game of the session you're playing, also those still to come. Press it again to take the note off. The app only has the key while the game is open.

## On Discord

These are off until you turn them on in **Settings**, and need scoreboard reading.

**Show it on my Discord profile** shows what you're doing while the game is open. You pick what it shows, and whether the picture is the logo of the game or of this app.

- Where you are follows from the bloodpoint balance, which is on screen in the menus and the lobby but not during a match. So the menus count as the lobby, the first 90 seconds without a balance count as loading, and after that you're in a match. A screen without the balance, such as the game's settings, can look like loading or a match.
- The number of the game goes with the bloodpoints next to it: beside "BP today" it counts today's games, otherwise those of the session. When the session is over, it starts at game 1 again.
- If the app starts during a match, it doesn't say where you are until it has seen the lobby or the scoreboard.
- The time counts from when the app first saw the game open. If you untick it, the timer shows how long you've been in the lobby or in this match, because Discord always shows one.
- Discord cuts off long lines, so what doesn't fit takes turns, 30 seconds each.
- Escapes and streaks come from the stats site, because the scoreboard doesn't say who escaped. With one of them ticked, the app also syncs a minute after each game, and once more five minutes later if the game wasn't there yet. Escaping is a win as survivor, 3 or 4 kills one as killer. A streak of 0 isn't shown, and a game without a known result doesn't change it.
- The app can't see your group, so you pick its size yourself. It goes back to "Just me" when you stop playing.
- With the group size ticked, "In a Group (1 of 4)" has the second line and the rest goes on the first, always after where you are. Tick the map too, and untick how long you've been playing, for the look of the game's own status.
- The map is read from its name at the bottom left when a match starts, so the game has to be in English. The app only looks for it while this and the Discord profile are both on, for up to three minutes after the lobby. If the app misses it, there is no map that match. Pictures of maps come from your games on the stats site. A map you haven't played shows the logo instead.
- It goes to the Discord app on this computer, which shows it to others as it does for any game. Discord loads the pictures itself.

**Post my stats to Discord after each session** sends a message to a webhook of your own when a session is over: 15 minutes, 30 minutes or an hour after its last game, as you chose with **A session is over after**. It doesn't matter whether the game is still open.

- To get a link, open the settings of a channel in a server of your own: **Integrations**, **Webhooks**, **New Webhook**, **Copy Webhook URL**.
- Anyone with that link can post in the channel. The app keeps it in `%APPDATA%\bloodpoint-tracker\webhook.json`, and never puts it in a backup.
- **Settings** shows when your session will be posted. First the app gets your last games from the stats site, so it can take a few minutes longer.
- If you turn off the computer sooner, or are offline, the message comes later. A session you played while the app was off gets no message.
- "Played for" runs from the start of the first match to the end of the last. It is left out when the app didn't see that match start and the stats site doesn't have it yet.

**Post a screenshot of each prestige to Discord** posts a picture of the game when a character reaches a new prestige, from 1 to 100. It has a webhook link of its own, so it can go to another channel.

- The app notices the crest that shows in the middle of the bloodweb. While the bloodweb is open it looks two or three times a second.
- If it misses the crest after **Spend bloodpoints**, it posts the page that shows once you press OK, with the new prestige beside the name.
- If a prestige is missed, open **Status** at the bottom of the window soon after it and type what happened under **Report a problem**. **Copy report** copies a log of what you did in the app and what it saw, such as at the bloodweb, without pictures, names, links or scores. It is kept in `%APPDATA%\bloodpoint-tracker\log.txt`.
- **Send report** sends it to the maker of the app, through www.ibemeowing.xyz: what you typed, the version of the app and Windows, a line about your settings and screen, and the last 20 minutes of that log, or 10 or 5 when that is too much for one message. It is only there after you turn on **Send bug reports** in **Settings**, which is off by default, and nothing is sent until you press it.
- The picture is the whole game window, with all that is on it, such as the chat. **Post a test** posts what the game shows at that moment.
- With the picture it says who it was, such as "Vee Boonyasak is now Prestige 63". **Character name** and **Prestige level** turn off either part.
- The name is read above "BLOODWEB LEVEL 1", where a splash of blood can cover its first letters. The app then takes the character that fits best, so once in a while it can be wrong, and it leaves the name out when it can't tell. It knows the names from your games and from the list of characters on the [Dead by Daylight Wiki](https://deadbydaylight.wiki.gg/), and those of outfits that are someone else, such as 2B, from a list of its own. For those it says the name the game shows, not whose outfit it is.
- It isn't saved on your computer. If Discord can't be reached, the app tries again later, until you quit it.

## Importing without signing in to the app

Press **Import** and paste your games from your normal browser, where you're signed in to the stats site:

- **With the [DBD Detailed Match History](https://greasyfork.org/en/scripts/562996-dbd-detailed-match-history) script installed:** open Match History, press Ctrl+A then Ctrl+C, and paste. This includes your bloodpoints, category scores, map and match length, but not characters or loadouts. The script shows a missing value as 0, so a pasted 0 is saved as unknown. Copy on the same computer, or one set to the same time zone.
- **Without it, or for full details:** open Match History, press F12, choose **Console**, run the line the Import window shows you, and paste. It copies only your match history.

Games you already have aren't counted twice, and syncing later fills in the details of pasted games.

## Your data

The app loads character, perk and map pictures from the stats site's picture server. Your matches are stored only on your computer, in `%APPDATA%\bloodpoint-tracker\matches.json`. Your balance is kept beside them in `balances.json`, and the stats site's statistics in `statistics.json`. The app never sees your password; you type it into the official site. Accounts you add have the same files in `%APPDATA%\bloodpoint-tracker\accounts`, in a folder with their number.

The stats site forgets older games, so your computer has the only full copy. That is why the app backs it up by itself:

- It saves one file per day you play to `Documents\Bloodpoint Tracker`, and updates that day's file every hour if something changed.
- It keeps the last 10, and one per month for a year. It never touches other files in that folder.
- An account you added has its own folder in there, such as `Account 2`.
- Choose the folder in **Settings**. A folder that OneDrive, Google Drive or Dropbox syncs also protects you against a broken disk; the app itself never uploads anything.
- If the newest backup has more games than the app, for example after reinstalling Windows, the app offers to restore it, and makes no new backups until you do.

You can also press **Export** at the bottom of the window to save a backup, and choose that file in **Import** to bring the games back, on this computer or another. Games you already have aren't counted twice. **Export** can also save a spreadsheet (CSV) with one line per game, including perks, add-ons and the killer you faced.

## Credits

The Dead by Daylight logo is Behaviour Interactive's. The app only shows it on your Discord profile.

Descriptions of perks, items, powers, add-ons and offerings are by the contributors of the [Dead by Daylight Wiki](https://deadbydaylight.wiki.gg/), under [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/), shortened by the app.

Perk tiers are by [dbdbuilds.com](https://www.dbdbuilds.com/tiers). The app reads that page once a week when you use **Random build**.

The Shrine of Secrets, events and spare descriptions come from [dbd.tricky.lol](https://dbd.tricky.lol/).

Match details follow [DBD Detailed Match History](https://greasyfork.org/en/scripts/562996-dbd-detailed-match-history) by Snoggles (MIT), which also runs inside the app's stats window. This is an unofficial fan project, not affiliated with Behaviour Interactive.

## Development

```bash
npm install
npm start
npm test
```

To release a new version, add an entry to `CHANGELOG.md` and raise `version` in `package.json` on the default branch. The [release workflow](.github/workflows/release.yml) builds the installer, tests installing and updating on Windows, and publishes it.
