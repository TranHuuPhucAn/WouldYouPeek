# Would You Peek?

A Valorant decision-practice app for advanced players. Watch a professional player’s POV, make a choice at a paused moment, then watch the continuation and read conditional analysis. The demo contains three approved moments from TenZ’s ranked stream on Bind.

Matching the pro and making a defensible decision are separate outcomes. Creators can author, review and publish their own scenarios and assemble them into ordered playlists. Explanations distinguish creator-written or AI-assisted analysis; the original demo retains its AI-authored attribution. Observable facts and missing context remain separate from interpretations.

## Test a Vercel branch preview

Open a preview deployment of any Git branch except `main`, `dev`, or a branch starting with `login/`. The app opens as a sample creator using data saved in that browser. Vercel supplies the environment and branch name. Production and the excluded branches use the regular sign-in flow.

Open **Creator** to edit the sample draft, save it, complete its review checklist, and publish it. Open the published scenario in **Library**, finish a practice session, and check **History**. Saved edits and sessions survive a refresh at the same preview URL. A new deployment URL can start fresh. These workflows run without Supabase or Turnstile. Recorded clips use YouTube.

## Run locally

Install **Node.js 24.x**, npm, **FFmpeg** (including `ffprobe`), and a running **Docker Desktop** (or compatible Docker runtime). On macOS, `brew install ffmpeg` supplies the video tools; on Ubuntu, use `sudo apt-get install ffmpeg`. The Supabase CLI is pinned in the project’s development dependencies; a global installation or hosted Supabase account is unnecessary for local development. Local development uses no paid services or AI APIs. The full verification suite additionally requires **age** for real backup-encryption tests (`brew install age` or `sudo apt-get install age`).

```sh
git clone https://github.com/TranHuuPhucAn/WouldYouPeek.git
cd WouldYouPeek
npm ci
npm run db:start
npm run db:env
npm run media:setup
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). The first database start downloads local service images and applies the migrations and demo seed. The local helper verifies the database container belongs to this checkout before enabling uploaded recordings. `db:env` creates an ignored `.env.local` using the local API URL, public key, application origin and `WYP_DEPLOYMENT_MODE=local`; it never writes an administrator key into the application environment. `.env.example` documents local and hosted settings.

In a second terminal in the same project, start the uploaded-video validator:

```sh
npm run media:worker
```

This process checks uploaded file format, size, duration and codecs using `ffprobe`. It does not identify gameplay moments or generate questions. `media:setup` writes an ignored, restricted `.env.media-worker.json` credential valid for eight hours; rerun it and restart the worker when it expires. `npm run media:check` checks local prerequisites. The web app never receives the validator credential. YouTube scenarios continue working while the validator is stopped; new uploads wait for validation.

**Home** is your film room: resume unfinished practice, explore a featured published moment, study players with accurate scenario counts, and discover playlists and more scenarios. Scenario Cards open the selected Scenario. Playlist Cards open the collection. Guests and players with empty History can open the Tutorial from the TenZ Decision Point frame above Featured moment, including while awaiting email verification. Tutorial stays in the main navigation after a player starts a Scenario. Account-specific links lead to verification, creator access or the Creator workspace. Home uses the live catalogue and keeps healthy sections available when an individual content or saved-progress read fails.

Open **Library** to browse existing scenarios grouped by player, search player names, and view a player's scenarios. The three original TenZ moments are available individually. Open a Scenario Card or shared link to read the situation and source credits. Signing in and starting a Scenario keep it in the Library. Only starting an attempt changes its Untouched status.

Switch to **Playlists** to carry your player name or alias search into a single row of ordered collections. Use the arrows or scroll to see more. Select a player name to see their Playlists, or open the Playlist to see the full sequence and public credit. A mixed-player collection always plays every Scenario in order. The curated TenZ starter groups the three original moments under a Would You Peek editorial credit.

Choose **Start Scenario** on a Scenario or **Sign in to play** on a Playlist, then register with an email and a password of 8–128 characters including uppercase, lowercase, a number and a symbol. Open the confirmation email in the [local email inbox](http://127.0.0.1:54324), follow its link and press **Verify email**. Opening or scanning the link alone does not consume it. Verification returns you to the selected detail; resend keeps that destination too. These local emails are captured; no real email is sent. Password-reset messages use the same inbox and an explicit confirmation before setting the new password.

Use **Forgot password?** on Sign in or **Change password** in Account settings to request a reset link. After **Continue to reset password**, finish in the same browser within 15 minutes. The app accepts one password update per confirmed link. If the update fails after submission, request a fresh link. Success takes you to Account settings.

**Supabase migration warning.** Apply `20261220002500_password_recovery.sql` before deploying these forms. Two triggers on `auth.users` and `auth.sessions` link a consumed recovery token to the new session in the same Auth transaction. The private grant stores only account ID, session ID and expiry. Check this flow when upgrading Supabase Auth. The grant protects the app’s reset action. Supabase Auth controls its own direct password-change API.

After verification, press **Start Scenario** to begin a fresh attempt. The recording opens in place and plays up to the Decision Point. Uploaded recordings use their own proportions when the browser can read their dimensions before starting. Otherwise the opening frame is 16:9 and fullscreen uses the recording’s proportions. If your browser pauses playback, press **Play setup** to continue in the same attempt. Select an answer card and **Lock in your call**. Replay setup keeps your selection. The answer is saved before the pro’s continuation plays; analysis appears below after that continuation finishes. The debrief separates your decision assessment from whether you matched the pro, with expandable conditions, risks and other choices. If playback is blocked or unavailable, use **Read saved analysis** to continue reviewing your saved choice. **Finish session** completes the review.

Verified players can start or resume the three-Scenario demo at `/demo`.

Home and Library offer **Continue your session** when you have unfinished practice. Leaving a page keeps the session resumable. **End session early** permanently closes it after confirmation and preserves submitted decisions in History, labelled **Ended early** with the saved count. Unanswered scenarios receive no saved answer or continuation access through that ended session. A session with no saved decisions can also be ended. Once every decision is saved, use **Finish session** instead.

Refreshing an unanswered scenario restarts setup; reopening a saved answer shows its analysis immediately without autoplay. Completed and early-ended recaps offer optional setup and continuation replay for saved answers, with only one video active at a time. Replaying either clip preserves your saved answer. **Replay Scenario** starts the current Scenario again at Setup and clears its saved choice. A standalone replay resets the start date in the same slot. A Playlist replay keeps the Playlist’s start date, position, and earlier choices. Unsubmitted selections and video time are not persisted. Opening an end confirmation pauses playback; closing it does not resume the video or cancel a request already submitted.

A playlist uses the same saved flow with **Next scenario** between items and **Finish session** at the end. Each player can have 50 unfinished sessions. A whole playlist occupies one slot, including during final review. Starting the same playlist resumes its saved version. At capacity, open History to resume a run, finish it, or end it early. If a playlist changes after its preview loads, refresh the preview before starting a new run. From a completed Playlist’s recap, **View latest playlist** opens its current preview. In History, Replay starts a fresh run of a completed Playlist. If that Playlist already has an active run, you can resume it or confirm closing it before replaying. History retains each run’s original order, versions and credit.

Under **Account**, any verified learner can enable creator access. Creators retain learner access. In **Creator studio**, choose **New scenario**, paste a YouTube watch or share link and select **Use this video**. The player uses YouTube’s current volume and pauses as soon as playback starts. You may hear a brief sound. If your browser blocks autoplay, press **Play** in the YouTube player. Check the video title and channel or enter them yourself. The publication date is optional. Enter the player, agent, map, score before the round, match type and side. **Current Score** updates the round automatically. Go to **Mark and review** and back to revisit these details. Until you choose **Create scenario**, unfinished work stays in this browser under your account. Return through **New scenario** to resume.

Confirm all three marks. Replaying the clips is optional. Complete the remaining sections, then choose **Create scenario** in **Continuation and Result**. If confirmation is interrupted, retry with the same answers. Once the private draft is confirmed, choose **Edit draft** or **Review scenario**. Publication still requires a separate review.

To look up the title, channel and publication date, set `YOUTUBE_DATA_API_KEY` on the server with a key restricted to [YouTube Data API v3](https://developers.google.com/youtube/v3/getting-started). The app requests only those three fields for the selected video. Without a key or when the lookup fails, the form keeps any title and channel available from the embedded player. All three fields remain editable.

Choose **Edit draft** on an existing scenario to change its source, context, choices or analysis and explicitly save. Incomplete drafts can be saved. Preview uses only the saved draft and does not create a learner session.

**Videos** shows **Coming soon**. Use a YouTube link for new recordings. On sites that support uploaded media, existing uploads still play in saved drafts, Creator Preview, published scenarios and saved practice. Choosing **Replace with YouTube link** in a saved draft removes the upload from the working copy. You can’t select it again in Studio after saving the change.

In the scenario editor, watch and seek through either source, then use **Set setup start**, **Set decision pause**, and **Set continuation end**, or enter precise timestamps. You choose every moment; there is no automatic extraction. Marking changes the working draft until you save. Replacing a source asks for confirmation and clears its old timing marks and media descriptions. One uploaded recording can support several scenarios without duplicating its bytes.

When the draft is complete, preview it, review the source and explanations, and record the checklist. **Publish** makes that exact reviewed content visible in **Library**, under the source player's name. The editor suggests existing player names; case and whitespace variants share one player group. Drafts do not create public player entries. Learners can pause one Scenario and start another. History opens each run at its saved position.

Editing a published scenario leaves its previous version available until a new reviewed version is published. Content changes invalidate the review. **Unpublish** removes the scenario from discovery and new starts; existing sessions and history retain their original version. Republishing requires another review. Creator review is self-review; the separate operator controls below handle reported problems.

To create a playlist, open **Creator → Playlists**, enter a title and optional description, and select up to 20 distinct scenarios you own and have published. Mixed players are allowed. Use **Move up** and **Move down** to set the order, then explicitly save. Empty/incomplete drafts remain private. A playlist references existing scenario versions and never duplicates uploaded video bytes.

Set a public creator name under **Account** before reviewing a playlist. Names are 2–50 characters and are never derived from account emails. Review requires a title of 1–120 characters and 1–20 scenarios; descriptions allow up to 1,000 characters. Review the saved selections, sequence and credit, record the checklist, then publish. Later draft edits stay private until republished. Each publication freezes its title, order, source versions, included players and credit; a later name change affects future publications only.

New scenario versions do not silently update playlists: choose **Update to latest** in the playlist draft when desired. Withdrawing any included scenario blocks affected playlist publications from discovery and new starts. Restoring that scenario alone does not restore those playlists; review and publish the collection again, retaining or updating its selected versions. Playlist **Unpublish** also stops new starts. Existing saved sessions remain available throughout. Creator review is self-review; creator labels do not imply endorsement by the featured pro.

**Report a problem** is available beside the situation before starting, during practice and in saved-answer reviews. Sign in and verify your email to submit a report about video availability, pause/spoiler timing, context, analysis or inappropriate content. Reports identify the version you actually viewed; an updated public version requires explicit confirmation before retargeting. Details are limited to 2,000 characters, with an explanation required for Other. Accounts can submit five new reports per rolling hour and have one open report per version/category. Duplicate reports return the existing reference without appending new text. Reports do not automatically hide content or send email.

An explicitly provisioned operator can open **Account → Review scenario reports**. The queue distinguishes open and resolved reports; details show the reported version, its explanation, the current publication and optional setup/continuation playback. Only one preview plays at a time. **Resolve** and **Hide/Restore** are separate actions. Creator enrollment does not grant operator access, and private report text and operator notes are not shown to creators.

Hiding removes a scenario from public discovery and new starts, including dependent playlists. Existing owned practice and answered History remain available. Creators see a separate **Hidden by operator** notice and its reason; editing or republishing cannot clear that hold. Restoring a hold does not publish a withdrawn scenario. Creator playlists require review and republication after a source is restored; the editorial starter playlist uses the maintenance procedure described below. Previously issued short-lived upload URLs and the original public YouTube recording are not erased by hiding.

If upgrading an existing local installation, preserve your accounts and scenarios by applying only the pending migrations. Restart the project’s Supabase services to load the current local service and email configuration; stopping retains local data:

```sh
npm ci
npm run db:stop
npm run db:start
npm run db:migrate:local
npm run db:env
npm run media:setup
npm run dev
```

YouTube playback requires an internet connection. Use `127.0.0.1:3000` consistently: auth callbacks and mutation-origin checks are configured for that address. If changing the port or hostname, update `NEXT_PUBLIC_APP_URL` in `.env.local`, `auth.site_url` and `auth.additional_redirect_urls` in `supabase/config.toml`, then restart the app and local services.

Stop the web server with `Ctrl+C`; stop local services with `npm run db:stop`. After applying the 9A/9B migrations, run the updated app and reload existing tabs. The old M9 client cannot interpret ended sessions; reverting app code alone is not a compatible rollback after early-ended records exist.

Stopping preserves database volumes. Starting again restores accounts and sessions. **`npm run db:reset:local` deletes local accounts, creator content and progress**, recreates the development database and seeds the three demo scenarios. It is unnecessary for normal upgrades or verification.

To serve an optimized build locally, keep Supabase running and use:

```sh
npm run build
npm start
```

## Operator maintenance

Operator access is provisioned manually for a verified account you control. Creator enrollment and the application cannot grant it. These commands target the normal local project; first confirm the container's workspace matches this checkout:

```sh
docker inspect supabase_db_would-you-peek --format '{{ index .Config.Labels "com.supabase.cli.workdir" }}'
docker exec -it supabase_db_would-you-peek psql -X -U postgres -d postgres -v ON_ERROR_STOP=1
```

In `psql`, run `\conninfo`. Find the intended account UUID under **Authentication → Users** in [local Studio](http://127.0.0.1:54323), then replace the placeholder and confirm the returned email and verification date:

```sql
\set operator_user_id 'REPLACE_WITH_VERIFIED_ACCOUNT_UUID'
select id, email, email_confirmed_at, deleted_at
from auth.users where id = :'operator_user_id'::uuid;
```

Grant or restore access using that same UUID. This refuses missing, unverified or deleted accounts and leaves learner/creator access unchanged:

```sql
begin;
select set_config('wyp.operator_user_id', :'operator_user_id', true);
do $$
declare target uuid := current_setting('wyp.operator_user_id')::uuid;
begin
  if current_user <> 'postgres' or session_user <> 'postgres' then
    raise exception 'Use the trusted postgres connection';
  end if;
  if not exists (select 1 from auth.users where id = target
      and email_confirmed_at is not null and deleted_at is null) then
    raise exception 'The exact account must exist and have a verified email';
  end if;
  insert into private.operator_memberships(user_id) values (target)
  on conflict(user_id) do update set granted_at = now(), revoked_at = null;
