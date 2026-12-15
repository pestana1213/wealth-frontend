# Screenshots

The screenshots in the main README. They were taken on the Android emulator, 1080 by 2400, from the debug build, in local mode, on 15 December 2026.

The data is made up. `test/docs/demo-backup.test.ts` builds it through the local store, so every balance comes from the ledger. To write it as a backup file:

```sh
DEMO_BACKUP=/tmp/wealth-demo.json npx vitest run test/docs/demo-backup.test.ts
```

Then copy the file to the device and import it from Settings, Import a backup. The data is dated around 15 December 2026, so take the screenshots on a device whose clock shows that day: Gym is due on the 12th, and Home shows Salary 10 days ahead. Without `DEMO_BACKUP`, the test only checks that the data still builds.

Save each screenshot as a JPEG, 540 pixels wide, under the name the README uses.
