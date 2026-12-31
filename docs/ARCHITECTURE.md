# Architecture

## Layers

```
src/core      Records, storage, preferences and all logic. No interface code.
src/ui        The component kit: buttons, dialogs, menus, dates, pickers.
src/features  Interface shared between apps: item editor, uploads, previews, linking.
src/shell     Dock, top bar, panes, search, notifications, installing and updates.
src/home      The home screen and its widgets.
src/apps      One folder per app, each loaded when first opened.
src/config    Defaults this site is published with.
api           The one server function: signing in to the console.
server        The same function inside the local development and preview servers.
```

Lint rules stop anything outside `src/core/storage` from importing the database library.

## One record, many apps

Calendar and To-Do read the same `items` table. An item appears in To-Do when its type has `tracksCompletion`. There is no copy to keep in step, so completing a task in one app completes it everywhere.

A location is a plain `location` string on the item, cleaned by `cleanLocation` in `core/schema.ts`. Nothing looks it up.

An appointment is an item too. Its type has the id `type-appointment`, a fixed color and an icon, and doesn't track completion. Everything about time that isn't in the record, such as length, overlaps and running past midnight, is worked out in `core/services/schedule.ts`. Reminder timing is in `core/services/reminders.ts`.

Dates and times are stored as written, `2027-03-09` and `14:30`, with no time zone. They mean the clock on the wall. Reminders count real minutes to that moment, so the hours that daylight saving adds or removes are right.

Priority, notifications, insights and recent activity are worked out from records when needed. None of them are stored.

Repeating items are one record with a rule. Completed dates go in `done` and removed dates in `skipped`. Editing a single date splits it into its own item.

## Writing data

1. A component calls a function in `core/services`, such as `create` or `setDone`.
2. That calls `commit(ops)`, which updates memory at once so the interface responds immediately.
3. The same operations join a queue and are written to IndexedDB in order, each commit in a single transaction.
4. If the write fails, memory rolls back and the person is told. Forms wait for `saved` and stay open if it fails, so nothing typed is lost.
5. Other open tabs hear about the change over a `BroadcastChannel`.

Put everything that belongs together in one `commit`. It is then saved completely or not at all.

**Files.** Contents are stored apart from their records and are only read when something shows them. They are saved as buffers because Safari can refuse `Blob` values in IndexedDB. Files over 8 MB are cut into pieces under `<id>/<n>`, since browsers crash or refuse when handed hundreds of megabytes at once. The list of pieces is written last, together with the record, so an interrupted upload never looks finished. `tidy()` removes what one leaves behind.

**Notes.** They save half a second after typing stops, and at least every three seconds while it continues. A small draft also goes to localStorage. If the tab closes before the save, the draft is recovered on the next visit. If another tab changed the note in the meantime, the other text is kept in the version history.

**Unsaved work.** `core/state/unsaved.ts` tracks open forms and pending saves. It decides whether to warn before leaving and what to save before an update.

**When storage can't be opened.** `core/boot.ts` tells two cases apart. If the browser forbids storage, StudyHub runs from memory under a permanent warning. If a database exists but can't be read, it stops and says so instead of showing an empty workspace.

## Storage and versions

`StorageAdapter` in `core/storage/adapter.ts` is the only contract with persistence. There are two versions: IndexedDB, and an in-memory fallback that announces itself when the browser blocks storage.

- Change the shape of a record: raise `DATA_VERSION` in `core/schema.ts` and add a step to `migrate`. Backups go through the same step when they are imported.
- Change the database's tables: raise `SCHEMA_VERSION` in `core/storage/indexeddb.ts` and add a guarded block to `upgrade`.

Everything read from a backup goes through `normalizeSnapshot`, which drops damaged records, repairs broken references and removes unsafe links.

A backup is a `.zip` read and written by `core/services/zip.ts`. An export is read back and compared before the person is told it worked.

