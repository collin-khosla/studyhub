# Architecture

## Layers

```
src/core      Records, storage, preferences and all logic. No interface code.
src/ui        The component kit: buttons, dialogs, menus, dates, pickers.
src/features  Interface shared between apps: item editor, uploads, previews, linking.
src/shell     Dock, top bar, panes, search, notifications, installing and updates.
src/home      The home screen and its widgets.
src/apps      One folder per app, each loaded when first opened.
```

Lint rules stop anything outside `src/core/storage` from importing the database library.

## One record, many apps

Calendar and To-Do read the same `items` table. An item appears in To-Do when its type has `tracksCompletion`. There is no copy to keep in step, so completing a task in one app completes it everywhere.

Priority, notifications, insights and recent activity are worked out from records when needed. None of them are stored.

Repeating items are one record with a rule. Completed dates go in `done` and removed dates in `skipped`. Editing a single date splits it into its own item.

## Writing data

1. A component calls a function in `core/services`, such as `create` or `setDone`.
2. That calls `commit(ops)`, which updates memory at once so the interface responds immediately.
3. The same operations are queued and written to IndexedDB in a single transaction.
4. If the write fails, memory rolls back and the person is told.
5. Other open tabs hear about the change over a `BroadcastChannel`.

File contents are stored apart from their records and are only read when something shows them. They are saved as buffers because Safari can refuse `Blob` values in IndexedDB.

Notes also write a small draft to localStorage while typing. If the tab closes before the save, the draft is recovered on the next visit.

## Storage and versions

`StorageAdapter` in `core/storage/adapter.ts` is the only contract with persistence. There are two versions: IndexedDB, and an in-memory fallback that announces itself when the browser blocks storage.

- Change the shape of a record: raise `DATA_VERSION` in `core/schema.ts` and add a step to `migrate`. Backups go through the same step when they are imported.
- Change the database's tables: raise `SCHEMA_VERSION` in `core/storage/indexeddb.ts` and add a guarded block to `upgrade`.

Everything read from a backup goes through `normalizeSnapshot`, which drops damaged records, repairs broken references and removes unsafe links.

## Adding an app

1. Create `src/apps/yourapp/YourApp.tsx` with a default export.
2. Add its id to `APP_IDS` in `core/preferences.ts`. Existing users get it at the end of their app order.
3. Register it in `src/shell/apps.ts` and draw its icon in `src/ui/AppIcon.tsx`.

CSS class names are global, so prefix yours.

## Adding sync later

Nothing syncs today. The groundwork is there:

- Every record has a stable id, `createdAt`, `updatedAt` and `rev`.
- Deleting sets `deletedAt` before anything is purged, so a deletion can be sent to another device.
- Every change is already a list of operations passed to one adapter. A synced adapter can wrap the local one, save first, then forward the same list.
- `mergeBackup` already merges two datasets by most recent edit.

Still needed: accounts, a server, file transfer, conflict handling for notes edited in two places, and encryption.

## Offline

The service worker stores the app itself during the first visit. After that, every app opens and saves with no connection. This is covered by workflow F in `e2e/workflows.spec.ts`, which cuts the connection and then uses each app. New versions wait until the person selects Update.
