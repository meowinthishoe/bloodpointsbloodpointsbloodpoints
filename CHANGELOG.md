# Changelog

## 1.32.0
- You can set goals and track your Rift Pass on an account without any games yet, such as one you just added and didn't sign in to. Both are now on the "No games saved yet" screen, which has a button for each.

## 1.31.3
- Fixed: a prestige with an outfit that has a name of its own, such as 2B for Feng Min, was posted without a name. It now says "2B is now Prestige 13". The app knows about 50 of these names, such as Claire Redfield, Alucard and Geralt of Rivia.

## 1.31.2
- Prestiges should be missed even less often. In the lobby and the menus, the app now looks at the game every second or so instead of every 3, so it is on time when you go to the bloodweb. Only while posting prestiges is on, and never in a match.
- A missed prestige is now also noticed when the app didn't see what you got for your levels.

## 1.31.1
- Fixed: a prestige could still be missed when its crest was, such as when you open the bloodweb and buy levels right away. The app now also notices it when you open "Spend bloodpoints" again before it had a good look at the page, and when it didn't see you buy the levels.
- Fixed: the app often couldn't read the prestige beside the character's name, which it needs for that.
- Bug reports go further back: they no longer fill up with how long each look at the bloodweb took.

## 1.31.0
- You can track your Rift Pass. Turn on "Track my Rift Pass" in Settings and type the tier that the game shows. It shows how far you are in the main pass (tier 70) and the deep pass (tier 100), and how many tiers a day you need for each.
- Or let the app read it: turn on "Read my Rift Pass tier off the game", and open the Rift Pass in the game for a few seconds. It works in any language, and knows the ∞ after tier 100.
- It counts down to the end of the pass. The dates come from the Dead by Daylight Wiki, so the next pass shows up by itself, and your tier starts over with it.
- The small window on top of the game can show your tier and the time left too. Tick "Rift Pass" under that setting.

## 1.30.0
- You can track up to 10 accounts. Turn on "Track more than one account" in Settings and press "Add account" to sign in to the next one. It is off by default, and what you have now stays as your first account.
- Each account has a nickname, its own sign-in to the stats site, and its own games, statistics, balance, goals and backups. The app syncs all of them, one after the other.
- Pick the account you play on at the top of the window, or by right-clicking the app's icon. Games read from the scoreboard go to that one. When the stats site shows that a game was from another account, it moves there by itself.

## 1.29.0
- Every game with bloodpoints now has a BP per hour. The first game after a break showed "–"; it now shows an estimate with a "~", such as "~1,600,000": how long the game took plus your usual wait as survivor or killer. Insights still uses only games where the time is known.
- Games read from the scoreboard now have a BP per hour too, before the stats site has them.

## 1.28.0
- Search your games as killer by kills: type 4K, 3K, 2K, 1K or 0K in the search box of the Game tab. It goes together with other words, such as "4k legion".
- New "Kills" in Insights: how often you got each number of kills, and what those games paid. Click a row to see the games.

## 1.27.0
- You can send a bug report from Status at the bottom of the window: type what went wrong and press "Send report". This is off until you turn on "Send bug reports" in Settings. While it is off you can still copy the report.
- The report says what happened in the last 20 minutes: what you did in the app, whether you were in the lobby or a match, and what the app saw at the bloodweb. When that is too much for one message, it is the last 10 or 5.

## 1.26.0
- Prestiges should be missed far less often. When Windows gave the app no picture of the game for a moment, it waited 3 to 15 seconds, while the crest shows for little more than one. At the bloodweb it now tries again right away.
- When the crest is missed all the same after "Spend bloodpoints", the app now notices the new prestige beside the character's name once you press OK, and posts that page.
- "Report a problem" in Status copies what the app saw at the bloodweb, to find out why something was missed. It has no pictures, names or links, and stays on your computer until you paste it somewhere.

## 1.25.0
- The screenshot of a new prestige now comes with the name of the character, such as "Vee Boonyasak is now Prestige 63". In Settings you can turn the character name and the prestige level on and off, each on its own.
- Fixed: Bill Overbeck and Jeff Johansen were missing from Random build when you had no games with them.

