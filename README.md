# Site Sathi

Field notebook for construction, carpentry, furniture and renovation work, for one person with one phone and one computer. It works without internet. Records, photos and files are kept on the device and in the person's own Google Drive, and both devices show the same.

Site Sathi started as a copy of BuildPocket (commit ddd728f). It is a separate app with its own name, storage and licence. BuildPocket is not changed by anything here.

- State of the work, for whoever continues it: `PROGRESS.md`
- Google and Vercel set-up, step by step in Urdu: `docs/GUIDE-ur.md`
- Build, hosting, settings: `docs/SETUP.md`
- How the exchange with Drive works and what it does in each bad case: `docs/SYNC.md`
- How to use the app on site, backup and recovery: `docs/FIELD-GUIDE.md`
- Data format and versions: `docs/MIGRATIONS.md`

```
npm ci
npm run dev       # development, without Google
npm run check     # lint, build, all tests
npm run preview   # serves dist with the hosting rules and the sign-in helper, http://localhost:4173
```

Source layout: `src/sync` the exchange with Google Drive. `server` and `api` the sign-in helper, the only code that runs on a server. `src/core` exact numbers, units, money, record types. `src/media` the one admission policy for files. `src/storage` SQLite (OPFS) and IndexedDB behind one contract. `src/backup` .ssdb/.ssp files. `src/domain` business rules. `src/docs` documents as PDF, XLSX, CSV. `src/ui` screens. `src/sw` service worker. `src/i18n` Urdu texts; the English text is the key.

No key, client ID, secret or token belongs in this repository. The licence values in `src/licence/config.ts` are public: they can check keys, not make them.