end $$;
commit;
```

Refresh **Account** to see **Review scenario reports**. To revoke access, reconnect to the same local database, set `operator_user_id` to the exact account UUID again, and run:

```sql
update private.operator_memberships set revoked_at = now()
where user_id = :'operator_user_id'::uuid and revoked_at is null
returning user_id, revoked_at;
```

Revocation takes effect for new operator requests after the update commits. Existing signed video URLs can remain usable for up to 300 seconds; independent creator and learner permissions remain valid. Keep actual account identifiers and connection credentials out of tracked files.

### Republish the editorial starter after a restore

Restoring a source does not automatically reactivate its playlists. Creator playlists use their normal review/publish flow. The fixed editorial starter requires an explicit review and [maintenance script](supabase/maintenance/republish_editorial_playlist.sql), run by the operator through the trusted local database connection above.

After resolving the source issue and restoring visibility, inspect the starter's current publication and dependencies in `psql`:

```sql
select p.current_version as expected_publication_id,
  jsonb_agg(jsonb_build_object(
    'scenarioId', s.id, 'scenarioVersion', v.content_version,
    'availabilityGeneration', private.current_scenario_availability_generation(s.id)
  ) order by i.position) as reviewed_sources,
  bool_and(private.scenario_publicly_available(s.id)
    and private.playlist_version_media_ready(v.id)) as sources_ready
from public.playlists p
join private.playlist_version_items i on i.publication_id = p.current_version
join public.scenarios s on s.id = i.scenario_id
join public.scenario_versions v on v.id = s.current_version
where p.id = '7ecf3523-18cb-5cbe-a307-5b5cd43d1836'
group by p.current_version;
```

Review the actual source moments and explanations; `sources_ready` only checks availability. The JSON must contain exactly `scenarioId`, `scenarioVersion` and numeric `availabilityGeneration` for each item, ordered `bind-clove-utility-window`, `bind-clove-smoke-contest`, then `bind-clove-advantage-reset`. Copy the reviewed values, exit `psql` with `\q`, and replace every placeholder below. Run from the project root:

```sh
docker exec -i supabase_db_would-you-peek psql -X -U postgres -d postgres \
  --single-transaction -v ON_ERROR_STOP=1 \
  -v playlist_id=7ecf3523-18cb-5cbe-a307-5b5cd43d1836 \
  -v expected_publication_id='REPLACE_WITH_CURRENT_PUBLICATION_UUID' \
  -v reviewed_sources='REPLACE_WITH_REVIEWED_JSON_ARRAY' \
  -v reviewed_by='REPLACE_WITH_REVIEWER_NAME' \
  -v review_reason='REPLACE_WITH_REVIEW_REASON' \
  -f - < supabase/maintenance/republish_editorial_playlist.sql