## 1.24.0
- You choose when a session is over: 15 minutes, 30 minutes or an hour after its last game, with "A session is over after" in Settings. It starts at 30 minutes; before, it was always an hour.
- The post to Discord and the Windows message about a session now come at that moment, also while the game is still open. Before, they came 5 minutes after you closed the game, so opening it again could split one session in two posts while your profile still counted on.
- "Played for" in the post now runs from the start of your first match to the end of the last, so without the time you only had the game open.
- Fixed: your Discord profile could show the game number of the session next to the bloodpoints of the whole day, such as "Lobby, game 7 · 4,213,546 BP today" when it was your 13th game today. The number now counts today's games beside "BP today", and the session's games beside "BP this session".
- Fixed: a match that started before a session was over, but ended later than that, could make the app start counting a new session during it.

## 1.23.0
- Settings now says when your session will be posted to Discord, under "Post my stats to Discord after each session". After you close the game it shows the time, such as "Your session posts at about 11:52 PM".
- Fixed: the message about a session could get lost when the computer went off just before it was posted. It now comes the next time the app starts.

## 1.22.2
- Prestiges should be missed less often. Right after you buy levels, the app now looks as fast as it can until the crest shows, and doesn't read your balance in between.
- Fixed: in a lobby, the names of other players could hide what the app uses to notice that the bloodweb is open. It now also goes by the arrow beside the bloodweb's button.
- Status at the bottom of the window shows how often the app looked at the bloodweb, and which prestige it saw last.

## 1.22.1
- With the group size on, your Discord profile now always says where you are, such as "Lobby, game 12 · 1,441,500 BP this session". Before, that took turns with your bloodpoints when they didn't fit on one line.

## 1.22.0
- Your Discord profile can look like the game's own status: tick "Group size" and "Picture of the map you're on" in Settings. It then says "In a Group (1 of 4)", and shows the map as its picture during a match.
- The app reads the name of the map when a match starts, so the game has to be in English. A map you have no game on yet from the stats site shows the logo, with its name when you point at it.
- "Party" is now "Group size". Once ticked it stays on, and starts at "Just me" each time you play. If you showed your party before, tick it again.
- Your Discord profile no longer cuts off its line when you tick a lot: what doesn't fit takes turns, 30 seconds each.
- It changes sooner when you go from the lobby to a match or the scoreboard.
- Fixed: without "How long you've been playing", the timer on your profile started over all the time. It now shows how long you've been in the lobby or the match.

## 1.21.1
- Fixed: a prestige could be missed when you bought its levels with "Spend bloodpoints". While that window was open, the app looked too seldom to catch the crest, which shows for little more than a second.

## 1.21.0
- The app can take a screenshot each time you prestige a character, and post it to Discord by itself. Turn on "Post a screenshot of each prestige to Discord" in Settings and paste a webhook link. It has a link of its own, so your prestiges can go to another channel than your sessions. It works for prestige 1 to 100.

## 1.20.0
- New on your Discord profile, to tick in Settings: how many escaped last game, your escape streak, and your killer wins in a row. A killer win is 3 or 4 kills. A streak of 0 is not shown.
- These need the stats site, because the scoreboard doesn't say who escaped. With one of them ticked, the app also syncs a minute after each game, and again five minutes later if the site didn't have the game yet.
- You can show your party size too. The app can't see it, so pick it in Settings or by right-clicking the icon next to the clock. It resets when you stop playing.
- Settings is easier to leave: the X at the top stays in view while you scroll, and clicking beside the window closes it too. It also opens at the top.

## 1.19.1
- The Discord profile has an application of its own at Discord, and shows the Dead by Daylight logo. To go back to the icon of this app, change Picture under "Show it on my Discord profile" in Settings.

