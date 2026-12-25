# Setup

## Build

Node 20.19 or newer. `npm ci`, then `npm run check`. The static site is in `dist/`, the sign-in helper in `api/` and `server/`.

## Host: Vercel

`vercel.json` holds the build, routes, security headers and caching. The page may connect only to its own address and to `https://www.googleapis.com`. Vercel runs `api/google/[action].mjs` for the sign-in. A purely static host is not enough, because Google's long-lived sign-in needs a server-side secret.

| Setting on the host | Value |
|---|---|
| `GOOGLE_CLIENT_ID` | Client ID of the owner's Google project |
| `GOOGLE_CLIENT_SECRET` | Its client secret. Only here, never in the repository |

Redirect address to enter at Google: `https://<address of the app>/api/google/callback`, exactly.

Without the two settings the app works fully on one device; the Drive page then says that the connection is not set up.

Each web address has its own data on a device. Decide on the final address before real records are entered; with Drive connected, the records follow to a new address by themselves once its redirect address is entered at Google.

The Google project must be External and In production, because customers use the app. Personal mode lets only the project's owner sign in.

## Public pages

`/about`, `/privacy` and `/terms`, English and Urdu, are made at build time by `scripts/pages.mjs`. Google asks for them on a verified domain of the owner. `site-info.json` holds the provider's name, contact, host and the date in force; while name and contact are empty the pages say that they are not final. Everyone can read that file. When the code begins to handle data differently, change the page first (`tests/pages.test.ts` watches the main facts).

## Address

One address of the owner's own domain, settled before the first customer. Google wants the home page and the privacy policy on a domain the owner has verified and not on another company's platform, so `vercel.app` does not serve for customers.

The owner's steps are in `docs/GUIDE-ur.md`.

## Trial and licence key

`src/licence/config.ts`: product site-sathi from Coachpro Key Studio, prefix `SST`, fingerprint 3A19-0024-405C. 14 free days, then the lock. Make keys of the kind **device** with the code the app shows. One key opens all devices of one Google Drive, see `docs/SYNC.md`.

## Install

- Android Chrome: open the address, menu, Install app or Add to Home screen.
- iPhone Safari: Share, Add to Home Screen. The installed app has its own data, separate from Safari: connect Drive in the installed app.
- Edge or Chrome on a computer: the install symbol in the address bar.

Wait for **Offline ready** in Settings before the first use without a connection.

## Receiving shares from other apps (off)

Off until it was tried on a real Android phone. To try it, build with `SITESATHI_SHARE_TARGET=1 npm run build`.

## Updates

A new version downloads in the background and waits until the person presses Update now.