```

Keep `--single-transaction`. The script checks the fixed target, original order, current source versions, availability generations and media readiness under locks, then creates a new immutable publication. It preserves older publications and saved sessions. Save the emitted JSON and successful commit as local maintenance evidence. Stale inputs, hidden/withdrawn sources and a repeated invocation using the old publication ID are rejected; inspect and review again instead of changing historical rows. This script never runs automatically.

## Verify

When code tests alone cannot establish a locally reproducible acceptance criterion, the reviewer must personally run `npm run test:ci -- --review <ticket.md>` and exercise that criterion with the Playwright CLI skill in the ticket’s scoped browser. This applies to marked **Browser proof** criteria and any the ticket author missed. Record each action and observed result. If the reviewer cannot observe the outcome, leave that criterion unverified and name the blocker. [Ticket format and review commands](#review-a-ticket-in-the-running-ci-app)

During implementation and review, run the affected tests and typecheck. Once review is complete and any fixes are committed, run the full local CI suite once from the clean working tree. The runner copies the source at startup, so report the commit tested alongside the result.

```sh
npm run test:ci
```

Keep Docker running. The full command creates an ignored `.wyp-test-work/<run-id>/` source copy, installs dependencies there, and starts a uniquely named disposable Supabase project. It automatically reserves eight local ports and prints the assigned API, database, inbox and app addresses. If another process takes a port during startup, CI retries with a fresh set and leaves that process running. The test app uses `localhost` to isolate browser auth cookies from your development app at `127.0.0.1:3000`.

All clones and worktrees for your OS user share four CI slots by default. To change the limit, create `~/.would-you-peek/ci/` and write one positive integer to `~/.would-you-peek/ci/limit`. Remove the limit file to restore four. A lower limit leaves active runs alone. Each invocation copies its sources immediately and waits for capacity before installing dependencies or starting services. Builds, idle reviews and retained projects count toward the limit. A slot stays reserved through teardown, including failed cleanup. The local registry is `~/.would-you-peek/ci/runs.sqlite`.

Run `npm run test:ci -- --status` from any checkout to see active, retained and waiting runs, their IDs, elapsed seconds, queue positions and checkout paths. Inspection uses no slot. A run marked `preparing` is still copying files and already has its place in line. Waiting runs keep their original source and review page list. The terminal updates your position until your turn arrives. Runs start automatically in arrival order with no wait timeout. Press Ctrl+C while waiting to remove your request and its snapshot.

The runner first verifies additive upgrades from milestone three to four, four to five, five to six, and six to seven, preserving accounts, creator drafts, review digests, player mappings, immutable versions, uploaded bytes and references, saved sessions and command receipts. The M7 check also proves the curated playlist is added without reseeding existing data. Additional populated upgrades verify M9 → 9A session ending and 9A → 9B reports and visibility controls, including active, completed and ended history, command retries and real uploaded bytes. The M10 upgrade proves hosted upload denial and preservation of local media/history. It then resets only its disposable database, verifies fresh hosted readiness, rehearses encrypted PostgreSQL backup/restore in two owned scratch databases, enables uploads through the validated local helper, generates small original video fixtures, starts its scoped media validator, and runs seed/type drift checks, unit/component tests, PostgreSQL pgTAP tests, real Auth/Data/Storage API integration tests, type checking, a production build and actual Next.js HTTP tests. It stops its own app/validator and removes only its owned test services, volumes and workspace, including on ordinary cancellation. Your development database, video library, `.env.local` and `.next` are untouched. Failure diagnostics are stored under ignored `test-results/` when available.

`npm test` runs fast backend/frontend tests; `test:backend` and `test:frontend` select a suite. `npm run test:scripts` checks isolation, cleanup and pipeline failure handling without Docker. Database, integration and HTTP suites refuse the normal development project and hosted targets; run them through `test:ci` so publication fixtures remain isolated. Test administrator credentials are never passed to the web app. Administrative public-table fixtures use the ownership-validated disposable PostgreSQL connection; ordinary browser/API assertions retain their scoped clients. The recovery rehearsal uses real `pg_dump`, PostgreSQL COPY and age encryption, checks every restored table plus password hashes, history and permissions, and refuses a target populated during preparation. It models remote transport and provider schema comparison; actual hosted login and provider recovery remain separate release acceptance checks.

New and waiting runs automatically retry cleanup when an owner exits unexpectedly. Status shows `abandoned` for an exited owner and `unknown-owner` when the runner cannot check the process. A live review can stay idle indefinitely. If recovery warns about a run ID, check its workspace, child processes and original Docker daemon. The runner preserves unverified resources and holds any occupied slot until it can confirm cleanup. Older checkouts may lack recovery records and require manual inspection.

For local investigation, `npm run test:ci -- --keep` stops the app and validator after success or test failure and keeps the disposable database and workspace. Cancellation still requests cleanup. The command prints the run ID and release command. Each retained run occupies one slot until cleanup finishes.

Run `npm run test:ci -- --release <run-id>` from any checkout using the same Docker environment, even at full capacity. Use the ID printed by CI or shown as retained by `--status`. Release verifies ownership before stopping the project and checks that services, volumes and networks are gone before removing the workspace and returning the slot. If verification fails, check the workspace and Docker environment before retrying.

Older `legacy-kept` runs lack the ownership record required for automatic release. Inspect them with the original checkout before taking further action.

### Reproduce the concurrent CI trial

The [December trial results](CI-TRIAL.md) include the browser checks and failures observed under load.

Run this separately from CI with Docker running, the default four slots and an empty `--status` report. Use two clean worktrees at the same commit. Record their paths, revision, start and finish times, run IDs and exit codes. These runs apply existing migrations and write fixtures to disposable databases.

1. In two interactive terminals in the first checkout, follow [the review procedure](#review-a-ticket-in-the-running-ci-app) with separate tickets allowing only `/` and only `/library`. Use absolute ticket paths if needed. In each attempt, open the allowed page with `goto` and take a snapshot. Check Featured Moment and Search players respectively. Use `tab-new` with the other route to verify denial, then `tab-select 0`.
2. Once both browsers respond, start `npm run test:ci` in each worktree. Check for four active IDs with `npm run test:ci -- --status`, then start a fifth ordinary run. Check position one and use `docker ps` to confirm it has no services. While both suites run, fill Search players, check the unchanged homepage, reload it and verify the Library snapshot retains the text.
3. Watch status through the first exit. Check that the waiter advances automatically after cleanup. Reload Home and edit the Library search again. Finish each review with its own `done` and wait for both teardowns. Check all three ordinary exit codes independently.
4. Repeat with fresh reviews. Once the fifth run waits, press Ctrl+C in one active ordinary suite with services running. Record cancellation separately. Check that only its resources disappear, the waiter advances and the other suite progresses. Repeat the browser checks and finish both attempts independently.
5. After each round check status, both `.wyp-test-work/` directories, `docker ps -a`, `docker volume ls` and `docker network ls` for leftover run IDs. Preserve unrelated resources.

For a comparable load measurement, run separate batches of one, two and four ordinary suites at the same revision. Start each batch together and wait for cleanup before the next. At consistent offsets sample `docker stats --no-stream` and sum CPU percentages and memory for the batch's containers only. Docker CPU counts one fully busy core as 100%. Report sampling times, batch elapsed time and passes out of attempts. Container samples exclude host builds and tests.

### Review a ticket in the running CI app

Choose one profile per attempt with `npm run test:ci -- --review <ticket.md> --profile connected|hosted|sample`. The scoped `profile` command repeats the settings. All profiles simulate YouTube. End with `done` or interrupt CI to discard the browser, app and disposable local stack.

- `connected` is the default. The normal local production build uses local Supabase, captured mail and no challenge.
- `hosted` rebuilds locally after HTTP tests with a long reserved support address and a simulated security check. Choose **Fail**, **Retry security check**, then **Pass** before submitting. Submission uses local Auth and captured mail. This cannot verify live Turnstile or email delivery.
- `sample` rebuilds without backend configuration after connected CI checks. Data lives in that review browser. Sign-in, mail and fixture commands are unavailable. Include both the requested connected-only path and `/sample-unavailable` in the ticket to exercise a rewrite. Include `/library` for the recovery action.

Ticket authors mark each criterion requiring browser observation with **Browser proof.** Describe the visible outcome and include one line listing the allowed app routes, for example:

```md
**Pages for testing:** /, /history, /library/[scenarioId]
```

With Docker running, start CI in an interactive terminal from the checkout under review. When delegating, pass an absolute ticket path if the ticket lives in another worktree. The runner snapshots this checkout, builds the production app, and prints the review attempt ID after the HTTP suite passes.

```sh
npm run test:ci -- --review .scratch/active-session-limit/issues/02-continue-from-home.md
```

Leave CI running. Follow the `playwright-cli` skill using the command the runner prints as the CLI for this attempt. Run each action in a separate shell invocation from the same checkout. The command sends the arguments to the existing Firefox session and returns the result to the reviewer. For example, on a ticket that includes the Library, replace `<id>` with the printed ID and use the element references from your own snapshot.

```sh
node scripts/playwright-ticket.mjs <id> goto /library
node scripts/playwright-ticket.mjs <id> snapshot
node scripts/playwright-ticket.mjs <id> fill e3 "My playlist"
node scripts/playwright-ticket.mjs <id> click e4
node scripts/playwright-ticket.mjs <id> snapshot
node scripts/playwright-ticket.mjs <id> done
```

Use `sign-in creator` for a local creator, `sign-in` for a local learner, `tab-new --isolated-context=device2` followed by `sign-in` for the same learner on a second device, and `sign-in other` for a separate account. Use `snapshot --boxes` for geometry or `screenshot` for a PNG under `test-results/review-<id>/`. Record the action and observation for each browser criterion.

Use viewport CSS pixels for `mousemove x y`, `drag x y endX endY`, `tap x y` and `swipe x y endX endY`. Coordinates are integers from 0 to 32767. Choose points inside the current viewport. Use `mousedown` and `mouseup` with an optional left (default), right or middle button. `mousewheel dx dy` accepts signed integer deltas up to 32767 in magnitude. Firefox emulates touchscreen taps. Swipes simulate DOM touch events on the starting element and cannot prove native scrolling. Check the reported mode and errors. Neither gesture falls back to mouse input.

Use `keydown Shift`, `press Tab` and `keyup Shift` to hold and release a modifier. Held inputs persist between commands. Release them before switching tabs. Supported keys for holds and sequence presses are single ASCII letters or digits, Shift, Control, Alt, Meta, Tab, Enter, Space, Escape, Backspace, Delete, Home, End, PageUp, PageDown and ArrowUp/Down/Left/Right. Standalone `press` also accepts Playwright shortcuts.

Run up to 32 of these inputs and `wait ms` steps in one command. Use JSON numbers for coordinates, deltas and milliseconds. Each wait allows 0–2000 ms and total waits cannot exceed 5000 ms.

```bash
node scripts/playwright-ticket.mjs <id> sequence '[["mousemove",100,300],["wait",50],["mousemove",100,11],["wait",300]]'
```

Invalid sequences run no steps. Dispatch stops on the first error or before starting another step after 10 seconds. Inspect the returned steps for errors and any cleanup errors. Failure and shutdown release held inputs. Compare cumulative planned waits (`requestedMs`) with actual dispatch start and finish offsets (`elapsedMs`, `completedMs`). `timestampMs` is Unix time in milliseconds. Multi-step commands also report up to 256 main-window events timestamped on receipt. Include a final wait for asynchronous wheel delivery. Navigation can lose the event list (`null`). A missing event or a final snapshot alone cannot establish continuous visibility.

#### Measure and record a review

Copy the full reference from the latest snapshot, including any frame prefix such as `f1e3` after a reload. Compare normal motion with `set-reduced-motion reduce` and restore with `clear-reduced-motion`.

Run `observe-start preview e2` with a collection reference before clicking a Scenario Card. Use `observe-summary` to compare the waiting baseline, first visible preview, horizontal range and settled position. Settled means matching consecutive samples within 34 ms without a running panel animation. Inspect the computed `::backdrop` filter for blur. Only an explicit `none` establishes no filter at that sample. Missing appearance, unsupported filters, gaps and lost targets leave evidence incomplete. Run `observe-stop` before repeating.

On History use `measure e3:date` with an entry or its Review or Resume link to compare the displayed local time with the accessible timestamp. An unavailable result can mean the entry has yet to hydrate.

Open a permitted page at 320px and run `text-zoom`, then `text-zoom 200`. This opens a separate Firefox session at the same viewport and path, without query parameters, sign-in or unsaved form state. Firefox applies a 200% system text scale to text alone across navigations. Use `text-zoom` after navigation to compare rendered glyph width against the original 32px monospace sample, viewport and visual viewport scale. An unsupported result is inconclusive. Use `text-zoom 100` to close the enlarged session and return to the original tabs. Fixture changes and teardown close both sessions.

Use `measure e2 e7` with up to six current snapshot references. Each sample shares one Unix timestamp in milliseconds, viewport size and page scroll offsets. Bounds use fractional viewport CSS pixels. Compare changes in y plus scrollY for a document anchor. For a fixed header compare y directly. Visibility means a nonempty rendered box with visible CSS visibility. Check opacity and viewport intersection separately. Use `e7:media` or `e7:media2` for the first or second descendant image, video, iframe, canvas or Scenario preview backdrop in DOM order. An iframe reports its outer box.

Run `observe-start e2 e7` before input. Try `sequence '[["mousewheel",0,9],["wait",350],["mousewheel",0,1],["wait",350]]'`, then `observe-summary` and `observe-stop` on the same tab. Stop returns the full timeline. Compare event and request timestamps with sample times. Check for gaps over 34 ms, stale references, detached nodes, document changes and truncation. Sampling stops after 30 seconds or 3600 frames and retains up to 256 input and scroll events. A navigation may lose the last frame. Take a new snapshot for replacement nodes. Even equal endpoints and a gap-free report cannot prove uninterrupted visibility.

Use `focus` after Tab. Try `wait-for e3 visible 1500` with visible, hidden or stable (two matching visible boxes). The default is 2000 ms, range 1–5000 ms after reference lookup. Timeout includes the last sample. Stale or detached targets cannot confirm hiding.

Run `requests` before Start Scenario to begin recording in this browser context. Repeat it to see the latest 256 app requests, dropped count, outcomes and HTTP statuses. Compare epoch milliseconds with motion samples. Supporting traffic appears as `support`. URLs, headers, bodies and direct Supabase traffic are excluded.

Use `hold start-scenario` to pause the next Scenario start in this context for up to 120 seconds from arming. Only one hold is allowed. Demo, playlist and replacement operations pass through. Raw routes and partial names are rejected. Use `click e3` with the Start Scenario ref and read `pending` from the result or `requests` if the fetch starts later. Continue with snapshots, measurements or wheel input. Resolve the hold before switching tabs.

The same commands work with `hold start-playlist`, `hold create-playlist`, `hold save-playlist`, `hold create-scenario` and `hold save-scenario`. On hydrated forms use `hold sign-in`, `hold sign-up`, `hold resend-verification`, `hold forgot-password`, `hold reset-password` or `hold restore-warnings`. The reviewer matches the build’s Server Action IDs without reading form values. An `armed` rule has yet to match. Local validation can leave it armed. A matching request consumes the rule immediately, so another submission can proceed even while the first waits. Use `network-reset` to cancel. HTTP failures and recognized form errors, including throttled HTTP 200 responses, read `server-rejected`. Unrecognized HTTP 200 Server Action results read `unconfirmed`. Inspect the page and reload to check persisted state.

For a held Scenario or Playlist create or save, run `lose-reply ID` within the same 120-second hold. You can type a later change before running it. The gateway forwards the original write once. A successful HTTP response is withheld and recorded as `lost-reply`. A rejection reaches the app and reads `server-rejected`. With `forward-failed`, the server outcome is unknown. Compare with `fail ID`, which prevents dispatch. Inspect Studio on another device before retrying, then retry once and reload to check for one new draft or one revision advance. Check later edits still read as unsaved before reloading. Reset, expiry and shutdown cancel unresolved holds. Once forwarded, a write cannot be undone by resetting the control.

Use `hold scenario-row` to pause the next local player row request for more Scenarios. Select Next on a row with more than six Scenarios and advance until a load begins. Get the pending ID from `requests`, then use `fail ID` to check the row’s Retry action. A player’s View all page uses the same request for Load more scenarios and can also consume this hold. Initial lookups and subsequent requests continue normally. The same 120-second limit and one-hold rule apply.

For Playlists, search for `side lane`, then use `hold playlist-row` and advance with Next playlist until more results load. Use `requests` and `fail ID` to check Retry. The hold applies once to a local Playlist fetch with a search query. It leaves the server-rendered first page and unfiltered requests alone.

For server-rendered data, run `hold library-initial` then `goto /library`. Use `requests` to confirm a pending ID before inspecting loading placeholders. Only a matching scoped `goto` carries the rule to the app. The callback happens at the read after access checks. An armed rule has not yet matched. Use `library-playlists-initial` for /library/playlists, `creator-initial` for /creator, `creator-playlists-initial` for /creator/playlists or `preferences-initial` for /account. Sign in first where required. A page without a streaming fallback may keep the previous document visible until release.

For browser list requests, append `-refresh` (no cursor) or `-continuation` (with cursor) to `library-players`, `library-scenarios`, `library-playlists`, `creator-scenarios` or `creator-playlists`. Optionally add `filtered` for a search or non-All progress/status, or `unfiltered` for neither. For example, use `hold library-scenarios-continuation filtered` before advancing a filtered row or `hold creator-playlists-refresh` before changing Studio search.

Run `release ID` to continue normally or `fail ID` to simulate one unavailable read. Retry runs normally. Resolve the hold before switching tabs or accounts. Use `network-reset` to cancel. Expiry after 120 seconds and shutdown cancel outstanding reads.

Use `release ID` to forward through the gateway or `fail ID` to simulate a transport failure before submission. Check `requests` again for completion. IDs work once in the originating attempt. Retry proceeds normally. `network-reset`, expiry and teardown disarm the rule and abort pending work. Check `cancellation` for the reason and timestamp. Request history belongs to the browser context. Record it before applying or resetting a fixture, closing the context or ending the attempt.

Use `console-start` and `console-stop` for warning and error categories. Wrap a navigation in `trace-start` and `trace-stop` for a JSON event trace including request activity, response statuses and navigation. Each capture ends after 30 seconds or 512 events. Read the result on the same tab before closing it. Evidence stays in the attempt and is returned inline. Raw tracing is disabled because messages, snapshots, URLs, headers and bodies can disclose credentials or authentication state.

The launcher starts a fresh Firefox container and routes its requests through a gateway that enforces the ticket’s allowed pages across links, redirects and new tabs. The first review builds the browser image. Finish with the scoped `done` command or interrupt the CI runner to cancel. Wait for the runner to finish cleaning up the browser, gateway, app, worker, backend and workspace.

Ticket reviews run offline. Firefox loads a labelled simulated YouTube player with a clock and no video metadata. Enter credits manually and use the real creator controls to seek, confirm marks, replay clips and inspect previews. Record these observations as simulated. Check availability, provider overlays, actual frames, sound and spoiler timing separately with live YouTube playback. The review configuration leaves development, production and `npm run test:browser:youtube` unchanged.

Arm one simulation in the current document for up to 120 seconds. Run `playback status` to distinguish armed, pending, completed and cancelled operations. Use `playback reset` to cancel. Reloading, closing the tab, resetting fixtures and ending the attempt clear the controls.

- On a published YouTube Scenario preview, run `playback reject-autoplay` before Start. The next segment load is blocked once. Use Play setup to continue.
- Run `playback fail-check` before entering a valid YouTube URL in a new Scenario. Retry the source check with the same URL.
- In a timing editor run `playback delay-seek`, then take one step. Compare the pending target with the paused clock. Run `playback release` to settle there. A second transport command or replacing the player cancels the pending seek. After saving the simulated YouTube draft from `fixture apply creator-preview`, compare `playback saved` (revision and seconds from the disposable database) with the pending target and the reopened draft.

#### Prepared players

**Database warning.** Review mode applies existing migrations and writes seed data, accounts and progress to the attempt’s disposable Supabase database. These fixtures require no schema migration.

Run `fixture list` for roles and starting pages without creating accounts. Run `fixture apply NAME` through the same attempt command. Use `goto` with the returned `start` path or another path in `starts`. Compare the roles, player ID, session details and expected steps with the app. A ticket must permit the starting page and each subsequent destination.

| Name | What to check |
| --- | --- |
| `dated-history` | Open `/history` as player in the prepared tab. Browser time is fixed at 01:00 on 3 January 2024 in Melbourne. Server writes still use real time. Before opening a row, compare labels and exact instants with `history.inProgress` and `history.completed` in order. Review Morning opener against `history.morningOpenerChoice`, then resume Morning practice at the follow-up. Finish Evening practice to move it to Completed. Reset closes the simulated browser and signs out. Apply again for fresh IDs and the original dates and choices. |
| `playlist-editor` | Open the returned `/creator/playlists/[id]` as creator. Compare Crossfire 01–19 with `editor.selected` in order, including version pins. Of 21 eligible Scenarios, Crossfire 20 is alone on page two. Search Scout20 and add it once. Search Scout21 and check the limit before removing an item and adding the replacement. Save and reopen. Reset signs out and retires the creator. Apply again for fresh IDs and the original order. |
| `operator-reports` | Start as player on the fresh Scenario and submit Report a problem (Video unavailable). Save the reference. Use `fixture sign-in` with `accounts.operator`, then follow the queue link from `/account`. Compare the receipt with `moderation.fresh.currentVersion`. Check denied access with `accounts.creator` and `accounts.player`. Reset removes fixture reports and operator access. Reapply for fresh references and titles. Earlier publications and other players' saved practice remain until teardown. |
| ↳ Creator comparison | In Studio compare `moderation.resolved.title` (operator hold with the supplied reason, no public link) with `moderation.withdrawn.title` (complete a new review to Republish). Withdrawing a held Scenario and restoring its visibility leaves it withdrawn. The revised publication under `moderation.open.currentTitle` has a separate incomplete private draft. |
| ↳ Player comparison | Hide the Scenario from `moderation.open.id` as operator. As player check the revised title disappears from Library and its preview disallows starts. In History open `moderation.open.reportedTitle` and compare the Locked Choice with `moderation.open.saved.choice` in the original Debrief. Restore as operator and check the revised publication returns and the report stays open. |
| `creator-preview` | Open `drafts.upload.path` (also `start`) and `drafts.youtube.path` under one sign-in. Compare cards, choices, assessments, observed action and Debrief with each draft’s `expected` content. YouTube is simulated. Only `/creator/scenarios/[id]/review` is needed. |
| `creator-catalogue` | At `/creator`, search Scenarios for `Lantern` before loading more. `Harbor` matches 25 across All, 21 Private drafts, 3 Published and 1 Withdrawn. Under Private drafts load more for Lantern. `Glacier` matches none. Compare `accounts.empty` and `accounts.other` (one overlapping title) with `fixture sign-in`. As a guest open `/library/<scenarios.incompleteRevision.id>` and compare `publicTitle` with the revised draft. Reset expires handles. Reapply for fresh owners with the original counts. |
| Same fixture, Playlists | At `/creator/playlists` find `Beacon` before loading more. `Coast` matches 24 All, 21 Private drafts, 2 Published and 1 Withdrawn. Under Private drafts load more and open Beacon in Review. Check the long Covering title at phone width. Opening round has Unpublished changes with zero draft items. Where permitted, compare the one-item publication credited to Coast Coach at `/library/playlists/<playlists.live.id>`. Late flank remains Published and shows Needs attention because its selected Scenario was withdrawn. The same comparison accounts, zero-match term and reset apply to both dashboards. |
| `unverified` | Start **Contest the smoke at 35 HP** and check the email verification destination. |
| `auth-recovery` | Start signed out on `/sign-in` with a verified player. Reapply for an independent account. Reset discards the handle and replay link. |
| `auth-verification` | Start signed out. Use `destinations.scenario` for **Contest the smoke at 35 HP** or `destinations.playlist` for **TenZ — Three decisions on Bind**. Follow Sign in to registration. |
| `resume` | In History resume **TenZ — Three decisions on Bind** at the second Scenario with one saved choice. |
| `conflict` | Resume that **Playlist** from History, select **Next scenario** on its first Debrief and choose **Resume** to open the saved standalone attempt. Reapply and repeat, choosing to restart in the Playlist. |
| `capacity` | Start the untouched smoke Scenario. Compare the warning with `oldest` (UTC timestamp, title and saved choice count). Dismiss and open `/play/<oldest.id>` to verify the saved choice. History lists the answered Scenario under Completed while its final review still occupies a slot. The first preparation publishes 49 reusable Scenarios and can take longer. |

Use the recovery fixture’s `accounts.player` handle for each step. Submit each form yourself.

1. Run `auth-fill HANDLE` on Sign in. Check the account and sign out.
2. On `/forgot-password` use `auth-fill HANDLE request`. After submission run `mail-open HANDLE`, reload and select **Continue to reset password**.
3. Use `auth-fill HANDLE mismatch` to check both visibility controls, the checklist and confirmation error. Use `auth-fill HANDLE reset` for matching values. Expect success in Account settings.
4. Sign out and use `auth-fill HANDLE new` on Sign in. Sign out again. Run `mail-open HANDLE replay` to reopen the last delivery and confirm that submitting it again grants no access.

For `auth-verification`, run `auth-fill HANDLE` with the matching `accounts.scenario` or `accounts.playlist` handle on registration. Submit the form yourself. Check the named destination on Check your email. Run `mail-open HANDLE` with that same handle. This opens the current local signup link without confirming it. Reload, select **Verify email** once and check that the preview reopens with playback idle and History empty. Reapply for another signed-out case. For resend, open `destinations.resend`, use `auth-fill HANDLE` with `accounts.resend` and submit. Expect neutral feedback and a retry countdown.

Both auth fixtures include `accounts.expired` and `accounts.consumed`. Start signed out and run `mail-open HANDLE example` for each. Local Auth sent both emails. Preparation backdated the first delivery by two hours and successfully confirmed the second in a separate client that then signed out. Submit each confirmation and expect a replacement action without sign-in or password access.

Follow the expired link’s replacement action. For verification expect **Contest the smoke at 35 HP** and use `auth-fill HANDLE`. For recovery use `auth-fill HANDLE request`. Submit after cooldown, then run `mail-open HANDLE` without an option. Expect delivery 2 and confirm to reach the preview or password form. Numbers count distinct deliveries seen for this handle, including the prepared example. Reopening a delivery keeps its number. Reset or reapplication discards all handles and cached links.

For accounts already verified, use `fixture sign-in HANDLE` with a value from `accounts` to start a fresh session in the selected browser context. Open or reload an allowed page afterwards. Each handle belongs to this attempt and expires on reset or reapplication of its fixture.

For `creator-preview`, edit `/creator/scenarios/<drafts.upload.id>` if permitted. Leave a title unsaved. Run `tab-new --isolated-context=device2`, sign in with `accounts.creator` and open the same path. Expect the saved title. Change it and save. Use `tab-list` and `tab-select 0` to return to the original unsaved edit. In a new context named `device3`, sign in with `accounts.player` and check that the private draft is unavailable. Select device two and reload to see the saved change.

Release held inputs first. Apply and `fixture reset NAME` cancel outstanding holds, close all tabs and clear browser state. Reset removes the named fixture’s tagged accounts and unfinished uploads in this attempt. Reviewed Scenarios, publications, creator profiles and Playlists keep their owners and recordings until teardown. Apply performs the same reset and signs in a fresh account. Retry either command after interrupted preparation.

For a ticket that also permits Library, play and History, publish the upload and use `sign-in other` to start it at `/library/<drafts.upload.id>`. Save a choice. Reapply `creator-preview` and expect two private drafts and no publications in the new creator’s Studio. Return with `sign-in other` to check the original recording and Debrief from History.


`db:seed:generate` regenerates SQL from the canonical fixtures; `db:types` regenerates TypeScript from the local schema. Their `:check` counterparts detect drift. These scripts accept no extra remote-target arguments. Type checking generates Next.js route types and checks without the incremental cache. Builds use Webpack; development uses Turbopack.

The GitHub Actions workflow runs clean installation, migration/seed/type checks, unit/component tests, real database/integration tests, type checking and a production build for pull requests into `dev` and `main`, and pushes to those branches. GitHub execution begins when you push; local container checks are recorded separately.

### Browser verification

Install project dependencies and Google Chrome. The smoke test also requires FFmpeg with H.264 encoding. Set `WYP_CHROME_PATH` or `WYP_FFMPEG_PATH` if the executables are outside their default locations.

```sh
npm run test:browser
npm run test:browser:youtube
```

- The smoke test uses a simulated YouTube iframe and generated local MP4s. At 390 px and 1440 px it checks a fresh start, Backdrop alignment, portrait uploads, the pause at the Decision Point and a blocked-playback retry. At 390 px and 1,200 px it checks Decision and Results panel placement, visible keyboard selection, replay, Debrief scrolling and focus, and saved Debrief without autoplay.
- The live check tries to reach the authored Decision Point on YouTube. It exits with an error if the player fails to reach it and writes a separate `test-results/youtube-playback-*.json` report with timestamped player states, playhead samples, and any provider error codes.

Both commands start Next.js on loopback inside a fresh `.wyp-test-work/` copy and clean up the copy and Chrome profile when they finish. The fixture route and its Next.js types are generated inside that copy. Neither command requires Docker, a Supabase instance, or test credentials.

## Active scenarios

All three use [WASHED GAMER PLAYS APAC RANKED](https://www.youtube.com/watch?v=_yPrykaB2nE) from the verified TenZ channel: player POV, Clove on Bind, ranked. This is the approved fallback to VCT footage. No video has been downloaded or rehosted.

| Scenario                     | Setup | Decision | Continuation end |
| ---------------------------- | ----- | -------- | ---------------- |
| `bind-clove-utility-window`  | 28:25 | 28:33    | 28:38            |
| `bind-clove-smoke-contest`   | 31:25 | 31:29.5  | 31:37            |
| `bind-clove-advantage-reset` | 31:43 | 31:53    | 32:00.5          |

The last two moments are an explicitly linked pair in the same round. The first examines utility timing, the second a low-health contest while down a player, and the third how aggression changes after gaining a 3v1 advantage. None requires a uniquely preferred answer; the successful smoke contest is still assessed as risky.

## Architecture and access

The app uses Next.js App Router, React, TypeScript, Supabase Auth, Postgres and private local Storage. Supabase SSR handles request-scoped cookies. The proxy refreshes identity; pages, services and database functions independently enforce access. Normal app requests use the caller’s session and public key. Local media setup uses the local signing secret only to mint a restricted validator credential; it stores neither the signing secret nor a service-role key. Administrator credentials used by test fixtures are excluded from the application and validator environments.

- `src/contracts/`: shared preview, account, authoring, library and saved-session contracts.
- `src/components/creator/`, `src/hooks/use-scenario-editor.ts`, `src/lib/creator/`: explicit-save editor, saved preview, review and publication controls, shared content validation and editor state.
- `src/server/creator/`, `src/app/api/creator/`: owner-scoped drafts, review records, publication and withdrawal commands.
- `src/server/creator-playlists/`, `src/server/playlists/`, `src/lib/playlists/`: owned playlist authoring, immutable publication metadata, safe discovery and shared content/order helpers.
- `src/server/account/creator-profile/`: separately saved public creator credit with revision and retry checks.
- `src/server/video/`, `src/app/api/creator/videos/`, `src/app/api/media/playback/`: resumable upload reservations, reference-safe deletion and context-authorized playback access.
- `src/worker/media/`, `scripts/local-media-worker.mjs`: local metadata validation under a narrowly scoped credential; no publishing or learner-answer privileges.
- `src/app/library/`, `src/components/library/`, `src/server/library/`, `src/server/players/`: public player groups, safe published previews and verified selected-scenario starts.
- `src/lib/players/`, `src/lib/scenario-id.ts`: consistent player identity normalization and curated-slug/creator-UUID scenario identifiers.
- `src/server/auth/`, `src/app/(auth)/`, `src/lib/supabase/`: validation, auth actions, confirmation/recovery callbacks, verified identity and cookie refresh.
- `src/server/training/` and `src/app/api/sessions/`: canonical session reads and atomic start, answer, advance and early-end commands.
- `src/lib/client/`, `src/lib/session/`, `src/hooks/use-challenge-session.ts`: validated responses, durable checkpoint hydration, retry reconciliation and auth-change cancellation.
- `src/components/challenge/`: bounded YouTube/uploaded players, choices, advanced analysis and recap.
- `src/server/moderation/`, `src/app/api/scenario-reports/`, `src/app/api/operator/`, `src/components/operator/`: pinned-version reports, private operator review and independent visibility holds.
- `supabase/migrations/`: profiles, versioned scenarios, sessions, immutable attempts, private answer keys and command receipts, RLS and narrowly granted functions.
- `supabase/fixtures/demo-scenarios.json`: the canonical authored dataset. `scripts/render-demo-seed.mjs` generates `supabase/seed.sql`; runtime repositories read the database.
- `supabase/fixtures/curated-playlist.json`: stable editorial starter identity, metadata and references; migration and seed initialization verify the same manifest without rewriting historical content.
- `tests/backend/`, `tests/frontend/`, `tests/integration/`, `supabase/tests/database/`: complementary unit, component, real-service and permission/transaction tests.

Guests can browse published player groups and setup-only scenario previews. Verified accounts can play and read their own history. Public catalogue and preview responses exclude questions, choices, outcomes, private drafts, account details and private video URLs. The public `/tutorial` page deliberately includes the question, choices, clip boundaries, outcome and analysis for one published teaching example, **Utility before the next fight**. Its static page props select those fields from the canonical demo fixture. Guests and signed-in players can try the example locally without creating or updating a session. Creator enrollment affects only the current account and grants no access to others' private drafts or learner records. Private answer keys cannot be read directly through the public Data API. Session and authoring functions use separate restricted non-login roles that do not own application tables or bypass row-level security. A trigger-only role synchronizes trusted email confirmation into a protected profile column; runtime roles need no direct auth-table access.

The player catalogue maps immutable scenario versions to stable player records. Only current published versions contribute to groups and counts; historical attribution is preserved for saved sessions. Player names use Unicode normalization, collapsed whitespace and ASCII case folding, without fuzzy matching different spellings. The curated TenZ scenarios retain their original IDs and AI-analysis attribution. Guests following old `/demo` links reach TenZ’s catalogue. Verified players see the demo start control. Visiting `/play` opens an unfinished run or the Library.

Playlist filters use their frozen player membership. A player remains reachable through a playlist even when no current standalone scenario names them. Public playlist data contains ordered metadata only, with no questions, answers, media credentials or account identifiers. Withdrawal generations prevent a restored source from silently reactivating an older playlist publication or stale review.

Each session pins immutable scenario versions. Answers and review checkpoints commit together. Each account can have up to 50 active sessions and one active attempt per Scenario. Commands carry a request UUID and expected revision; retrying an identical command returns the current canonical snapshot of its original session, even after completion. Reusing the UUID with different input fails. Losing a response or encountering a stale tab triggers reconciliation rather than another attempt.

## API

| Endpoint                                               | Access and result                                                               |
| ------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `GET /api/challenges`                                  | Public setup-only preview catalogue.                                            |
| `GET /api/challenges/[id]`                             | Public preview; no question, choices, feedback or reveal interval.              |
| `POST /api/challenges/[id]/answer`                     | Retired: guests receive 401; signed-in callers receive 409 `SESSION_REQUIRED`.  |
| `GET /api/account`                                     | Current account and capabilities.                                               |
| `POST /api/account/creator`                            | Verified self-enrollment; empty JSON object.                                    |
| `GET/PUT /api/account/creator-profile`                 | Verified creator's own public name/revision; writes include request ID and expected revision. |
| `GET /api/creator/scenarios?status=all&cursor=...`      | Verified creator's own draft/publication summaries.                            |
| `POST /api/creator/scenarios`                         | `{ requestId, content? }` creates a private draft. Supplied YouTube content must pass the review readiness checks. Omit it for an empty draft. |
| `GET /api/creator/scenarios/[id]`                     | Owner's current saved draft and publication state.                             |
| `PUT /api/creator/scenarios/[id]`                     | `{ requestId, expectedRevision, content }`; explicitly save a bounded draft.   |
| `GET /api/creator/scenarios/[id]/review?revision=...`  | Owner-only preview of the exact saved revision.                                |
| `POST /api/creator/scenarios/[id]/review`             | `{ requestId, expectedRevision, checklist }`; record self-review.              |
| `POST /api/creator/scenarios/[id]/publish`            | `{ requestId, expectedRevision, reviewId }`; publish atomically.               |
| `POST /api/creator/scenarios/[id]/unpublish`          | `{ requestId, expectedRevision }`; delist new starts.                          |
| `GET/POST /api/creator/playlists`                    | Own paginated playlist summaries / create a private draft with `{ requestId }`. |
| `GET/PUT /api/creator/playlists/[id]`                 | Own saved playlist / save `{ requestId, expectedRevision, content }`.         |
| `GET /api/creator/playlists/[id]/review?revision=...` | Owner-only saved metadata and public-credit revision for review.             |
| `POST /api/creator/playlists/[id]/review`             | `{ requestId, expectedRevision, profileRevision, checklist }`; record exact collection review. |
| `POST /api/creator/playlists/[id]/publish`            | `{ requestId, expectedRevision, reviewId }`; publish an immutable collection. |
| `POST /api/creator/playlists/[id]/unpublish`          | Revision/idempotency command; stop new discovery and starts.                  |
| `GET /api/creator/playlist-scenarios?query=...&cursor=...` | Own current published scenario metadata and versions for selection.       |
| `GET /api/creator/videos`                            | Owner's reusable uploads, limits and validator availability.                 |
| `POST /api/creator/videos`                           | Reserve an owned upload with a request UUID and file identity.                |
| `GET /api/creator/videos/requests/[requestId]`        | Reconcile an interrupted upload reservation.                                 |
| `GET /api/creator/videos/[id]`                       | Owner's upload, validation and deletion state.                               |
| `POST /api/creator/videos/[id]/upload-session`       | Obtain/resume the same immutable Storage upload destination.                 |
| `POST /api/creator/videos/[id]/complete`             | Confirm uploaded bytes and request server-side format validation.            |
| `POST /api/creator/videos/[id]/retry-validation`     | Retry an eligible temporary validation failure.                              |
| `POST /api/creator/videos/[id]/delete`               | Remove an unreferenced source and confirm Storage deletion.                  |
| `POST /api/media/playback`                           | Authorize source, saved creator scenario, library, pinned-session or operator-report playback. |
| `GET /api/library/players?query=...&cursor=...`        | Public player groups with counts and up to three previews. Add `rows=1` for six previews and a per-player Scenario cursor.    |
| `GET /api/library/scenarios?playerId=...&cursor=...` | Public published previews, optionally filtered by player, without answers.    |
| `GET /api/library/scenarios/[id]`                    | One published setup-only preview.                                             |
| `GET /api/library/playlists?query=...&playerId=...&cursor=...` | Public available playlist cards, filtered by included players.             |
| `GET /api/library/playlists/[id]`                    | Current immutable playlist metadata and complete ordered item list.          |
| `POST /api/sessions`                                   | `{ requestId, target }`; targets are demo, scenario or playlist. Playlist targets `{ kind: 'playlist', playlistId }` additionally require `expectedPublicationVersion`. Omitting the target retains the demo behavior. |
| `GET /api/sessions?cursor=...`                         | Own paginated history.                                                          |
| `GET /api/sessions/[sessionId]`                        | Own canonical saved session.                                                    |
| `POST /api/sessions/[sessionId]/items/[itemId]/answer` | `{ optionId, requestId, expectedRevision }`; atomically save answer and review. |
| `POST /api/sessions/[sessionId]/advance`               | `{ fromItemId, requestId, expectedRevision }`; advance review or finish.        |
| `POST /api/sessions/[sessionId]/end` | `{ requestId, expectedRevision }`; permanently end an unfinished session and keep answered history. |
| `POST /api/scenario-reports` | Verified caller; version-specific target, category, detail and request ID. |
| `GET /api/operator/reports` | Operator-only paginated queue, filtered by status. |
| `GET /api/operator/reports/[id]` | Operator-only pinned content, private report and current visibility. |
| `POST /api/operator/reports/[id]/resolve` | Revision-checked resolution with a private operator note. |
| `POST /api/operator/scenarios/[id]/visibility` | Revision-checked hide/restore with a creator-facing reason. |

Auth forms use Server Actions. Cookie-authenticated JSON writes require the configured same-origin request. Private responses use no-store handling. Missing or foreign sessions return 404; stale or conflicting commands return 409; unavailable storage returns 503 without a fixture fallback. Auth and input errors use safe messages without provider internals.

## Content and playback

Use the creator studio for new scenarios and revisions. Source titles, attribution, player identity and round details are entered by the creator; the app parses YouTube URLs but does not verify those claims through an external API. YouTube videos remain embedded at their source. Uploaded recordings are stored privately in the local Storage service. Saving unchanged normalized content retains the review; changes require fresh review. Publishing pins immutable content and an answer key, with idempotent receipts protecting retries and stale revisions preventing silent overwrites.

Uploaded scenarios store permanent asset IDs, not expiring URLs. The app grants short-lived playback access to the source owner, a verified learner viewing a published scenario, a learner's eligible pinned session item, or an active operator reviewing the exact reported version. An ended session grants replay only for answered items; active sessions grant current and answered items. Independent ownership/publication permissions still apply. A playback link grants access to the whole original file; timestamp boundaries are an educational interface, not DRM. Already-issued links can remain usable until expiry. Uploaded sources referenced by any saved draft or published version cannot be deleted, including when a scenario is withdrawn, so old sessions retain their video. On upload-capable installations, the media API still supports MP4 with H.264 8-bit video and optional AAC audio, up to 2 GiB, two hours and 1920×1080. The limit is 10 GiB per creator and three unfinished uploads. A completed transfer requires validation before use. Deletion of unused recordings releases quota once confirmed. Storage cleans up temporary upload fragments separately.

The original system-owned demo remains in the canonical JSON fixture. To maintain that fixture, increment `contentVersion` when changing published content, then regenerate and review the seed. Reapplying identical seed content is harmless; changing an existing version fails. Creators cannot edit the system demo.

Each scenario needs player-visible context, unknowns, bounded setup/decision/continuation times, options with independent assessments, an observed action, conditional explanations and review evidence. Evaluate choices using information available before the pause. Do not infer a player’s intent or unavailable team communications. AI drafts and source audio need editorial review before publication.

The official YouTube iframe remains mounted through setup and decision. Playback pauses with a 0.30-second margin; browser scheduling and seeking are not frame-perfect. Replaying setup preserves an unsubmitted selection. Watching the setup or continuation again preserves the Locked Choice. Regular play offers retry and play controls for errors and blocked autoplay. In the Tutorial, an unavailable or blocked clip offers only **Skip the video**. Pausing a working clip leaves the normal play control available. The original public video and repository fixture remain inspectable; this is an educational reveal sequence, not an anti-cheating mechanism.

The seven `artifacts/vod-review/scenario-*.jpg` images preserve visual source evidence. Simulated player tests establish application behavior, not normal-speed audio quality or tactical correctness. Automated upload tests generate original small video files under ignored `test-results/`; no real VODs or uploaded user files belong in Git.

## Hosted launch and release operation

Milestone 10 adds hosted configuration and release tools. **A successful local build does not deploy this application.** Provider setup, actual email delivery, the hosted restore rehearsal and public deployment require their own verified release steps. There is no automatic deployment or migration workflow in this repository. GitHub's existing `Verify` / `verify` check remains the merge gate.

The first hosted release starts with fresh accounts, the three canonical TenZ scenarios and the editorial starter playlist. Do not copy local users, histories, drafts or uploaded videos. Hosted mode allows YouTube sources only. The interface, server, SQL RPCs, worker entry points and Storage policies enforce that boundary. Local mode retains the upload workflow. Database capability defaults to YouTube only; ordinary users, creators and operators cannot change it. A deployment/configuration mismatch fails closed.

The proposed free setup is Vercel Hobby (personal, non-commercial use), Supabase Free and Cloudflare Turnstile Free, using provider hostnames. Confirm current eligibility and capacity at setup time. Supabase's free tier may pause for inactivity and does not provide automatic database backups; no keep-alive traffic or automatic paid upgrade is configured. Use separate Supabase projects for preview and production. Preview is internal release verification, not a public beta. Do not enable preview deployments with production environment values.

### Application environment

| Setting | Hosted value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Exact `https://<project-ref>.supabase.co` URL for this environment |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | That project's public publishable/anon key |
| `NEXT_PUBLIC_APP_URL` | Exact canonical HTTPS application origin |
| `WYP_DEPLOYMENT_MODE` | `hosted` |
| `WYP_RELEASE_ENVIRONMENT` | `preview` or `production`; must match the host environment when supplied |
| `WYP_SUPABASE_PROJECT_REF` | Exact project reference, matching the public URL |
| `WYP_SUPPORT_EMAIL` | An address the owner actually monitors; displayed on Help/privacy |
| `WYP_TURNSTILE_SITE_KEY` | Real public Turnstile widget key for the allowed hostname |