## 1.19.0
- Your Discord profile can show what you're doing in Dead by Daylight: in the lobby, loading or in a match, which game of the session you're on, your bloodpoints this session and how long you've been playing. Turn on "Show it on my Discord profile" in Settings, and tick what it shows. You can add BP per hour, today's bloodpoints, your last game, your goal, a picture of who you last played and the event that is on.
- The app can post your stats to Discord after each session: how long you played, games, bloodpoints, BP per hour, best game, and escapes and kills when the stats site gave them. Turn on "Post my stats to Discord after each session" in Settings and paste a webhook link of your own.
- The end of a session is also noticed when you turn off the computer right after playing: its message then comes the next time the app starts.

## 1.18.0
- You can choose between the old and new names of perks, such as Decisive Strike or Will to Live: turn "Use old perk names" on or off in Settings. It changes them everywhere in the app, and you can find a perk by both. Until now you got a mix of the two. Games from before and after a perk was renamed now count together.
- Fixed: some perks had names like "save_the_best_for_last".
- New filter for games where you were probably farming, or only your normal games: in Insights, Stats, the search in the Game tab, Compare and the page of a character. A game counts as farming when you maxed at least 3 of the 4 score categories, and everyone who stayed got at least 3 of theirs to 8,000 or more.

## 1.17.0
- A goal can start with bloodpoints you already have: press Goals and fill in "How many of those you already have". So you can add back a goal you cleared without losing your progress.
- Changing the amount of a goal no longer starts it over. To start over, empty the box with what you already have.

## 1.16.1
- Fixed: the Blood Feast that is on now (3x bloodpoints, December 22 to January 5) was missing in "This week in the game" and in the event notes. The fan site the app asks doesn't list it, so the app now also looks at the wiki for Blood Feasts, Blood Hunts and Blood Rushes. Games you already played during it get the note too.

## 1.16.0
- New "Your builds" at the bottom of the window: save a build under a name, such as "chill gens", and see your games, results and bloodpoints with it. Games from before you saved it count too. You can also open a game and press "Save these perks as your build".
- Click a character in the All tab or in Insights to see everything about it on one page: how often you escape or how many you kill, your best game, and your best builds, perks and maps.
- Killers you face have a page too: how often you escape them, which of your perks and maps went best, and the perks they usually bring. Click one under "Killers faced" in Insights.
- Challenge has a "Make your own" button: pick what to do, who to play and which perks, such as "Escape as Dwight Fairfield with no perks". Only games that fit count as a try.
- Insights has "Perk pairs": which two perks work best together for you.
- Games you play during an event, such as BLOODHUNT!, get its name as a note, also the games you already have. So you can find them and compare them in Insights. If you turned off "Show shrine and events", this is off too. Turn it on or off with "Note events" in Settings: turning it off takes these notes off again.

## 1.15.1
- Fixed: opening the app while an update was still being installed could show "A JavaScript error occurred in the main process". The app now waits until its files are there, and then starts by itself.

## 1.15.0
- Fixed: a game read from the scoreboard could get the bloodpoints of the game before it. That happened when you left the scoreboard before the app had read your new balance. Such a game now waits for the new balance, or is marked "without bonuses".
- Fixed: pressing Last game, or a row in Insights, could show the wrong games or "No games match" when something was still in the search box. The search is now cleared first.
- Fixed: without numbers from the stats site, the Stats tab stopped halfway and didn't say what to do to get them.
- Fixed: saving could fail when a virus scanner or backup program held the file for a moment. The app now tries again, and a power cut right after saving can no longer leave an empty file.
- Fixed: turning off "Show shrine and events" while they were loading could show them anyway.
- You can remove a game that was read from the scoreboard or pasted, such as a wrong screenshot: open the game and press Remove this game. Games from the stats site stay, because the next sync would bring them back.
- The message that games may be missing has a Hide button.
- The spreadsheet from Export also has the killer you faced, kills, perks, offering, item or power, and add-ons.
- Random build tries again to get the tier list and characters when you reopen it, if they could not be loaded the first time.

