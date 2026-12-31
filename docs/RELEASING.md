# Releasing

1. Raise `version` in `package.json`. Settings, then About shows it.
2. If the shape of a record changed, check that `DATA_VERSION` was raised and `migrate` has a step with a test. Never remove an old step.
3. Stop any running preview server, then run `npm run check`. All of it must pass.
4. Run `npm run shots` and look at the pictures. Tests don't notice ugly.
5. Run `npm run perf` and compare with the last release. Nothing should take more than twice as long.
6. Run `npm audit --omit=dev`. It should find nothing.

7. Search `dist/` for the console's password and secret. Neither may appear.

Then, with the built app in a normal browser window:

- [ ] Open a copy that has data from the previous version. Everything is still there.
- [ ] Export a backup, import it in a private window, and open a file from it.
- [ ] Turn off the network, reload, add an event with a location, reload again. It is still there.
- [ ] Open a PDF in Chrome and in Safari.
- [ ] Install it. Publish the new version and check that Update appears and keeps an unsaved note.
- [ ] On a phone, add an event with the keyboard open. The save button stays in view.
- [ ] On the published site, sign in to the console, log out, and check that a wrong password is refused. The cookie should be `Secure` and `HttpOnly`.
- [ ] If anything about focus, labels or dialogs changed, go through the list in [ACCESSIBILITY.md](ACCESSIBILITY.md).

`npm audit` without `--omit=dev` lists moderate advisories in the tools that generate the service worker. They run only while building, on this project's own files, and nothing from them reaches the built app. The suggested fix installs an older major version, so wait for a new release of `vite-plugin-pwa`.