The web application never receives the database password, Supabase service-role key, SMTP password, Turnstile secret or hosted maintenance token. Configure SMTP credentials and the Turnstile secret in Supabase Auth. Keep real values out of Git and CI output. `NEXT_PUBLIC_*` values are embedded at build time: build the tested commit separately for production, rather than promoting a preview bundle connected to another database.

### Real email and bot protection

Supabase's default sender restricts recipients to project-team addresses and cannot support public registration. Configure custom SMTP and keep email confirmation enabled. A dedicated free project Gmail account with 2-Step Verification and an app password is a candidate, **not a proven delivery service**. Use that account's own sender address through `smtp.gmail.com`, not a paid Workspace trial. Prove verification, resend and recovery delivery to external Gmail and Outlook inboxes before release. Start with a conservative total email rate allowance, such as 10/hour, and change it only within demonstrated provider limits. Failure is a sender-setup blocker; it does not authorize payment or disabling verification.

Set the exact site URL and allowed callback origins in Supabase Auth, and install the reviewed confirmation/recovery templates from `supabase/templates/`. Disable provider link tracking. GET/HEAD on `/auth/confirm` lead to an explicit confirmation form; only its POST exchanges the token. Test scanner-style repeated reads, expired/used links, cross-device opening and return to the requested scenario. Never include callback tokens in logs, screenshots or support messages.

