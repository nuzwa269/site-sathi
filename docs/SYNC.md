# The exchange with Google Drive

## Sign-in

Google's code flow with a small function on the host (`server/google.mjs`). Read in Google's documentation on 2026-12-25:

- The token flow without a server gives access for about an hour and then needs a press by the person every time. That does not fit a phone on a building site.
- The code flow gives a long-lived key. Google requires a server with a client secret for it.

So: the person signs in once per device. The function seals the long-lived key (AES-256-GCM, key derived from the client secret) into a cookie of that browser: HttpOnly, Secure, SameSite=Strict, only this address. The page asks the function for a one-hour access key when it needs one and talks to Drive directly. The function stores nothing and sees no record.

A new sign-in is needed when the browser data is cleared, when access is removed in the Google account, when the app was not used for six months, or when the client secret is replaced. While a Google project is in status Testing, Google ends every sign-in after seven days; In production it does not.

Access asked for: `drive.file`. The app sees only files it made itself. Google counts it as non-sensitive: no security review, and no limit of 100 users once the project is In production. The app's name shows on Google's page after brand verification.

## Many customers

All customers use one address, one Google client and one sign-in helper. What keeps them apart:

- An access key from Google opens the Drive of the one account that agreed, and in it only this app's files. There is no key for several accounts and no list of customers anywhere.
- The helper keeps nothing between requests. It works only with the sealed cookie that came with the request, and cookies do not leave their browser.
- Records on a device belong to one Google account. If someone else signs in there, nothing is sent until the person decides.
- Device code, first day and key travel only inside one Drive.

`tests/customers.test.ts` runs six customers at the same time through the helper and the stand-in for Drive and looks into every file.

Shared by all: the client ID, so deleting the project or replacing the client cuts everyone off from the files in Drive (records on the devices stay, each customer then makes a new copy); the client secret, so replacing it asks everyone to sign in again; and Google's allowance, 1,000,000 units a minute for the project. An open app with nothing to do uses about 110 units every two minutes. Google keeps at most 100 sign-ins of one account for one client.

## In Drive

One folder, Site Sathi. In it:

- one file per device, `phone-<id>.sitesathi` or `computer-<id>.sitesathi`: all its records, compressed, with a checksum;
- every photo or file once, named by its SHA-256.

Files are found by a mark (`appProperties`), not by name or place. A device writes only its own file, so two devices cannot overwrite each other. Drive replaces a file only when the new content has arrived whole.

## One round

Read the other devices' files, join them with what is here in one transaction, write the own file, send photos, fetch photos. It runs at the start, six seconds after a change, when the connection comes back, when the app comes to the front, and every two minutes while it is open. A round can stop anywhere; the next one continues.

## Newer, older, or both

Each record carries `v`: which change of which device it contains. No clock decides what is newer. When both devices changed a record, the later one is used and the other is kept in a `clash` record. The page "Changed on both devices" shows both and lets the person choose. Both devices reach the same result, whichever joins first (`src/sync/merge.ts`).

| Case | What happens |
|---|---|
| Same record changed on both | Later version used, other one kept and shown |
| In the trash on one, changed on the other | Stays live, shown |
| Deleted for good on one, changed or used by new work on the other | Comes back, shown |
| Same number given out on both | The later record gets `-2`; an issued quotation keeps its number |
| Drawing issued, payment reversed, day marked on both | Counts once |
| No connection | Everything is kept here; the number of waiting changes is shown |
| Round interrupted | Continues next time; tested at every single request |
| First connection, both devices filled | The person is asked, then both are joined, nothing deleted |
| Backup restored on a device | Exchange pauses until the person agrees; deleted records then come back on both |
| Other device's file damaged | Not used, shown; that device writes it again |
| Own file or a photo deleted in Drive | Sent again |
| Folder in the bin, or gone | Shown, with one button to take it out or make a new copy |
| Drive full | Shown; everything stays on the device |
| Signed in with another Google account | Nothing is sent until the person decides |
| New phone or computer | Connects and gets everything; the old one can be taken off the list |
| Other device has a newer app version | This one waits for its update |

Photos whose records were deleted for good go to Drive's bin after a week.

## Licence on two devices

The device code, the first day and the key travel in the device files. Devices of one Drive account therefore have one code, one trial and one key. The first day is the earliest of all, so a second device does not start new free days. A key made earlier for the code of either device keeps working. Before a new device is connected it counts its own 14 days, because it cannot know about the other one.

## Limits

- All records of a device are sent again after a change (compressed, without photos).
- Changes meet only when both devices have had a connection with the app open. A closed app does not exchange anything.
- Nobody but the owner of the Drive account is protected against themselves: files changed by hand in Drive are recognised as damaged, not repaired from inside.
