# StudyHub

A workspace for school: calendar, tasks, course files and notes that share one set of records. It runs entirely in the browser. There is no account, no server and no tracking.

## Run it

Needs Node 22.12 or newer.

```sh
npm install
npm run dev        # development, http://localhost:5173
npm run build      # type-checks, then writes dist/
npm run preview    # serves the build, with offline support, http://localhost:4173
```

Host `dist/` on any static server. Installing and offline use need HTTPS or `localhost`. To host under a subpath, such as GitHub Pages, build with `npm run build -- --base=/your-path/`.

Each address keeps its own data. Work added at `localhost:5173` does not appear at `localhost:4173` or on a hosted copy. Move it with a backup.

## Install it as an app

- **Chrome or Edge:** open Settings, then About, and select Install, or use the icon in the address bar.
- **Safari on a Mac:** File, then Add to Dock.
- **iPhone or iPad:** Share, then Add to Home Screen.
- **Firefox on a computer** cannot install it. It works in a tab, offline too.

After the first visit StudyHub opens and saves without a connection. New versions wait until you select Update, and open work is saved first.

## What's inside

| App | What it does |
| --- | --- |
| Home | The entrance. Today's work, the next two weeks of deadlines, the next event and where it is, a focus timer and quick actions. |
| Calendar | Month, week, day and agenda views. Drag to move or resize. Repeating items, locations, custom types, filters and search. |
| To-Do | Every calendar item that can be completed, ranked by deadline and size. Select a task to see why it ranks where it does. |
| Course Archive | Files and links by subject, course, unit and topic. Previews, tags, bulk moves, duplicate detection and drag-and-drop upload. |
| MyNotes | Rich text with autosave, crash recovery, version history, and links to assignments and files. |
| Focus | A session timer that logs time against a task or subject. |
| Insights | Workload ahead, completed work, focus time and a breakdown by subject. |
| Settings | Appearance, dock, home widgets, entrance, subjects, types, tags, notifications, backup and recovery. |
| Exam Line | Not available. It shows a notice and nothing else. |

Press <kbd>?</kbd> inside the workspace for keyboard shortcuts.

### Event location

Events have an optional **Location**: a building, a room, an address or anything else, up to 200 characters. It shows in the event's details, the agenda, week and day views where there is room, reminders, and the next event on Home. Search finds events by location.

It is plain text. StudyHub does not look it up, draw a map or send it anywhere, so it works offline. It is included in backups. Events made before version 2 simply have none.

## Your data

- **Where it lives.** Records and files are in IndexedDB. Preferences are in localStorage. Both belong to one browser on one device.
- **What leaves the device.** Nothing, unless you export a backup or open a web link. The built app also carries a content security policy that blocks connections to other sites.
- **Deleting.** Deleted items stay in Settings, under Data and backup, for 30 days. After that they are removed for good, including their files.
- **Losing it.** Clearing the site's data deletes everything. Browsers can also clear it when a disk is nearly full, unless you turn on protection in Settings, under Data and backup. Not every browser grants it.
- **The PIN.** It hides the screen on a shared computer. It is a convenience, not security, because nothing is encrypted.

### Backups

Settings, then Data and backup, then **Export backup**. You get a regular `.zip` with your records, preferences and original files. StudyHub reads the file back and checks it before saying it is done. The PIN is not included.

Importing shows what a backup holds before anything changes. You can combine it with what is there, keeping the newer version of each record, or replace everything. Replacing offers to download a backup of the current data first.

Keep a copy somewhere other than the same computer. Once a month is a reasonable habit, and StudyHub can remind you.

## Limits

- No sync between devices. Move to another device with a backup.
- Reminders only appear while StudyHub is open in a tab or window.
- 250 MB per file. The browser decides the total.
- Word and PowerPoint files show their text only. Older formats (`.doc`, `.ppt`) and Excel files can be stored and downloaded, but not previewed.
- On iPhone and iPad, PDFs open in their own tab, because Safari there cannot show a whole PDF inside a page.
- Private windows may delete everything when they close. If a browser blocks storage completely, StudyHub says so at the top of the page.
- Web links need a connection.
- Keyboard use and contrast are tested automatically. Screen readers have not been tested by a person. See [docs/ACCESSIBILITY.md](docs/ACCESSIBILITY.md).

## Checks

```sh
npm run typecheck
npm run lint
npm test           # unit tests
npm run test:e2e   # needs a build first, and: npx playwright install chromium webkit firefox
npm run check      # all of the above, with a fresh build
npm run shots      # pictures of every app, in both themes at seven sizes, in test-results/screens
npm run perf       # speed with 2,000 tasks, 500 notes and 500 resources
```

The end-to-end tests run against the production build. Core workflows, event locations and reliability run in Chromium, WebKit and Firefox. Everything else runs in Chromium, and the keyboard tests also run in Firefox. `CHROME=1 npx playwright test --project=chrome` uses an installed Google Chrome.

Only one preview server can run per project. Stop `npm run preview` before running `shots`, `perf` or `check`, or point `shots` and `perf` at it with `BASE=http://localhost:4173/`.

## More

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the code is organized, storage, security
- [docs/ACCESSIBILITY.md](docs/ACCESSIBILITY.md): what is covered, and a checklist for testing with VoiceOver
- [docs/RELEASING.md](docs/RELEASING.md): what to verify before publishing a version
