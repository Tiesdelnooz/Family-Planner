# Family planner

A family calendar for a tablet on the wall, and for phones and laptops. It shows the month next to the week, who the kids are with, what's for dinner, and a shared to-do list. Events come from Google Calendar. Dinners, to-dos and people are saved by the planner itself.

This repository holds no family data. The password is a secret in Cloudflare. Names and calendar links are too, until you change them in the planner's settings menu, which keeps them in the planner's own storage.

## Go live

You need a free [Cloudflare](https://dash.cloudflare.com/sign-up) account and about ten minutes.

1. In Cloudflare, open **Workers & Pages**, choose **Create application**, then **GitHub**, and pick this repository. Keep the name `family-planner` and the deploy command `npx wrangler deploy`. Set the production branch to `claude/project-thread-4nmloj`, because there is no `main` branch yet. Choose **Save and Deploy**.
2. In Google Calendar on a computer, open **Settings**, pick a calendar on the left, choose **Integrate calendar**, and copy the **Secret address in iCal format**. Do this for each calendar you want to show.
3. In Cloudflare, open the `family-planner` Worker, then **Settings**, **Variables and secrets**, and add two values of the type **Secret**:
   - `FAMILY_PASSWORD`: a long password that you share only with your family.
   - `CALENDARS`: a name and an address for each calendar, separated by `;`. For example: `Alex=https://calendar.google.com/…/basic.ics; Kids=; Everyone=https://calendar.google.com/…/basic.ics`
4. Open the `workers.dev` address that Cloudflare shows, and enter the password once on each device.

Anyone with a secret address can read that calendar. Never put one in this repository. If one leaks, choose **Reset** beside it in Google Calendar.

## How names and colours work

- The settings button at the top right adds, renames and removes names, and changes their calendar links. The planner reads `CALENDARS` once, when it has no names yet. A saved link is never shown again.
- Drag the names in the settings (by the two lines on a touch screen) to change their order. All-day items show at the top of each day in that order, and the names above the week follow it too. Items with a time stay sorted by time. A birthday calendar starts at the top.
- Everyone with a name at the top is also a person you can choose for a day, with the same name and colour. Removing the name in the settings keeps the person, without a calendar. Someone with a calendar has a calendar icon under *Bearbeiten* and can't be removed there, only after their name is removed in the settings. Giving a new name tag the name of a person who has none connects the two.
- Tapping the faces of a day opens the window for who is there, at most four people a day. *Neue Person* adds someone, who is then there on that day at once. *Bearbeiten* changes or removes people, each with an optional photo. There is room for eight people and names in all. The browser cuts photos to a small square before sending them, and the planner keeps them in its own storage, behind the password.
- *Normale Woche ändern* under *Bearbeiten* sets who is there on each weekday. A change counts from the next day on. Today, past days and days that were set differently stay as they are. *Zurück zur normalen Woche* in a day's menu lets that day follow the normal week again.
- Each name gets the first free colour, in this order: blue, orange, green, purple, pink, teal, olive, sand. Nobody else gets the same one.
- Every event looks the same. Only the small circle with the person's initial has their colour.
- The pictures of a day overlap, each with a border in the person's colour. Today is wider and has a blue outline.
- On a day with Kita and someone else, Kita comes first. All faces on a day have the same size.
- With one shared calendar, start an event's title with a name to give it that person's colour: `Kids: swimming`. A name with nothing after the `=` is a person without a calendar of their own.
- The list of dishes belongs to the family. A new dish typed in the dinner window joins it. The cross on a dish deletes it from the list, and days that already have it keep it. The cross shows when you point at a dish, or hold it on a touch screen.
- To-dos belong to the whole family and are one list. The plus adds them as plain text, one after the other, at the top of the list. A tap on *Bis wann?* below a to-do gives it a deadline: the Sunday of this week or the next, or a date you choose. A tap on the deadline changes or removes it. The list shows *Diese Woche*, *Spätestens nächste Woche* or the date with its weekday, sorted by date below the ones that have none yet. You can drag a to-do to another place by the two lines at its right, or on a touch screen also by holding it for a moment. New ones then still come at the top, and one that gets another deadline joins by date. The text is amber when it is today or tomorrow, and red once it has passed, with *Letzte Woche* or *Vor 2 Wochen* from the next Monday on. A tick is animated, with a burst of color for one that is done by its deadline and confetti for the last open one. A device that is set to reduce motion shows none of this. What is done moves to the end of the list about 2 seconds after the last tick, where the last 5 can be shown, and then up to 20. A newer one takes the place of the oldest.
- On a phone, the bar at the bottom switches between the week and the to-dos. A red number there counts the to-dos that are overdue. The planner opens with the week, also when you come back to it after 10 minutes.
- The planner's own text is in German. Events keep the language they were written in.
- Alle, Everyone, Family, Iedereen or Gezin is not a person you can choose for a day. Their events get a dot in the month and stay visible when you tap one person.

## Birthdays from Google Contacts

Google has no secret address for its own birthdays. The script in [`google/`](google) copies them to a separate calendar in the same Google account, every night.

- It can read contacts, and reach only calendars that it made itself. It never changes a contact or the birthdays in Google Calendar.
- In [Apps Script](https://script.google.com), make a project and paste `birthdays.gs` and `appsscript.json` into it. The second file shows after you tick *Show "appsscript.json" manifest file in editor* in the project settings. Run `trialRun` to see the list, then `setUp`. Hide the new calendar in Google Calendar with *Hide from list*, so you don't see every birthday twice. `undo` removes everything again.
- Then add a name `Geburtstage` in the planner's settings, with the secret address of the new calendar. A calendar with this name (or Birthdays, Verjaardagen) is not a person and takes none of the eight places. Its events have a cake, and the age when the contact has a year of birth. A garland hangs over the day.
- Birthdays that were typed straight into Google Calendar, without a contact, are not copied.

## Good to know

- On a touch screen, swipe left or right over the week or the month for the next or previous one. The arrows do the same.
- The screen stays on while the planner is open and in view. On an iPad or iPhone this needs iOS 18.4 or later when the planner is opened from the Home Screen. Low power mode can still turn the screen off.
- The planner checks Google every minute while it is in view. Google can take longer to put a new event in the secret address.
- After a new version went live, an open planner shows *Update* within a minute, below the to-dos (on a phone at the bottom of the screen). Tap it to get the new version. It then shows what is new, with everything since the last news on that device. *Was ist neu?* in the settings lists all versions. The texts are in `public/news.js`, and [`CLAUDE.md`](CLAUDE.md) says how each change adds its own.
- The time below the to-dos is when all calendars last loaded. It stays at the old time, with the date once that is no longer today, when Google or the internet cannot be reached. Tap it to refresh right away.
- The button left of that time shows the planner in full screen, without the browser's bars. Esc or the same button ends it. An iPad shows its own close button on top, and writing ends full screen there. For an iPad or iPhone it is better to add the planner to the Home Screen in Safari (*Share*, *Add to Home Screen*) and open it from there: that has no browser bars, so the button is hidden. Safari on an iPhone has no full screen for web pages, so the button is hidden there too.
- Events are read only. Add or change them in Google Calendar.
- Without internet, a planner that is already open keeps showing the last plan.
- The time zone is `TIME_ZONE` in `wrangler.jsonc`.
- Changing `FAMILY_PASSWORD` signs out every device.

## Work on it locally

```sh
npm install
cp .dev.vars.example .dev.vars   # then fill it in; Git ignores it
npm run dev
npm test
```
