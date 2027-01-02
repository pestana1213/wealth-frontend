# Offline sync: decisions

Plan 3 (offline sync) gave the frontend items F2 to F5. On 2026-12-13 the owner told Claude to "do everything, make decisions and document that". This file lists the decisions taken without the owner, so each can be checked or reversed. The spec is `docs/superpowers/specs/2026-12-05-offline-sync-design.md` in wealth-service.

## Process

- **F3 and F5 were merged without the owner's review.** The plan gates both on review. The owner delegated the decisions instead. Each was merged after CI, every live test against the running service, and a test on the Android emulator.
- **F3 to F5 were written in parallel, one worker per item, then merged by Claude.** F3 and F4 both added a migration 3. F4's `transactions.device_id` stayed 3, since F4 merged first. F3's `recurring.pending_reason` became 4.

## Backups (fixed on main as #13)

- **A backup may leave out a nullable column, which imports as null.** Before this, a backup made before migration 2 read as "damaged". F3 and F4 each add a nullable column, which would have broken backups again. A missing required column, or an unknown one, is still refused.

## F3: the "Couldn't sync" list

- **The offline banner is folded into the header pill.** The spec gives the connection state one small indicator. The banner took a row on every screen for as long as the server was away.
- **The pill shows only when it has something to say:** offline, syncing, waiting or refused. It never shows in local mode.
- **"Syncing" never replaces "offline".** Otherwise the pill would blink every 10 s while the server is away.
- **Redo opens a filled form** for movements, for account, bucket, goal, asset and valuation edits, and for confirm and skip.
- **These changes offer Discard only:**
  - reversals, archives and deletes, which have nothing to edit;
  - account, bucket, goal and asset creates, which the server mostly refuses as dependants of another refusal;
  - recurring creates and edits, because the schedule form is the largest;
  - new valuations.
- **Dependants go with their parent,** on discard and on redo. They name a record that will never exist, and a redo creates a new id.
- **A redo is based on the version on screen,** since the person has seen both values. A redo the copy refuses keeps the refused change. A redo edit that changes nothing discards it.
- **A redone movement can't become a recurring:** the repeat switch is hidden.
- **The reason the AUTO job could not record an occurrence** shows on the due item, with no confirm or skip buttons, because the server refuses both for AUTO. The snapshot has no `pendingReason` yet, so the pull asks `/v1/recurring/due` when an AUTO recurring is due.

## F4: staying current

- **A round runs every minute** while the app is visible, signed in and in server mode. It is a `setTimeout` chain restarted after each round, so rounds never overlap. While offline only the 10 s retry runs.
- **History says "This device" or "Another device"** (pt: "Este dispositivo", "Outro dispositivo"), because the server stores no device names. It shows nothing when the id is null: movements from before devices were tracked, and those the AUTO job records.
- **The snapshot is about 2.3 MB of JSON at 5 000 movements.** At one pull a minute that is about 136 MB per hour on mobile data, so wealth-service now gzips JSON responses (about a tenth of the size, measured live). The owner commits that change.

## F5: moving local data to a server

- **History replays in the order the device created it,** not by date. Each movement keeps its own date. The server checks a balance as it stands when a movement is recorded, so a spend dated before the income that paid for it, but recorded after it, is refused in date order.
- **A bucket opens at its first adjustment, and later corrections replay where they happened.** Adding every correction into the opening can make the opening negative, which the server refuses. Accounts still open at the sum of their adjustments, since an account may go negative.
- **Order of the move:**
  1. Accounts, buckets, goals and recurrings.
  2. History.
  3. The recurrings' final values and next dates, then archiving.
  4. Deletes and the switch to AUTO.

  The AUTO job therefore starts only at the end.

- **Recurrings are created in CONFIRM mode, then switched to AUTO,** so the server's job records nothing during the move.
- **A schedule changed after occurrences were recorded on the old one is not moved.** The preview refuses the move and names the step.
- **A reversal of a confirmed or AUTO occurrence finds the movement's id in a pulled copy,** because only the server knows that id. This needs no server change.
- **The preview rehearses every step on the server copy** in a transaction it rolls back, and compares the result with the device field by field. The same comparison runs after sending.
- **Progress lives in the server copy's `meta`** and is written in the same transaction as each batch of 250 steps. A resumed move uses the plan stored when it started, so changes made in between are not moved, and the final comparison reports them.
- **The app stays in local mode until the person taps "Use my server now"** on the result. The move is offered in Settings, in local mode only.
- **Deleted goals are not moved.** Deleted recurrings move only if they recorded movements, and are deleted at the end.
- **Two fixes outside F5:**
  - The sender reads only the oldest waiting change. It used to load every waiting change to take one, which made a 5 000-change backlog take 16.7 s instead of 1.7 s.
  - A pull drops a movement's link to a recurring the snapshot lacks. The service database has no foreign keys, so a deleted recurring left its id behind and every later pull failed.

## F9: device checks after F5 (plan 5)

- **Back on the move screen is "Not now", and does nothing while the app checks the server or sends.** The page keeps Android's one back listener, because Capacitor calls every listener, so a second one could not stop the page from leaving the app. A screen that replaces the page takes the button with `useBack` (`lib/back.ts`). Ordering by mount was rejected: React runs a child's effects before its parent's, so a cold start into a move would put the page's handler on top.
- **A move that sent everything but still differs can end on the server.** Before, "Try again" compared the same data again, and reopening the app refused the move at the preview, so the person could only stay on the device. Now a plan with every step queued goes on to send and compare, and a difference after sending offers "Use my server anyway", which forgets the plan. The device keeps its copy either way. Differences found before sending still stop the move.
- **A move crossing midnight needs no rule of its own.** The window is the few seconds between the last switch to AUTO and the final comparison. If the server's job records an occurrence in that window, it shows as a difference, and "Use my server anyway" covers it.
- **Measured on the emulator, 5 000 movements (5 025 steps):** checking the server, which plans and rehearses the move, took about 8 s. Copying took about 27 s. Sending took about 5 minutes: one request per step, about 60 ms each. In Node against the local service, sending took 31.5 s. Killing the app at 2 750 copied steps and reopening it went on from 2 750, and the server ended with each movement once.
- **Not measured: the same move in a browser,** where each batch saves the whole database to IndexedDB. This machine has no browser to drive.

