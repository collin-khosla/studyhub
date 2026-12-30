# StudyHub

A workspace for school: calendar, tasks, course files and notes that share one set of records. It runs entirely in the browser. There is no account, no server and no tracking.

## Run it

Needs Node 22.12 or newer.

```sh
npm install
npm run dev        # development, http://localhost:5173
npm run build      # type-checks, then writes dist/
npm run preview    # serves the build, with offline support
```

Host `dist/` on any static server. Installing and offline use need HTTPS or `localhost`. To host under a subpath, such as GitHub Pages, build with `npm run build -- --base=/your-path/`.

## What's inside

| App | What it does |
| --- | --- |
| Home | The entrance. Today's work, the next two weeks of deadlines, the next event, a focus timer and quick actions. |
| Calendar | Month, week, day and agenda views. Drag to move or resize. Repeating items, custom types, filters and search. |
| To-Do | Every calendar item that can be completed, ranked by deadline and size. Select a task to see why it ranks where it does. |
| Course Archive | Files and links by subject, course, unit and topic. Previews, tags, bulk moves and drag-and-drop upload. |
| MyNotes | Rich text with autosave, crash recovery, version history, and links to assignments and files. |
| Focus | A session timer that logs time against a task or subject. |
| Insights | Workload ahead, completed work, focus time and a breakdown by subject. |
| Settings | Appearance, dock, home widgets, entrance, subjects, types, tags, backup and recovery. |
| Exam Line | Not available. It shows a notice and nothing else. |

Press <kbd>?</kbd> inside the workspace for keyboard shortcuts.

## Your data

- **Where it lives.** Records and files are in IndexedDB. Preferences are in localStorage. Both belong to one browser on one device.
- **What leaves the device.** Nothing, unless you export a backup or open a web link.
- **Deleting.** Deleted items stay in Settings, under Data and backup, for 30 days. After that they are removed for good, including their files.
- **Losing it.** Clearing the site's data in your browser deletes everything. Export a backup regularly.
- **The PIN.** It hides the screen on a shared computer. It is not security, because nothing is encrypted.

## Limits

- No sync between devices and no accounts. Move to another device by exporting a backup and importing it there.
- Reminders only appear while StudyHub is open.
- 250 MB per file. The browser decides the total.
- Office files such as Word and PowerPoint can be stored and downloaded, but not previewed.
- Web links need a connection. Everything else works offline after the first visit.

## Checks

```sh
npm run typecheck
npm run lint
npm test           # unit tests
npm run test:e2e   # needs a build first, and: npx playwright install chromium webkit firefox
npm run check      # all of the above
```

The end-to-end tests run against the production build. The core workflows run in Chromium, WebKit and Firefox. The feature, accessibility and layout tests run in Chromium.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the code is organized.
