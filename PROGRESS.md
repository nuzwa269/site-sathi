# Progress

Last updated 2026-12-25. Version 1.1.0, for customers too. **Built and tested with a stand-in for Google. Not deployed. Not yet run with real Google, in a real browser, or on a phone.**

## What it is

The owner asked for an exact copy of BuildPocket whose data is kept in her Google Drive, for one person on one phone and one computer. BuildPocket and its repository must not be touched. Copied from BuildPocket ddd728f; its features, screens and tests are kept.

New here: `src/sync`, `server`, `api`, the pages Google Drive and Changed on both devices, the shared licence, own name, colour, icons, storage names and file types.

## Decisions

- Sign-in with Google's code flow and a small function on Vercel, because the flow without a server needs a press every hour. The secret is only in Vercel's settings. See `docs/SYNC.md`.
- Access `drive.file`: only files the app made itself. Visible folder, so the owner can see that her data is there.
- One file per device in Drive, never one shared file. Versions are compared by counters, never by clocks.
- Licence product site-sathi (prefix SST) from Coachpro Key Studio, 14 days, then lock. One key for all devices of one Drive.
- The owner answered that customers will use the app too. So: Google project External and In production, one address on the owner's own domain, public pages `/about`, `/privacy`, `/terms` (`docs/SETUP.md`), and texts in the app that speak to a customer. Personal mode is out.
- Vercel's free plan is for non-commercial use only (Vercel terms, section 4). Before customers pay: Pro, or another host. With the owner's own domain the host can change without changing the address.

## Tested

`npm run check`: lint, build, 360 tests pass, 3 skipped (long measurements from BuildPocket). Among them:

- `tests/merge.test.ts`: two and three devices with the real storage engine, every kind of conflict, 24 random runs. 1,600 more random runs were made once with `FUZZ=400 FROM=…`.
- `tests/sync.test.ts`: phone and computer against `tests/fakegoogle.ts`: interruption at every single request, full Drive, damaged and deleted files, bin, other account, new phone, restored backup, large file in parts, one licence for both.
- `tests/customers.test.ts`: six customers at the same time, each with own account, phone and computer; keys; one browser with two accounts; use of Google's allowance.
- `tests/pages.test.ts`: the public pages, and that their main statements still match the code.
- `tests/server.test.ts`: the sign-in helper. `tests/ui-drive.test.tsx`: the screens in English and Urdu, phone and wide layout.

## Not tested

1. Real Google: consent page, token exchange, Drive answers and their CORS headers (`Location`, `Range` on large uploads).
2. Real browsers and phones, above all sign-in inside the installed app on iPhone, and the offline start.
3. The function on Vercel itself.
4. The look of the public pages in a browser.

A real key from Key Studio for a made-up device code was tried in the app's own code on 2026-12-25: it opens the phone and the computer of one Drive, is refused for another customer and with one letter changed, and ends on its day. The key is kept nowhere in the repository.

## Next

1. Owner: choose the address on the own domain, and the name and contact for the public pages. Put them into `site-info.json` (everyone can read it) and set `updated`.
2. Owner: read the terms and the privacy policy, then `docs/GUIDE-ur.md`.
3. A check on the live address with test data: two browsers, a second Google account, offline work, a photo over 4 MB, trash and delete, sign out and in, the public pages.
4. Only then real records and customers.
