# Progress

Last updated 2026-12-25. Version 1.0.0, first version. **Built and tested with a stand-in for Google. Not deployed. Not yet run with real Google, in a real browser, or on a phone.**

## What it is

The owner asked for an exact copy of BuildPocket whose data is kept in her Google Drive, for one person on one phone and one computer. BuildPocket and its repository must not be touched. Copied from BuildPocket ddd728f; its features, screens and tests are kept.

New here: `src/sync`, `server`, `api`, the pages Google Drive and Changed on both devices, the shared licence, own name, colour, icons, storage names and file types.

## Decisions

- Sign-in with Google's code flow and a small function on Vercel, because the flow without a server needs a press every hour. The secret is only in Vercel's settings. See `docs/SYNC.md`.
- Access `drive.file`: only files the app made itself. Visible folder, so the owner can see that her data is there.
- One file per device in Drive, never one shared file. Versions are compared by counters, never by clocks.
- Licence product site-sathi (prefix SST) from Coachpro Key Studio, 14 days, then lock. One key for all devices of one Drive.
- Google project in Personal mode for the owner alone. For customers a separate External project, published, is needed.

## Tested

`npm run check`: lint, build, 349 tests pass, 3 skipped (long measurements from BuildPocket). Among them:

- `tests/merge.test.ts`: two and three devices with the real storage engine, every kind of conflict, 24 random runs. 1,600 more random runs were made once with `FUZZ=400 FROM=…`.
- `tests/sync.test.ts`: phone and computer against `tests/fakegoogle.ts`: interruption at every single request, full Drive, damaged and deleted files, bin, other account, new phone, restored backup, large file in parts, one licence for both.
- `tests/server.test.ts`: the sign-in helper. `tests/ui-drive.test.tsx`: the screens in English and Urdu, phone and wide layout.

## Not tested

1. Real Google: consent page, token exchange, Drive answers and their CORS headers (`Location`, `Range` on large uploads).
2. Real browsers and phones, above all sign-in inside the installed app on iPhone, and the offline start.
3. The function on Vercel itself.
4. A real key from Key Studio for this product.

## Next

1. Owner: deploy on Vercel and make the Google client ID, `docs/GUIDE-ur.md`.
2. Then a check on the live address with test data: connect two browsers, offline work, a photo over 4 MB, trash and delete, sign out and in.
3. Only then real records.