## 1.14.1
- Self-Preservation shows what it does. The wiki refuses to answer the app about some names, which gave "The wiki can't be reached right now". For those, and when the wiki is down, you now get the text of dbd.tricky.lol. That goes for perks, items, add-ons and offerings.
- Decisive Strike shows what it does, not just "Identical to Will to Live". Its name has a space again too.

## 1.14.0
- New "This week in the game" on the main window: the four perks in the Shrine of Secrets and until when, and the events that are on. Point at a perk to read what it does. Turn it off with "Show shrine and events". It comes from dbd.tricky.lol, a fan site.

## 1.13.0
- A good random build for survivor now brings one of the best items: a Ranger or Emergency Med-Kit, or a Commodious or Engineer's Toolbox. The add-ons give more charges or make it faster.
- Challenges are their own thing now, no longer part of Random build. Press Challenge at the bottom of the window and take one on: it stays at the top until you do it, and the app counts how many games it took.

## 1.12.0
- Random build can now be good, OK, ass or completely random. Good picks perks from the S and A tiers of dbdbuilds.com, OK from B, and ass from C and D. Each perk shows its tier.
- Random build also picks a character, an item, add-ons that fit and a challenge, such as "Kill all four". Click one to swap only that. Your list of random builds shows when you did the challenge.
- Insights can look at one character: pick The Nurse to see which perks, add-ons and maps do best for you with that killer.
- The Time part of Insights shows how long you usually wait between games, as survivor and killer and by time of day.
- New Spending plan at the bottom of the window: about how many bloodpoints and games it takes to get a character to a prestige and level. It can become a goal.
- The All tab shows what you played on this day 1, 3 and 6 months ago, and in earlier years.
- The small window on top of the game shows your session too, and you pick its lines in Settings. New ones are BP per hour this session and your balance.
- New note hotkey in Settings, turned off by default: press it while you play to put a note such as "with friends" on the whole session, and again to take it off.

## 1.11.2
- "Reading the scoreboard while you play" at the top of the window now only shows while Dead by Daylight is open. Before, it was there whenever scoreboard reading was turned on, even though the app only reads the game's window.

## 1.11.1
- Every perk has a picture now, also one that nobody had in your saved games. Those come from the Dead by Daylight Wiki (wiki.gg).
- Random build no longer offers three perks twice under two names, such as Friends 'til the End, which is identical to One-Track Mind.
- Pointing at a perk with two names shows what it does, not just which perk it is identical to.
- The line over time in the Stats tab is there straight away: it starts with your numbers from 30 days ago, which follow from what the stats site counts for all time and for the last 30 days.

## 1.11.0
- How many games are left, for a goal or until your bloodpoints are full, now goes by your last 5 games instead of 20. So it follows quickly when an event starts or ends. The warning also says how much those games paid.
- Insights compares whole builds: the four perks you used together.
- New Random build at the bottom of the window. It picks from every perk in the game, you can swap single perks, and it keeps track of how the builds you play do.
- New Compare at the bottom of the window: this week or month against the last one up to the same moment, the last 30 days, or any dates you pick.
- The Stats tab shows your all-time numbers over time. The stats site only gives the latest ones, so the line starts on the day you update.
- The Stats tab also shows how often you had the best score of the four survivors, and how many teammates escape.
- A note can be put on all games of a session at once, or taken off them again.
- The All tab shows your next milestones, and a Windows message tells you when you reach one. You can turn the message off in Settings.

## 1.10.0
- Point at a perk, item, killer power, add-on or offering to read what it does. The text comes from the Dead by Daylight Wiki (wiki.gg), and is kept on your computer for a week.
- Insights can also compare items and killer powers, add-ons, your notes, the perks used against you, and the time you play. Time shows which weekday and hours give you the most bloodpoints per hour.
- Notes with a comma count as several in Insights: "2x event, with friends" is in both rows.
- New small window on top of the game with today's bloodpoints, your goals and your last game. Clicks go through it. Turn it on in Settings, where you can also pick the corner.
- A goal to earn bloodpoints from now on can have a last day. It then shows how much you need per day and whether you're on track.
- The Balance tab and the cap warning say about how many games are left until your bloodpoints are full.
- The All tab shows your longest streaks of days played, escapes and 4-kill games, your most games in a day, and your best game with each character.