Enable Cloudflare Turnstile in Supabase Auth as well as configuring the app's widget key. Sign-up, sign-in, reset requests and verification resend forward the challenge token. Provider rejection of missing/invalid/reused tokens must be tested against the actual hosted Auth endpoint; hiding a submit button is insufficient. Local configuration uses Mailpit and no live challenge service. A blocked widget has a retry path, not an authentication bypass.

### Explicit hosted targets

The maintenance tools additionally require **PostgreSQL client tools** (`psql`, `pg_dump`, `pg_dumpall`), **age**, Docker and the pinned Supabase CLI. On macOS, `brew install libpq age` installs the clients; add Homebrew's `libpq/bin` directory to the current terminal's `PATH`. Use a PostgreSQL client at least as new as the server. Never replace the local helpers' target checks to make them operate remotely.

Store a private target JSON file **outside the checkout**, with file mode `600`, in a directory you control. The tool requires canonical filesystem paths rather than symlink aliases. Example shape (the references below are placeholders):

```json
{
  "schemaVersion": 1,
  "environment": "preview",
  "projectRef": "bbbbbbbbbbbbbbbbbbbb",
  "productionProjectRef": "aaaaaaaaaaaaaaaaaaaa",
  "appOrigin": "https://your-preview-host.vercel.app",
  "database": {
    "host": "db.bbbbbbbbbbbbbbbbbbbb.supabase.co",
    "port": 5432,
    "user": "postgres",
    "name": "postgres"
  }
}
```