| Data version | Added |
| --- | --- |
| 1 | StudyHub 1.0 |
| 2 | `Item.location` |
| 3 | `Item.reminder` and `ItemType.icon`, and the appointment type if someone's data lacks it |

`core/services/integrity.ts` reads everything back and reports damage without changing anything. Repairs only cut links to records that don't exist.

**The test environment.** Opening the app with `?sandbox` uses another database and other storage names. Every name comes from `storageKey` in `core/env.ts`. Don't write one by hand, or the test environment would share it with real work.

## Preferences and defaults

Preferences are in localStorage. Four layers decide a value, and later ones win: `DEFAULTS` in the code, `src/config/site-defaults.json`, defaults set in the console for this browser, and what the person chose. Preferences are written down on the first visit, so later changes to defaults never restyle a workspace that is in use. `DEFAULTABLE` lists what can have a default.

## Themes

Every color is a CSS variable. `tokens.css` holds Paper and Board and everything derived, `themes.css` holds the other families and high contrast. Three attributes on `<html>` select them: `data-family`, `data-theme` and `data-contrast`. A script in `index.html` sets them before the first paint.

To add a theme: add it to `FAMILY_IDS`, `FAMILIES` and `DESKS` in `core/themes.ts`, copy a block in `themes.css`, and add its first color to `index.html`. A unit test compares the three places. The console's contrast check, which also runs in `e2e/admin.spec.ts`, measures every text, edge and subject color. Never write a color in a component's stylesheet.

## Adding an app

1. Create `src/apps/yourapp/YourApp.tsx` with a default export.
2. Add its id to `APP_IDS` in `core/preferences.ts`. Existing users get it at the end of their app order.
3. Register it in `src/shell/apps.ts` and draw its icon in `src/ui/AppIcon.tsx`.

CSS class names are global, so prefix yours.

## Dialogs and focus

Use `Dialog`, `confirm` and `pickOne` from `src/ui`. Radix returns focus only to a trigger it knows about, and most dialogs here are opened by code. `src/ui/focus.ts` remembers where the person was and puts them back. On phones, `src/shell/keyboard.ts` keeps dialogs inside the area above the on-screen keyboard.

## Security

- The build adds a content security policy to the page (`contentSecurity` in `vite.config.ts`). Only the app's own scripts run, and it can only connect to its own address. The development server has no policy.
- Uploaded files are never run. Text and web pages are shown as plain text, SVG only as an image, and a PDF is opened only if its contents really are a PDF. Links must be `http`, `https` or `mailto`.
- Notes are stored as a document tree, not HTML, and go through `cleanDoc` when they are loaded.
- `api/admin.ts` checks the console's password and holds no data. What it does and doesn't protect is in [CONSOLE.md](CONSOLE.md).
- `vercel.json` adds headers against framing, content sniffing and leaking addresses.
- Error messages are cleaned by `scrub` before they are kept, and the diagnostic report is built from a list of allowed fields. Add to that list with care.
- The PIN hides the screen. It is not a security boundary, and the interface must not suggest otherwise.

## Adding sync later

Nothing syncs today, and the console's password is not an account. The groundwork is there:

- Every record has a stable id, `createdAt`, `updatedAt` and `rev`.
- Deleting sets `deletedAt` before anything is purged, so a deletion can be sent to another device.
- Every change is already a list of operations passed to one adapter. A synced adapter can wrap the local one, save first, then forward the same list.
- `mergeBackup` already merges two datasets by most recent edit.

Still needed: accounts, a server, file transfer, conflict handling for notes edited in two places, and encryption.

## Offline

The service worker stores the app itself during the first visit. After that, every app opens and saves with no connection. This is covered by workflow F in `e2e/workflows.spec.ts`, which cuts the connection and then uses each app. New versions wait until the person selects Update. An open window looks for one every hour, and `e2e/pwa.spec.ts` publishes a second version to check that updating keeps unsaved work.
