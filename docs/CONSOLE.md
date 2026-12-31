# Creator & Admin Console

Settings, then **Creator & Admin Console**. Tools for whoever looks after StudyHub, behind a password that the server checks.

## What it works on

**Only the StudyHub in the browser you open it in.** Everyone's work stays on their own device, so the console can't see, count, change or delete what other visitors have. There are no user accounts to manage and nothing syncs.

| Screen | What it does |
| --- | --- |
| Overview | Live counts, version, storage, offline state and last backup |
| Data | Export and import, checking a backup without importing it, integrity check and repair, search index, Recently deleted, full reset |
| Appearance and themes | The theme gallery, a contrast check of every theme, the colors inside each one, reading settings |
| Diagnostics | Health checks, recent errors, and a report to send when asking for help |
| Creator tools | Experimental features, the test environment, offline repair, showing the welcome again, configuration |
| Defaults and categories | What a new start looks like, and the color and icon of each type |
| Activity | What the console was used for on this device |

Backups, import, themes and recovery are also in the ordinary settings, without signing in.

**Defaults** apply to a new start in this browser and after someone resets their preferences. They never change settings already in use. To give every new visitor the same start, download `site-defaults.json` there, put it in `src/config/` and publish again.

**The test environment** opens at `/?sandbox` with its own database and settings, under a yellow banner. Demo data can only be added there.

**The diagnostic report** is built from a fixed list of counts, settings and technical details. It leaves out titles, notes, descriptions, places, file names, subjects, your name and everything about passwords. It is shown in full before you save it, and is never sent anywhere.

**A full reset** needs a typed phrase and a session the server confirms at that moment. It downloads a backup first, and stops if that fails.

## Setting it up

Two values are needed. Until both are set, nobody can sign in.

| Name | What it is |
| --- | --- |
| `STUDYHUB_ADMIN_PASSWORD` | What you type to open the console. Use a few unrelated words. |
| `STUDYHUB_ADMIN_SESSION_SECRET` | At least 32 random characters that sign the session. You never type it. |

Make a secret with:

```sh
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Never start either name with `VITE_`, which would publish it in the page. The build stops if you do. Never commit them, and don't reuse a password from somewhere else.

### On Vercel

1. Open the project, then **Settings**, then **Environment Variables**.
2. Add both names. Choose **Production**, and **Preview** as well if you want the console on preview deployments. Mark them as sensitive.
3. Redeploy. Existing deployments don't pick up new values.
4. Open the console and sign in. If it says sign-in isn't set up, it also says what is wrong.

Changing either value and redeploying signs everyone out.

Also worth doing: add a rate limit for `/api/admin` in the project's **Firewall**. See the limits below for why.

### On your computer

```sh
cp .env.example .env.local   # then replace both values
npm run dev                  # or: npm run build && npm run preview
```

`npm run dev` and `npm run preview` run the same sign-in code as Vercel does, inside the local server (`server/vite-admin.ts`). The values stay in that process and are not put into the page. Git ignores `.env.local`. Restart after changing it.

To run the function the way Vercel does, use the Vercel CLI: `vercel link`, then `vercel dev`. It takes its values from the project's **Development** environment, so add both names there too, with different values from the published ones. This isn't needed for everyday work.

## How signing in works

`api/admin.ts` is the whole server part. It compares the password in constant time and answers with a signed cookie that scripts can't read (`HttpOnly`, `SameSite=Strict`, and over HTTPS also `Secure` with the `__Host-` prefix). The browser keeps only the time at which the session ends.

- It ends after 15 minutes without use, after 8 hours at most, and on Log out.
- Requests that change something must come from StudyHub's own page.
- After 5 wrong passwords an address has to wait 30 seconds, then longer each time, up to 15 minutes.
- Passwords, cookies and secrets are never logged or sent back.
- If a value is missing, too short or still the example, every request is refused.

## What it doesn't protect against

- **Someone using your browser.** StudyHub's data is stored in the browser without encryption, and the console's code is part of the public app. The password protects what the server answers and keeps these tools out of the way. It can't stop a person who controls the browser from reading or deleting the data in it.
- **A stolen cookie.** Sessions aren't stored on the server, so logging out clears the cookie but can't cancel a copy of it. A copy stops working within 15 minutes unless it is used, and after 8 hours at most. Changing the secret ends every session at once.
- **Patient guessing.** Wrong passwords are counted in memory by each running copy of the function, and Vercel can run several or restart them. A strong password is the real defense, and a Firewall rule helps.

## If StudyHub gets accounts one day

`/api/admin` answers who is signed in and about the deployment, and nothing else. Managing other people's data would need accounts, a database, roles and an audit log on the server. None of that exists, and the console shouldn't suggest it does.