Production uses `environment: production` and identical `projectRef`/`productionProjectRef`. Preview must use a different reference. If a direct IPv6 connection is unavailable, use the dashboard's **session** pooler on port 5432 with username `postgres.<project-ref>`; transaction pooler port 6543 is rejected. TLS certificate verification is required. SQL commands use `WYP_HOSTED_CA_FILE` when supplied, otherwise libpq uses its system trust configuration. Backup schema comparison requires an explicit, valid CA PEM file outside the checkout with private permissions.

Supply `WYP_HOSTED_DB_PASSWORD` and, for migration and restore preparation, a scoped `WYP_HOSTED_ACCESS_TOKEN` through a protected environment or password manager. Backup export uses the database password and the configured CA directly; it does not require an API token. Do not put values in command arguments, screenshots, public workflows or shell history. `WYP_TARGET_FILE`, `WYP_PROJECT_REF`, `WYP_RELEASE_ENVIRONMENT` and `WYP_RELEASE_SHA` in the commands below are non-secret variables identifying the reviewed target and full commit SHA; set them deliberately before running anything.

```sh
npm run hosted:release -- preflight --target "$WYP_TARGET_FILE" --project "$WYP_PROJECT_REF" --environment "$WYP_RELEASE_ENVIRONMENT" --sha "$WYP_RELEASE_SHA"
```