## 1.9.7
- New button in the window of the stats site: Import statistics into Bloodpoint Tracker. It gets the numbers for the Stats tab from the page you have open.
- Fixed: the Stats tab could say "the page sent no statistics" at every sync. When the site took more than 10 seconds, the app reloaded its Statistics page, which currently comes up blank that way. The app also kept waiting for game modes that the page has no button for.
- If the site doesn't answer for one game mode, the Stats tab now shows the others, and the app tries again at the next sync.
- After getting the numbers, the app picks the game mode again that you had picked on the site.

## 1.9.6
- The Stats tab now says so when it can't get your numbers because the stats site window is open. Close that window and they are fetched straight away.
- Fixed: closing that window very quickly could leave the Stats tab without numbers until a later sync.

## 1.9.5
- Fixed: the recap picture could come out with portraits or the map missing.
- Fixed: the recap picture was cut off on a small screen, or on one with a high display scaling in Windows, such as 1920x1080 at 200%.

## 1.9.4
- Fixed: the Stats tab showed 0 escapes, 0% and no characters or perks. The stats site only gives those for each game mode, so the app now gets every mode and adds them up.
- You can also pick one game mode in the Stats tab.

## 1.9.3
- Uses much less memory while the window is open. Pictures of characters, perks and maps are now loaded at the size they are shown, and a few seconds after you switch to something else the app lets go of what the window doesn't need.

## 1.9.2
- The Stats tab says when it is still getting your numbers from the stats site, which can take up to a minute. If that fails, it says why.
- Getting them no longer depends on the menu of the stats site.
- Fixed: the small charts at the top could be drawn over the text and numbers next to them.
- Without a kill or escape rate for your saved games, the Stats tab now says whether you have games as that role.

## 1.9.1
- The app now also checks for updates each time you open its window. Before, opening it from the icon next to the clock didn't, because the app was already running.

## 1.9.0
- New Stats tab with the numbers from the Statistics page of the stats site, over all your games since September 2020 or the last 30 days: your escape rate and kill rate, hooks, hits, chases, healing, generators, hours played and emblems.
- It also lists every character and perk with its own escape or kill rate. Click a heading to sort.
- Your escape rate is at the top of the window. Click it to open the Stats tab.
- The app gets these numbers while it syncs. The stats site counts them once a day, so your last games can be missing there. Next to them you see the same rate for the games saved in the app, which does include those.

## 1.8.0
- New Insights tab: which characters, maps, offerings and perks earn you the most per game and per hour, how often you escape and how many you kill with each, and how you do against each killer. Click a row to see its games.
- Automatic backups: every day you play, the app saves a copy of all your games to a folder in your Documents. Choose another folder in Settings, such as one OneDrive syncs. If the app ever loses games, it offers to bring them back.
- Search and filter your games in the Game tab: by character, map, perk, killer faced or note, and by role, bloodpoints and dates.
- Notes: open a game to add one, such as "2x event" or "with friends". Click a note to see every game that has it.
- Goals: set bloodpoints to earn per day, per week or from now on, and see about how many games are left. Press Goals at the bottom.
- New Balance tab: your bloodpoints as the game shows them, and how much came in and was spent each day. From 4,500,000 the window warns you that you're close to the cap of 5,000,000.
- The top of the window shows your last session. Click it to see those games. In Settings you can also turn on a message that sums up your session a few minutes after you close the game.
- Recap picture: your week, month or year as a picture to share. Press Recap picture at the bottom.
- The Day, Week, Month and All charts can also show your escape rate and your kills per game.

## 1.7.1
- Fixed: the stats site could sign you out during a sync. When it renewed your sign-in, a late answer to a request with the old one made it throw away the new one. Requests now wait for the renewal.

