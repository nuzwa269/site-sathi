# Data format and migrations

Site Sathi starts with the record format of BuildPocket ddd728f and adds `v` to every record and the record type `clash`. It opens backup files of BuildPocket (`.bpdb`, `.bpp`) and writes its own (`.ssdb`, `.ssp`), which BuildPocket refuses.

Version 1.0.0 is the first release: record schema 1, backup format 1. There is no older released format, so no migration is needed now.

- **Records**: `{id, type, rev, createdAt, updatedAt, deletedAt, h, lin, v, d}`. `h` is the content hash, `lin` the hashes this version grew from, used by the file merge to tell newer from diverged. `v` is the same for the exchange with Drive, see `docs/SYNC.md`. Issued revisions are immutable. Permanent deletion leaves a small marker so that a merge does not bring the record back unasked.
- **Containers**: `.ssdb` whole data set, `.ssp` one project with what it depends on. ZIP with `manifest.json` (versions, data set id, scope, counts, sizes, SHA-256 per entry), record files and attachments by digest.
- **Newer files** (higher schema or format) are refused with a message, never guessed.
- **Employees** (records `employee`, `attendance`, `wagePay`): new record types only. Nothing already stored changes, so the store stays at schema 1 and is not copied. A backup file that holds them is marked schema 2, so that an app from before asks for an update. Files without them stay schema 1. The next real change is schema 3.
- **Changing the schema**: raise `SCHEMA_VERSION` in `src/core/schema.ts`, add the step in `src/storage/migrate.ts`, add a test. The engine copies the data to a new store, migrates, validates links and counts, then switches; a failing step leaves the old store active (tested).
- **Storage types**: SQLite in OPFS after a real write test, otherwise IndexedDB. A backup moves between them. The app never switches type or starts empty silently.