## Spent goals in a move (goal completion)

The design is `docs/superpowers/specs/2026-12-31-goal-completion-design.md` in wealth-service.

- **The expense a goal was completed with replays as `completeGoal`, at the expense's place in the history,** with its own id, amount, category, description and date. The description is always sent. The server's default is the bucket's name, which may have changed since.
- **Only the link a live goal has now makes a completion.** The expense of a deleted goal, or of a goal reopened since, replays as a plain expense. A reversal made from History replays as a reversal, after the completion.
- **A completion without an expense goes after the history and before archiving,** because it moves no money and an archived bucket refuses it. Photos follow it, before anything is switched to AUTO, so slow uploads happen while the AUTO job still has nothing to record.
- **Photo bytes are copied to the server's files when the move starts, before any step is queued, and again on a resumed move.** Files that no change names yet can be deleted when the app next opens. The device's rows and files are only read.
- **A photo with no file is left out instead of stopping the move.** The preview says how many there are, and neither comparison counts them. If the file goes missing between two tries, the stored plan's step for it is passed over.
- **The preview counts achieved goals and photos,** and the comparison checks each goal's completion date and expense, and each photo's goal. It does not compare bytes, because a pull does not carry them.
- **The stored plan keeps its format,** so a move started by the version before this one resumes. As with any change made between two tries, a goal completed in between is not in that plan: with steps still to copy, the preview refuses the move as different.

## F11: categories

- **Migration 6 makes `transactions` and `recurring` again,** because SQLite cannot change a CHECK. Foreign keys stay on: the plugin turns them on when it opens a database, and `PRAGMA foreign_keys` does nothing inside a transaction. So the rows are set aside, the tables emptied from the referring side up, made again, and filled from the referred side down, all in the migration's one transaction.
- **A category change waits behind its movement's create and is never folded into it.** The create may have reached the server with its answer lost, and a repeat of it does not change the category. If the create is refused, the change is refused with it, and redoing the create takes the last category chosen.
- **A confirmed occurrence gets an id on the device that is never sent.** The server makes its own and answers with it. The copy and the changes still waiting then take the server's id, in the same transaction that removes the confirm. If the answer was lost, the next pull finds the movement by recurring and occurrence. This also makes the reversal of an occurrence confirmed offline arrive.
- **A category change is not offered on a reversal,** which counts in the year under its original's category. A move does not compare a reversal's category for the same reason.
- **The year chart opens one group in place** instead of adding a third level, which does not fit its labels at 360 px. The app is at most 560 px wide everywhere, so there is no wider layout.

## F12: holdings and the Portfolio

The design is the F12 and S13 part of the plan in wealth-service.

- **Migration 7 only adds:** the `assets` table, and `version` and `lines` on `account_valuations`. No row is written again, so the history of values cannot change. The spec calls it migration 6, which categories took first.
- **A valuation's lines are text in its own row,** in one fixed order, so two equal breakdowns are the same text and an edit of the value and its lines is one write. No foreign key can check the asset ids inside it. The rules check them on every write, and a backup whose lines name an asset it does not hold, or add up to more than the value, is refused as damaged.
- **Values pulled before this version have no version until the next pull.** An edit made before then is sent without one, so the last change wins, as for anything else with no version.
- **New assets are created when the value that names them is saved,** not when they are typed, so a form left halfway leaves nothing behind. Their ids are made in the form, so trying again after a failure makes none twice.
- **The value follows its assets until it is typed.** What the last value had not broken down is kept meanwhile, so raising one asset by 10 raises the value by 10. Once typed, the value stays and the remainder moves.
- **The old value of a correction is shown before saving and kept nowhere** (the owner's decision). The correction is sent with the version that was reviewed, so it never replaces a value the person did not see.
- **The Portfolio counts each account with a recorded value, at its latest one,** the same accounts as the dashboard's market gain. Investment accounts with no value are named in a note instead of counted at their balance. The screen and the image say the date of the oldest value.
- **Cash is what the assets of the cash class are worth.** With nothing broken down the figure is left out, because nobody has said whether any of it is cash.
- **An asset's colour is its place in the whole portfolio,** so it is the same in the chart, in each account and in the forms, and neighbours in the chart are always neighbours in the palette, whose order was checked for colour blindness. It can change when the order of the largest assets does. The list beside the chart names every slice.
- **The chart draws the five largest assets and "Others",** and stripes what is not broken down. Two greys side by side would read as one.
- **In percentages nothing on the screen or in the image is an amount,** and the market value itself is left out. The profit is a percentage of what was put in, the rest of the market value.
- **Portfolio opens from a row in the Accounts tab,** shown once there is an investment account, and not from Home.

## Found on the device

- **The pull-to-refresh circle sat over the header on Android** (on main since before F2). Its CSS multiplied a length by an angle, so Android's WebView dropped the whole transform. `--pull` is now a plain number.

## Open

- **wealth-service:** add `pendingReason` to the snapshot's `RecurringItem`. Once it is there, the extra request to `/v1/recurring/due` stops by itself.
- **wealth-service:** the local dev database had migration 019 recorded as run without its columns, which broke the AUTO job. Claude added the columns by hand. A database that shows the error `column d.auto_run does not exist` needs the same fix.