## 1.7.0
- New look. The top shows today's bloodpoints in front of the map of your last game, with the character you played. Click it to open that game.
- Blue is survivor and red is killer everywhere: charts show how much you earned as each, and gold marks maxed-out scores and records.
- An opened game shows every score category by its real name, with a meter for each, and groups survivors and killer apart.
- The game list is split by day, with a total for each day, and shows whether you escaped.
- The Day, Week and Month lists show the characters you played and have pages of 50. The All tab shows each character as a card.
- New Settings window: turn scoreboard reading and starting with Windows on or off. Both are still in the menu of the icon next to the clock.
- The app's own header is now the title bar of the window.
- Fixed: in a small window the header could fill a large part of the screen, and tables could be cut off.

## 1.6.0
- Uses much less memory. A minute after you close the window, the app unloads it and keeps only what it needs to sync and read the scoreboard. The text reader also shuts down when there is nothing to read, such as during a match.
- Faster with a long history: starting, switching tabs, opening a game and syncing no longer slow down as your saved games grow.
- New Export button at the bottom: save a backup of all your games, which you can bring back with Import on any computer, or a spreadsheet for Excel or Google Sheets.
- In the All tab, click a character, As survivor or As killer to see just those games.
- The window opens where you left it, at the same size and on the same tab.
- The app checks for updates once a day while it runs, not only when it starts, and tells you once if it finds one while the window is closed.

## 1.5.2
- Fixed: closing or updating the app could sign you out of the stats site. The app now saves your sign-in before it closes, which can take a few seconds in the background.
- Fixed: a crash or a Windows shutdown soon after signing in could lose the sign-in.
- Fixed: syncing while the stats window was open could sign you out. Pressing Sync now closes that window first, and so does the hourly sync if you aren't using it.

## 1.5.1
- When the stats site signs you out, the app says so and shows a Sign in button. Before, it only said that no match history came back. The scoreboard keeps being read meanwhile.
- Fixed: a background sync could close while the stats site was renewing your sign-in, which could sign you out.
- New Status button at the bottom: when the stats site last answered and its newest game, and what the scoreboard reader last saw in the game.
- Coming back to the window now syncs if the last sync was more than 10 minutes ago.

## 1.5.0
- The game list now has pages of 50 games, with Previous and Next, First and Last when there are more than three pages, and a box to type a page number and press Enter. The chart above it shows the same games as the page you're on.
- Updating from 1.2.0 or older now lists the changes of every version since then, not just the newest.

## 1.4.0
- Games now show up as soon as they end: the app always reads the end-game scoreboard while you play, not only when the stats site is unavailable. Stay on the scoreboard for about five seconds.
- Each sync cross-checks those games. The stats site's version replaces the one from your screen, so nothing counts twice. Open a game to see whether both numbers agreed.
- You can turn scoreboard reading off by right-clicking the icon next to the clock.

## 1.3.0
- New look, with character portraits and map pictures from the stats site. Games you saved before this version get their map picture if they're still in your last 30.
- New All tab: your whole saved history in one chart, your best game and best day, survivor and killer averages, and totals for each character.
- Each game shows its four score categories as small meters. Gold means you maxed that category out at 10,000.
- When the stats site isn't available, the app reads the end-game scoreboard while you play. It works out cakes, streamers and event bonuses from how much your bloodpoint balance went up.
- You can add a game from a screenshot of the scoreboard: choose the file in Import, or paste it there.
- This list of changes now pops up after each update. You can also open it from the bottom of the window.
- Closing the window keeps the app running next to the clock, so it can sync every hour. Right-click its icon to quit or to start it with Windows.
- The app tells you when your Behaviour account has no game platform linked.
- Fixed: games copied from the stats page with Ctrl+A and Ctrl+C weren't recognised, because the site shows dates in capitals.

## 1.2.0
- After you sign in on the stats site, the app opens Match History and imports your games by itself.
- Accounts without cross-progression now work.
- The line you copy from the Import window no longer includes your sign-in token.

## 1.1.0
- Import games by pasting them, without signing in inside the app.
- Fixed: background syncs sometimes failed to save new games.

## 1.0.0
- First version: bloodpoints and games per game, day, week and month.