Preflight requires a clean checkout of the exact current release-branch commit and a successful latest `Verify` push run for that SHA: `dev` for preview, `main` for production. It rejects divergent migration history, uploaded objects and contradictory source capabilities. Seeded current databases also pass the read-only SQL readiness assertions. Unavailable GitHub evidence keeps the gate closed. These tools do not push, merge, buy services or assign hostnames.

After reviewing preflight and, for a populated database, making a recent encrypted backup:

```sh
npm run hosted:release -- migrate --target "$WYP_TARGET_FILE" --project "$WYP_PROJECT_REF" --environment "$WYP_RELEASE_ENVIRONMENT" --sha "$WYP_RELEASE_SHA" --confirm "$WYP_PROJECT_REF" --backup "$WYP_BACKUP_MANIFEST"
```

Omit `--backup` only for a fresh project without accounts. The CLI applies reviewed additive migrations to the explicit project reference. It does not reset the database, copy local Auth settings or seed user accounts. Existing remote migration versions must be an ordered prefix of the checkout. An encrypted backup matching the current project/migration state and no older than 24 hours is required before migrating a database with accounts.

For the initial project only:

```sh
npm run hosted:release -- seed --target "$WYP_TARGET_FILE" --project "$WYP_PROJECT_REF" --environment "$WYP_RELEASE_ENVIRONMENT" --sha "$WYP_RELEASE_SHA" --confirm "$WYP_PROJECT_REF"
```

