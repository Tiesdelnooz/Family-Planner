# Family planner

A family calendar for a tablet on the wall, and for phones and laptops. It shows the month next to the week, who the kids are with, what's for dinner, and short notes. Events come from Google Calendar. Dinners and notes are saved by the planner itself.

This repository holds no family data. Names, calendar links and the password are secrets in Cloudflare.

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

- Each name in `CALENDARS` gets a colour, in this order: blue, orange, green, purple, pink, teal.
- With one shared calendar, start an event's title with a name to give it that person's colour: `Kids: swimming`. A name with nothing after the `=` is a person without a calendar of their own.
- The planner's own text is in German. Events keep the language they were written in.
- Events of someone called Alle, Everyone, Family, Iedereen or Gezin get a dot in the month and stay visible when you tap one person.

## Good to know

- The planner checks Google every five minutes. Google can take longer to put a new event in the secret address.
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
