# Family planner

- The planner's own text is in German. This repository is public: no family names, calendar links or keys.
- Ties sees every visible change before it goes live. Merging to the production branch puts it live.

## Every change brings its own news

After a tap on *Update*, the planner shows what is new. Any change to `public/` makes *Update* appear, so each pull request that touches `public/` adds one version at the top of `NEWS` in `public/news.js`:

- `version`: the last one plus one. If another pull request took the number first, take the next. Never change a version that is already live.
- `date`: the day it goes live. Check it again just before merging.
- `items`: 1 to 5 short German sentences (du), each at most 100 characters. Say what the family can see or do now, not how it was built. For a change nobody can see, write one such as `Kleine Verbesserungen im Hintergrund.`

Changes made in the same pull request share one version. `npm test` checks the format.