Seeding checks freshness inside the same transaction as the canonical seed. An already seeded project is checked without rewriting its content. Accounts or unexpected content block initial seeding. Never run `db:reset:local`, the local fixture runner or the local validator against hosting.

Create and verify the owner's account normally, then use the exact-UUID operator SQL shown in **Operator maintenance** through trusted administration of the intended hosted project. First confirm the project identity. Never infer operator membership from creator access or user-editable metadata. Verify both grant and revoke behavior with an ordinary creator and the operator.

### Encrypted backups and isolated restore

Create an age recovery key outside the checkout (`age-keygen -o /absolute/private/path/recovery.agekey`), protect it with file mode `600`, and keep a separate protected recovery copy. Use the public recipient from `age-keygen -y` for exports. The private backup directory must have mode `700` and must be outside Git. Database records and credentials must never become GitHub Actions artifacts.

```sh
npm run hosted:backup -- export --target "$WYP_TARGET_FILE" --project "$WYP_PROJECT_REF" --environment "$WYP_RELEASE_ENVIRONMENT" --sha "$WYP_RELEASE_SHA" --destination "$WYP_BACKUP_DIRECTORY" --recipient "$WYP_AGE_RECIPIENT"
```

Set `WYP_HOSTED_CA_FILE` to the trusted CA file (private permissions, outside the checkout). The schema comparison binds `verify-full` and that CA to the password-free hosted URL, keeping those hosted TLS settings out of its separate local shadow database. SQL queries and dumps retain full TLS verification.

Fresh local and comparison-shadow databases disable automatic Data API grants. `supabase/roles.sql` also removes the remaining default sequence `UPDATE` privilege from the three API roles, matching the new hosted-project baseline. The CLI applies this bootstrap before application migrations; hosted `migration up` does not run it. It changes no existing object grants and adds no migration. Application access still comes from explicit grants and RLS, and the strict four-schema comparison remains required.

Export from a clean checkout of the recorded source SHA whose migrations match the database. A strict schema comparison against the reviewed migrations must also pass; unresolved drift blocks the backup instead of silently omitting it. Four encrypted files contain role/schema evidence, managed-schema evidence and application/authentication data. A private manifest records migration hashes, encrypted-file checksums and table row hashes. Plaintext exports are not written to disk. Unexpected uploaded objects or a failed hosted-readiness check block export. Backups contain sensitive password hashes and private records even though encrypted. Store a separate protected copy outside the hosting provider. Auth provider settings, SMTP/CAPTCHA secrets, API keys and recovery-key custody require a separate owner-controlled inventory.

The automated restore path is for an **empty, different preview project only**, with compatible Supabase managed schemas and no application migrations/accounts/objects:

```sh
npm run hosted:backup -- restore --target "$WYP_RESTORE_TARGET_FILE" --project "$WYP_RESTORE_PROJECT_REF" --environment preview --manifest "$WYP_BACKUP_MANIFEST" --identity "$WYP_AGE_IDENTITY_FILE" --confirm "$WYP_RESTORE_PROJECT_REF"
```

Use the exact reviewed migration files recorded by the backup. Restore decrypts and checks all files before mutation, replays those migrations to recreate application roles/grants/RLS and custom Auth/Storage objects, then imports the data transactionally. It does not blindly replay managed platform DDL. It checks every captured table's rows/hash and hosted readiness afterward. The encrypted schema/role exports remain recovery evidence for reviewing unexpected drift; schema changes must be represented by reviewed migrations. A same-project, production or nonempty restore destination is refused. Tables are locked and emptiness is rechecked inside the import transaction. A failed preparation can leave an initialized disposable target; inspect it or deliberately create another empty target rather than forcing a destructive retry. Never use public CI to restore real users' data.

A completed restore command is not full operational acceptance. On synthetic staging data, prove restored password login/reset, profile synchronization, cross-account denial, session/playlist snapshots, operator grant/revoke, reports/holds and YouTube playback. Reconfigure provider settings with destination-specific credentials. Do not send test emails to restored real users. Hosted-to-hosted recovery remains a release checkpoint until it has actually been rehearsed on the chosen providers.

Take protected backups daily while operating and before every populated migration. This is an owner-run procedure; no scheduler is installed. Record backup age and the last successful restore rehearsal. Missing a backup increases possible data loss. Database exports do not contain Storage file bytes; hosted YouTube-only mode deliberately has none.

### Publication and rollback

1. Finish the full local CI suite, populated-upgrade tests and desktop/device acceptance. Commit/push/merge remain with the repository owner.
2. Configure isolated preview hosting, prove real emails/CAPTCHA and all learner/creator/operator flows, then rehearse recovery with synthetic records.
3. Review the exact production `main` SHA after its required `Verify` check passes. Disable automatic production promotion that could race CI. Apply compatible migrations and build that commit with production values.
4. Inspect the production candidate and its read-only checks. A candidate URL may already be publicly reachable; confirm the free host's actual deployment protection rather than assuming an unaliased URL is private. Review the exact final hostname before approving promotion.
5. After explicit deployment approval and hostname promotion, immediately verify final-origin signup/verification/reset, cookies, all three scenarios, playlist resume/history, early ending, publishing and reports. Full callback behavior on that hostname cannot be proven before it points to the candidate.

`npm run hosted:release -- smoke` accepts the same explicit target/SHA flags as preflight and performs read-only page/readiness checks. It does not create accounts or replace real playback/email testing. `/api/health` returns only bounded readiness; application errors avoid private payloads and credentials. Use the providers' free dashboards to review usage and failures; no paid monitoring service or learner analytics integration is added.

Keep the previous verified application build and its compatible schema range. Routine rollback changes the application deployment, not saved user data. Use additive migrations and forward fixes. Do not run down migrations, database reset or an old seed as rollback. Emergency data recovery restores privately into another target, validates it, and reviews cutover while preserving the original database and newer writes for reconciliation.

The active-session migration (`20261210000100`) preserves existing runs and allows multiple unfinished runs per player. Apply it before deploying the matching application. Once a player has multiple runs, use a build that supports them for rollback or roll forward with a fix.

## Project progression

1. **Milestone one:** illustrative decision-player prototype.
2. **Milestone two:** three curated real player-POV VOD scenarios and conditional analysis.
3. **Milestone three:** verified accounts, learner/creator access, persistent versioned sessions and history.
4. **Milestone four:** creator scenario submission, editing, review and publishing.
5. **Milestone five:** reusable uploaded videos, manual scenario timing for YouTube and uploads, and uploaded learner playback through the existing review/publication workflow.
6. **Milestone six:** public player-based Library, individually playable curated scenarios, saved-session resume and simpler navigation.
7. **Milestone seven:** creator playlists, including mixed-player collections and ordered, resumable training sessions.
8. **Milestone eight:** a film-room Home page with saved-session resume, a live featured moment, player counts, playlist discovery and account-specific entry points.
9. **Milestone nine:** clearer scenario presentation and training UX; **9A** adds permanent early session ending with answered history, and **9B** adds scenario reports and operator hide/restore.
10. **Milestone ten:** hosted YouTube-only configuration, explicit email confirmation and bot protection, Help/privacy, release checks and protected backup/restore tooling. Actual provider/email acceptance and public deployment are separate release gates.

Work branches target `dev`; tested releases move from `dev` to `main`. Milestone 10 is built on `feat/launch` from merged `dev`. GitHub commits, pushes and merges remain with the repository owner. The milestone-10 feature checkpoint selected launch of the current features. Later progress, bookmarks, filters and guided-authoring features need separate approval. Automatic extraction is not part of the current roadmap.
