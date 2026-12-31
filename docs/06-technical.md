# Technical design

## Architecture

```
phone / laptop --> kuis.mctm.web.id         Cloudflare, static files (React)
               --> kuis-api.mctm.web.id     Tunnel --> Go on Kiri --> Supabase Postgres
               --> kuis-media.mctm.web.id   R2 (kuis-media), question images
                                            private R2 bucket (kuis-backup), daily backups
```

| Part | Choice |
|---|---|
| Front end | React 19, Vite, TypeScript, Tailwind 4, Konsta UI |
| Math and code | KaTeX and Shiki, loaded only when a question needs them: [details](#math-and-code) |
| Hosting | Cloudflare Workers Static Assets, with no Worker script |
| Back end | Go, one Kiri container, on a free local port chosen at release |
| Live game | WebSocket (`coder/websocket`) |
| Database | Supabase Postgres 17 (Seoul, free plan), used only by the Go server |
| Login | Redirect to Google and back to `/masuk` with state and nonce; Go verifies the ID token and `email_verified`, then sets a session cookie. Reuses the existing Google setup of mctm.web.id: [details](#login) |
| Email | Resend, only for host requests |

## Deployment

Decided by Martin on 2026-12-24: automatic, but only after he approves it. It is switched on, and the first release went to the VM and
Cloudflare on 2026-12-24.

```
merge PRs --> CI --> Release: build once --> Martin presses Approve --> new migrations --> signed release file --> the VM starts that image
                                                                   --> server runs it? --> Cloudflare: static files --> site shows it?
```

- `.github/workflows/release.yml` starts after CI passes on `main`. One release contains every PR merged since the last one. A newer build
  cancels older ones that still wait. Martin approves [in the chat](10-development.md#approving-a-release), or himself on GitHub, through the protected environment `production`.
- **The VM fetches releases; GitHub never logs in to the VM.** The VM is on a private network, and its password must not leave Martin's devices.
  `deploy/kuis-update` looks every minute for the release file, which is attached to the GitHub release named `production`.
- **The VM runs only the exact image that was approved.** The file names the image by its digest and is signed with a key that only the approved
  job can read. A release is tried once, and an older file never replaces a newer one. If the VM cannot start it within 7 minutes, it never does,
  so a red run stays not deployed until it is approved again.
- The old server stops before the new one starts, so running games pause for some seconds. If the new server is not healthy within a minute, the previous one starts again.
- The front end is released only after the server runs the new version, so both must work with the version before them for a few minutes.
- **One approval is enough.** The same run first applies new database migrations (`deploy/migrate.sh`), and stops before the server changes when that fails.

### Which version is running

The **Release** run on GitHub turns green only when both addresses answer with the approved commit, and red when they do not. To check by hand,
open these and compare `commit` with the newest commit of the release:

- Server: `https://kuis-api.mctm.web.id/version`
- Site: `https://kuis.mctm.web.id/version.json`

### Going back to an older release

Open the older **Release** run on GitHub, which must have been green, choose **Re-run all jobs**, and approve it. Any other approval of an older
version is refused. Cancel such a run when you change your mind, because newer releases wait for it. The database is not taken back, which is why migrations only add.
A run can be repeated for 30 days; after that, revert the PR instead.

### Turning releases on

Done on 2026-12-24. Needed again only for a new VM or a new key, from the laptop. Until step 5 every **Release** run is skipped.

1. **Signing key:** `ssh-keygen -t ed25519 -N '' -C kuis-release -f kuis-release`. Put the content of `kuis-release` in the secret
   `RELEASE_SIGNING_KEY` of the GitHub environment `production`, then delete that file. `kuis-release.pub` goes to the VM.
2. **Cloudflare token** in the same environment: `CLOUDFLARE_API_TOKEN`, which may edit Workers scripts in the account and Workers routes in the zone
   `mctm.web.id`, and `CLOUDFLARE_ACCOUNT_ID`.
3. **VM** (needs Kiri or Docker, systemd, curl, and OpenSSH), as root, from a copy of `deploy/`:

   ```bash
   install -m 755 kuis-update /usr/local/bin/
   install -m 644 kuis-update.service kuis-update.timer /etc/systemd/system/
   install -d -m 755 /etc/kuis
   echo "kuis-release namespaces=\"kuis-release\" $(cat kuis-release.pub)" > /etc/kuis/allowed_signers
   echo 'PORT=3109' > /etc/kuis/deploy.conf      # a free port; MEMORY can be set here too
   install -m 600 /dev/null /etc/kuis/server.env # then add KUIS_DB_URL, KUIS_DB_PASSWORD, GOOGLE_CLIENT_ID, and ADMIN_EMAIL, without quotes
   ```

   Save Supabase's certificate as `/etc/kuis/supabase-ca.crt`; the server sees it as `/supabase-ca.crt`, so `KUIS_DB_URL` ends in
   `?sslmode=verify-full&sslrootcert=/supabase-ca.crt`. See [Connecting the server](#connecting-the-server).
4. **Tunnel:** point `kuis-api.mctm.web.id` to `http://127.0.0.1:<PORT>`.
5. Set the repository variable `RELEASE_ENABLED` to `true`, and re-run the newest CI run on `main`. After its build, check that the package `kuis-server` is
   public, because the VM fetches it without a password. Then `systemctl enable --now kuis-update.timer`, and approve.

On the VM, `journalctl -u kuis-update` shows what happened. After changing `server.env`, run
`kuis-update --now`: it starts the running version again with the new settings, and shows the result. On a rebuilt VM the same command starts the
version that was approved last. The script does not update itself: when `deploy/kuis-update` changes, copy it again.
When the VM cannot reach the database directly, set `NETWORK=container:<name>` in `deploy.conf`: the server then uses the network of that
container, which must publish `127.0.0.1:$PORT` to 3109 itself.

### Where secrets live

| Value | Place | Needed from |
|---|---|---|
| `CLOUDFLARE_API_TOKEN`, limited to deploying this site, and `CLOUDFLARE_ACCOUNT_ID` | GitHub environment `production` | K-040 |
| `RELEASE_SIGNING_KEY`, which proves to the VM that a release was approved | GitHub environment `production` | K-040 |
| `GOOGLE_CLIENT_ID`, `ADMIN_EMAIL` | Settings file on the VM, readable only by root | K-012 |
| `RESEND_API_KEY`, for the mail about [requests to host](#requests-to-host). Without it no mail is sent. `MAIL_FROM` is only needed for another sender than `Khuizzz <khuizzz@mctm.web.id>` | Same file | K-013 |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, limited to the bucket `kuis-media`: [steps](#turning-images-on) | Same file | K-019a |
| `SUPABASE_DB_URL`, `SUPABASE_DB_PASSWORD` | GitHub environment `production`, only for migrations (set on 2026-12-24) | Now |
| `KUIS_DB_URL`, `KUIS_DB_PASSWORD`, for the limited role `kuis_server` | Settings file on the VM, readable only by root | K-040 |

Never put any of these in the repo, in a Claude project, or in a cloud environment's variables. Development and tests must work without them.

## Math and code

`web/src/rich`: `parse.ts` finds math and code in a text (plain functions, also used to check [questions pasted from an AI](03-quizzes-and-questions.md#paste-from-ai)), and `RichText.tsx` shows it on every screen.

- **Loaded only when used.** KaTeX with its style is one file, Shiki another, and each language its own. A quiz without them downloads none.
- **Loaded before the clock runs.** Every `state` message has `uses` (`math`, `code`) for the whole quiz, so phones load the files and the usual fonts in the waiting room.
  It never says which question needs them. The server's check (`server/internal/game/uses.go`) may say yes too often, never no;
  both sides are tested with `web/src/rich/cases.json`. The colors of one language load with its first question.
- **A question never waits for them.** Until a file is there, or when it cannot be loaded, the source is shown and can be answered; loading is tried again.
  When formulas appear late, taps are ignored for 0.6 seconds, because the answers move.
- **The server reads the same marks** when it shortens questions for the recap (`rich.go` and `shorten.go` in `server/internal/game`), so a cut never goes through
  a formula and never makes one out of money or code. A change to the rules in `parse.ts` is also made in `rich.go`, and gets a case in `cases.json`, which tests both.
- **Never wider than the screen.** A long formula or line of code becomes a little smaller, then scrolls in its own box; a tap on it still chooses the answer.
  It is measured again when its place or the text size around it changes, which on the projector also depends on the height of the window.
- **The text comes from another person.** KaTeX runs without `trust` and with a limit on sizes, and links or HTML in a formula count as broken.
  So do formulas that define commands (`\def`, `\let`, `\newcommand`, or any name with an `@`): KaTeX limits how often a command is used, not how long the result
  gets, so a short one could freeze every screen. A formula that becomes more than 1,000,000 characters of HTML is refused too. Shiki's colors
  become React elements, not HTML. It uses the browser's regular expressions, because the security policy blocks WebAssembly. Fonts stay separate files, because the policy
  refuses fonts inside a style sheet (`vite.config.ts`).

## Game states

The server alone decides time, score, and state. Laptops and phones only display them.

```
lobby -> question -> closed -> result -> next question ... -> finished
                     |    ^
                     v    |
              discussion -> revote

bluff question: write_bluffs -> guess -> result

after a restart: paused -> the state it was in
```

- The warm-up is the first question with a `warmup` flag, not a separate state. It is never scored.
- After a revote, `closed` shows both distributions, still without the correct answer.
- Every state has a `phase_id`. Clicks carry it, and the server ignores a click meant for an earlier state.
- A question closes early only when every connected player has answered. A phone that just dropped is waited for (8 seconds).
  In a question that a restart interrupted, phones that are not back yet are waited for until time runs out.

| Direction | Messages |
|---|---|
| Phone to server | `join`, `answer` (without `level` it is a draft that counts if time runs out), `bluff` |
| Laptop to server | `start`, `close`, `add_time`, `discuss`, `revote`, `reveal`, `next`, `resume`, `skip_warmup`, `hide_bluff`, `lock`, `kick`, `end` |
| Server to clients | `joined` (reconnect token), `address` (where players join, for the laptop), `state` (full snapshot after every change), `beat` (clock, every 10 seconds), `error` |

- **`host.claim` in the `state` for the laptop** tells which window has the game. The server raises it each time it accepts a window: the time in milliseconds,
  or the last number plus 1, so it also rises after a restart and is not stored in the database. Each window keeps its own number, and the browser keeps the highest.
  A window with a lower one does not reconnect by itself. Players never get it, and a window without a number, from an older version, is not locked out.
- **An [ID number](04-reports.md#id-number) goes along in `join` as `student_id`.** A phone knows only the code before it joins, so it first sends none. When everything else is right and the
  quiz asks for one, the answer is an `error` with `required`, `label`, `hint`, and `max`: `student_id_needed` (not sent), `student_id_missing` (empty but required), or
  `student_id_too_long`. Nobody gets a seat, and the phone joins again with the number, which may be empty when it is optional. A `join` with a token never needs it.
- **The server passes the number on to the database and does not keep it in the game,** so no `state` can contain it. It is never logged, and sent only in the [report](#reports). Without a database it is gone.

## Login

Login is on when `GOOGLE_CLIENT_ID` and `ADMIN_EMAIL` are both set; with only one of them the server does not start. Without them, as in
development, only the computer that runs the server can open the teacher page.

```
/host --> button --> Google --> /masuk#id_token=… --> page sends the token to Go --> session cookie --> /host
```

- **Google must know the exact address.** In the Google client under "Authorized redirect URIs": `https://kuis.mctm.web.id/masuk`, and
  `http://localhost:3109/masuk` for development. Both were added on 2026-12-24. Google accepts no addresses on the Wi-Fi. A new address can be refused
  now and then in the first minutes, until all of Google's servers know it.
- **Google shows the name `mctm.web.id` on the real address,** but its own app name on `localhost` (K-073).
- **There is no client secret.** Google sends only an ID token, in the part of the address that servers and logs never see, and the page removes it at once.
- **An answer from Google counts once, within 10 minutes, and only in the browser that asked for it.** State and nonce come from a secret in a cookie.
- **An account is recognized by Google's own number,** because an email address can change. Only the admin is recognized by a verified address.
- A new account is a `player` and cannot open games. The admin makes it a `host`, and can undo that: [requests to host](#requests-to-host).
- **A session lasts 14 days** or until "Keluar". Only a hash of its token is stored. The cookie belongs to the API address and scripts cannot read it.
- **A running game belongs to the account that opened it.** Its token stays in the browser, so on a shared laptop the next teacher has it too. When a teacher's
  window connects (`host`), the server therefore also checks the session and refuses with `login_required`, `not_host`, or `not_yours`. A teacher who lost access may still finish the game that is running. The page then shows the
  login or the start page, but keeps the game, so its teacher can continue after logging in again. `POST /api/games/check` answers `"other": true` for
  a game that is still running but belongs to another account, and the page does not offer it. After a restart, `games.host_id` tells whose game it is.
- **Logging out closes every window of that login that shows a game or its final screen, at once.** A new login in the same browser does the same.
  The same teacher's other devices, and all players, go on. It works in two ways: the server cuts off the connections of the session that ended, and the page leaves a
  mark in the browser's storage (`kuis:login`) that makes every window with a game load again. The second also reaches a final screen whose game the server
  has already closed, and a window that was still connected after its login had expired. The server then decides what the window may show.
  - From the moment of the logout, the server ignores what the old window still sends, also while its connection is slow to close.
  - The page leaves the mark after a success, and when no answer came, because it may have worked. A login or logout that the server refuses changes nothing.
  - Before a window loads again, it waits until the server can be reached. So "Keluar" without internet does not turn the projector into an error page.
- **Windows without a game** (`Login.tsx`) hide when that mark changes, also when a sleeping window finds out only once it is looked at. They ask the server who is logged in, and show the page again
  only to the same teacher. Until then it stays in the memory of the browser, invisible, because it can hold unsaved text. When another teacher logs in, it is removed.
  The browser does not tell the window that left the mark, so after a logout without an answer that window hides and asks by itself.
- An expired session does not stop a class: a window that is connected stays connected. After a lost connection or a reload, the teacher must log in again.
  When a lost connection takes a final screen away like this, logging in again, in the same window or another one, brings it back, but only for the teacher of that game.
- A game that was opened while login was off cannot be continued after turning it on, and the other way around.
- The server keeps a copy of all open sessions in memory. Anyone can send a made-up session, so checking one never reaches the database. A row changed
  by hand in `users` or `sessions` therefore counts after the next login or restart.
- Logging in and out, and "Kuis saya", share two database connections of their own, so they cannot hold up the answers of a class.
- To try it on a computer: `GOOGLE_CLIENT_ID=… ADMIN_EMAIL=… go run .` in `server/`, then open `http://localhost:3109/host`.

## Requests to host

An account that may not host can ask for it, and the admin decides (K-013). The rules for people are in [05-player-and-host-rules.md](05-player-and-host-rules.md#asking-to-host). They exist only while login is on.

| Request | Who | Sends | Answer |
|---|---|---|---|
| `GET /api/host-request` | Everyone who is logged in | | `open`, the account's own `request` (`status`, `name`, `institution`, `asked_at`, `decided_at`, `version`; without `status` when it never asked), `again_at` when it has to wait, `answer_max`, and `mail` (whether an approval is mailed) |
| `POST /api/host-request` | Same | `name` and `institution` | The same as above (201) |
| `GET /api/admin/hosts` | Admin | | `open`, `mail` (whether mail is on), and `accounts`: those who wait, then the hosts, then the rest, the latest first, at most 500 |
| `PATCH /api/admin/hosts` | Admin | `open` | `open`. It is off until the admin turns it on |
| `POST /api/admin/hosts/{id}` | Admin | `decision`: `approve`, `refuse`, or `revoke`, and the `version` that the page shows | The account |

- **Refused with:** `requests_closed` (403), `already_host`, `request_waiting`, `request_too_soon` (with `again_at`), `requests_full`, and `request_changed` (409), `name_invalid` and `institution_invalid` (400),
  `account_not_found` (404), and `not_admin` (403). `request_changed` means that the page is out of date, for example because another window decided. The same decision again is not an error.
- **A decision counts at once,** also in windows that are already open, because the role changes in the database and in the copy of the accounts together. A login at the same moment finishes first.
  When the database gives no answer to a decision that was sent, the server reads the role again. If it cannot, somebody who was losing access has none for now.
- **Limits:** one request per account, 7 days between a refusal and the next request, at most 100 that wait, and per address the same limit as [logins](#limits-per-address). This is server configuration, not a host setting.
- **A teacher who lost access can finish a running game:** `POST /api/games/check` and the socket still work for the owner of a game, and nothing else does.
- **Mail is on at the real site** since 2026-12-31. For a new VM or key, add `RESEND_API_KEY` to `/etc/kuis/server.env` and run `kuis-update --now` while no game is running. Without it the log says so.
- **Mail** goes through Resend: to `ADMIN_EMAIL` for each request, and to the account when it is approved. At most 30 a day, because the free 100 a day are shared with other projects, and at most 20 of them about
  requests, so that approvals can always be mailed. The server tries 4 times
  in 11 minutes, and mail that is still waiting is lost when it stops. Nothing depends on it: the Admin page shows every request. The log never has an address.

## Quizzes

`GET /api/quizzes` lists the host's own quizzes and the sample, and `GET /api/quizzes/{id}` describes one for the start page. Neither sends the questions or
the correct answers.

- Every quiz in the list, and the answer of `POST /api/quizzes`, has `unfinished`: the number of questions with at least one issue, 0 when there are none.
- `GET /api/quizzes/{id}` has `issues`, the same list as [below](#editing-questions), and also works for a draft or a quiz without questions.
- `POST /api/games` refuses an unfinished quiz with `quiz_unfinished` (422) and its `issues`; the list is empty when the quiz has no questions. `quiz_invalid` (422), with
  a `detail`, means a mistake in the sample file or in the settings of the quiz.
- `GET /api/quizzes/{id}` has `changed`, the settings that differ from the defaults in a few words. It never has the text of the warm-up question, because the start page may
  be on the projector.
- `POST /api/quizzes` makes an empty quiz from a `title`, or a copy of the quiz in `from`. `settings` replace those of the copy. `settings_from` copies only the settings of a quiz, and then
  `settings` are used when that quiz is gone. With none of the three, the quiz starts with the [preset](#presets) that is marked for new quizzes. Quiz and settings are stored in one statement.
- `POST /api/games/check` with the `code` and `token` of a game answers `{"running": true}` while that game can go on. It does not attach to the game. A wrong token, an
  unknown code, and a finished game all get `false`, so it tells nothing to anyone without the token. It is a POST to keep the token out of addresses and logs.
- Issues are found when they are asked for, not stored. The list therefore reads all questions of the host in one query, and checks one quiz at a time.

## Editing questions

Only the owner of a quiz can use these two requests, because they contain the correct answers. For another host the quiz does not exist: the answer is
`quiz_not_found` (404), as it is for the sample quiz. Without a login it is `login_required` (401), and for an account that may not host `not_host` (403).

| Request | Sends | Answer |
|---|---|---|
| `GET /api/quizzes/{id}/questions` | | `title`, `questions` (in order, in the format of a [quiz file](03-quizzes-and-questions.md#paste-from-ai), plus `settings`), `revision`, `issues`, the `settings` of the quiz (for a copy), `limits`, `types` with the number of options of each type, and `phone`: the quiz's own `time_limit`, `multiplier`, and `question_on_phone` for the preview, `host` (the owner), and `images` (`bytes` and `side`, the most that an image may have, and `url`, to which the key of an image is added; missing while images are off). A stored value that cannot be used counts as its default there |
| `PUT /api/quizzes/{id}/questions` | `revision` and all `questions` | The new `revision`, and `issues` |

- **A save replaces all questions in one transaction, or changes nothing.** The editor sends back every field it received, also those it does not show, such as
  a question's own settings. An unknown field is refused, so it is never lost silently.
- **`revision` stands for the content of the questions,** and needs no column in the database. When the stored questions are no longer the ones the window
  started from, the save is refused. Repeating a save is safe. Renaming a quiz does not count as a change of its questions.
- **`issues` lists what is wrong:** `{"question": 2, "code": "option_empty", "option": 3}`. Both numbers start at 1, like `correct`; `setting` names the key of a wrong setting.
  With only the first group of codes the quiz is [saved as a draft](03-quizzes-and-questions.md#drafts-and-limits):

| Codes | Result |
|---|---|
| `text_missing`, `options_too_few`, `option_empty`, `correct_missing` (`correct` is 0) | Saved, but no game can be opened (`quiz_unfinished`) |
| `type_unknown`, `options_too_many`, `correct_invalid`, `setting_invalid`, `image_unknown`, `text_too_long`, `option_too_long`, `explanation_too_long` | Not saved |

`image_unknown` means that the `image` of the question is not a stored image of this host. The server asks the database once for all images of the quiz, also while images are off,
and only after everything else in the quiz can be saved. A quiz of another host, or one that is gone, still gets `quiz_not_found`. "Simpan sebagai kuis baru" leaves out the images that get
`image_unknown`, for example because another account is logged in and the page has not heard of it (K-093), and says how many.

The list stays short whatever is sent: only as many options are checked as the type can have, and settings that do not belong on a question are
reported once per question.

| Error | Status | Meaning |
|---|---|---|
| `questions_invalid`, with `issues` | 422 | At least one code of the second group |
| `question_limit` | 422 | Too many questions |
| `quiz_changed` | 409 | Saved from another window in the meantime |
| `quiz_too_large` | 413 | The request is larger, or has more separate values, than a full quiz can have. It is refused before it is decoded, because a few megabytes of tiny values would fill the server's memory |
| `bad_request` | 400 | Not the expected format, or no `questions` at all |
| `failed` | 503 | The server cannot save now: the database does not answer, too many quizzes are handled at once, or the request arrived too slowly. The editor tries again by itself |

### Memory

The server's container has 256 MB, and a full quiz of 2.5 MB takes many times its size while it is handled. Every request that reads or writes a whole quiz
(list, details, copy, questions, settings, save, open a game) therefore goes through `bounded` in `server/bounded.go`:

1. **Reserve** the bytes that come in or go out: about 21 MB for everyone, a quarter of it for one host. Slow connections of one host cannot block the
   others, and ordinary quizzes are so small that they hardly count. An answer can be somewhat larger than reserved, because JSON writes `<`, `>`,
   and `&` as six characters: a full quiz of only `<` gave 3.5 MB, with 2.6 MB reserved.
2. **Receive** the whole body.
3. **Take one of 3 slots** to decode, check, and store the quiz. It is kept during the database call, because the quiz is still in memory then. That costs
   hardly any speed: these calls share the two database connections of "Kuis saya". Only the last step of opening a game, storing it, uses the
   connections of the live games. One host gets at most 2 of the 3, so one host with many requests cannot make all the others wait.
4. **Give the slot back, then send the answer,** so a slow browser never holds a slot. An answer that is not received within 30 seconds is cut off.

Whoever has to wait does so for at most the 10 seconds of a request, and then gets `failed`. When the browser leaves, the
waiting ends. Only a save (`PUT`) that has fully arrived is still made within that time, so a teacher who closes the editor does not lose the last
edits. A copy or a new game is not, because nobody would be there to use it.
A new request that handles whole quizzes must use `bounded` too. So does a save of the [settings](#changing-settings), although it is small (at most 64 KB): it
must not get lost either when the teacher closes the page, and one that arrives too slowly must be tried again instead of being called wrong. A [report](#reports) and the [presets](#presets) use it too,
except for deleting one, because 20 of them can be 1.3 MB together.

Measured on 2026-12-25 with 20 full-size saves at the same moment, a real Postgres, and 0.1 second per query: 204 to 218 MB before, and 68 to 70 MB after.
With the limit per host lifted, as if they were different hosts, it is 89 to 97 MB, and 128 MB when the database answers at once.
It was not measured again after one host was limited to 2 slots, which can only lower these numbers.

## Changing settings

Only for the owner of the quiz, with the same refusals as for its questions, because the warm-up question contains its answer.

| Request | Sends | Answer |
|---|---|---|
| `GET /api/quizzes/{id}/settings` | | `title`, `host` (the owner, for the [presets](#presets)), `groups` and `settings` (the [schema](09-configuration.md#fields-of-an-entry), in order), `values` (only what differs from the defaults), `revision`, `problems`, `advice`, `ranges` of the confidence levels, and the `limits` and `types` of a question |
| `PUT /api/quizzes/{id}/settings` | `revision` and all `values` that differ from the defaults | The new `revision`, `problems`, `advice`, and `ranges` |

- **A save stores every value that can be used.** For the others the stored value stays, and `problems` names them: `{"setting": "time_limit", "code": "out_of_range"}`, with `level` and
  `field` for a confidence level, `option` for the warm-up question, and `other` for the second setting of a pair. A setting that is not sent goes back to its default.
- `revision` works as for questions and stands only for the settings, so the two never conflict. The row of the quiz is locked while a save compares and stores.
- **An old `revision` together with a value that is refused is always `quiz_changed`.** The answer to such a save would otherwise hide that another window changed that setting, and the next
  save would overwrite it. A save whose answer was lost can therefore be repeated without a conflict only when every value was fine, or when nothing was stored. A needless
  conflict loses nothing: the page keeps what was typed and offers a new quiz.
- **Settings that this version does not know,** for example after going back to an older release, stay stored but are not sent or used. This holds for the settings of a quiz, not for
  running games, which do not continue then ([K-088](BACKLOG.md#known-issues)). A known setting with a stored value outside its range or choices keeps the quiz from being played
  (`quiz_invalid`) until it is changed; the settings screen shows it.
- **The limits that came with this screen count only when a host saves a new value:** the length of a level's name, no two levels with the same name, all points written out, and the lengths of the
  warm-up question. Older quizzes and games that continue after a restart play with what they have. Such a value is no problem on any page and does not hold up other
  settings, until the host changes it.
- `advice` holds warnings about allowed values: `warn` (the text is in the schema), `never_best` for a level, and `guess_pays` with the number of options for which a blind guess does
  best at the highest level.
- The errors are those of the questions: `quiz_changed`, `quiz_too_large`, `bad_request`, and `failed`, after which the page tries again by itself.

## Images

`POST /api/images` stores an image for a host. The body is the file itself. Only a host may send one, with the same refusals as for quizzes. The answer (201) has `key`, `url`, `width`, and
`height`. The question editor uses it, and [the game](#images-in-a-game) shows the images.

- **Only JPEG and PNG,** at most 500 KB and 1600 pixels on the longest side. The server looks at the bytes, not at what the browser says, and reads only the start of the file, because
  decoding a whole image takes many times its size in memory. So a file that is damaged further on is accepted, and hidden data, such as the place where a photo was taken, is not
  removed: [the browser](#in-the-browser) draws every image anew before it sends it.
- **The address tells nothing.** The key is random (130 bits) and does not come from the quiz, the host, or the file name. Everyone who has the address can load the image, so a
  phone never gets the address of a coming question.
- **A question has the key in `image`,** or no such field. A copy of a quiz has the same keys, so several questions can use one file.
- **The editor adds `?host=`** with the `host` of its quiz, as for the [presets](#presets), so an image never goes to the next teacher on a shared laptop: `other_account` (403).
- **An image never changes,** so browsers keep it for a year.
- **The row comes first, then the file.** `kuis.images` gets a row without `stored_at`, the file goes to R2, and then `stored_at` is set. The host gets the key only after that. When R2 refuses
  the file or cannot be reached at all, the row is removed. When it is not certain whether the file arrived, the row stays without `stored_at`, so nothing in the bucket is ever unknown. **A question may only
  use an image with `stored_at`.** Rows without it count toward the limits until they are [cleaned up](#cleaning-up-images).
- **Limits:** 1000 images per host, and 2 GB for all hosts together. One image is let in at a time, so uploads at the same moment cannot pass a limit together.
- **Uploads never hold up quizzes or a game.** They do not use the slots of [`bounded`](#memory), because sending a file to R2 can take seconds. They have 3 slots of their own, 2 for one
  host, taken before the file is received, so at most 3 files are in memory. The rows use the two connections of "Kuis saya", but not while the file is sent.

| Error | Status | Meaning |
|---|---|---|
| `image_type` | 415 | Not a JPEG or PNG |
| `image_too_large` | 413 | More than 500 KB |
| `image_dimensions` | 422 | More than 1600 pixels wide or high |
| `image_limit` | 409 | This host has 1000 images |
| `image_storage_full` | 409 | All hosts together have 2 GB |
| `images_off` | 501 | The server has a database but no R2 settings. The editor then shows no field for images, and a question that has one keeps it |
| `failed` | 503 | R2 or the database does not answer, too many uploads at once, or the file arrived too slowly. Trying again is safe |

Without a database, for development and tests, images stay in memory (at most 50 MB) and the server serves them at `/media/<key>`. With only some of the three R2 settings, or with R2
but without a database, the server does not start.

### In the browser

`web/src/host/editor`: `image.ts` prepares the file, `uploads.ts` keeps track of what is on its way, and `ImageField.tsx` shows it.

- **Every image is drawn anew on a canvas,** upright, so nothing hidden in the file goes along, and at most as large as the server allows.
- **A photo becomes a JPEG** of about 300 KB, with less quality until it fits, and then with fewer pixels, never over the limit of the server. A drawing or screenshot stays a PNG when that is at most
  150 KB, and one with transparent parts as long as the server takes it. Otherwise it becomes a JPEG on white.
- **A file over 40 MB or 70 megapixels is refused before it is decoded,** because it could take all the memory of a phone. A file that the browser cannot read, such as HEIC in Chrome, gets a message.
- **An upload belongs to its question,** not to its place in the list. It lands there after moving the question or opening another one, and also in a deleted question that is brought back.
- **The space for an image has a fixed height,** so nothing moves when it arrives (`ZoomImage` in `web/src/player/Picture.tsx`, for the preview and the game).

### Images in a game

- **The server sends whole addresses,** in `image` of the question, of the recap entries, of the answer key, and of the questions in a report. It makes them from the stored key and `R2_PUBLIC_URL` when it
  sends them (`hub.ShowImages`, before games are restored), so another address needs no change to saved games. While images are off, `image` is left out everywhere.
- **A phone gets an address only together with its question,** because anyone who has the address can open the image. So phones load it when the question opens, and not earlier.
- **Only the teacher's laptop gets `next_image`,** the image of the next question, and loads it early. So it is on the projector at once. The warm-up is never announced this way, and has no image.
- **An image that fails is tried again** after 1, 3, and 8 seconds, and then with a button (`Picture` in `web/src/player/Picture.tsx`). In the recap and in reports, images load only when they come near the screen.

### Cleaning up images

Ten minutes after its start and then once a day, the server deletes what nobody uses (`CleanUp` in `server/internal/images/r2.go`). Only a server with R2 does this.

- **Unused** means in no question of any quiz and in no saved game. Games are never deleted and their reports show the images, so an image that was in a game stays.
- **It waits 7 days** after the server first saw that nothing uses the image (`unused_since`). A teacher can bring back a question or an image in the editor, and a new upload is not in a saved question yet.
  A question that is saved with the image starts the wait again, so an image is never deleted while it is being saved.
- **An upload that stopped halfway** is deleted after one day.
- **The file goes first, then the row,** so nothing in the bucket is ever unknown. When R2 fails, the log says so and the rest waits for the next day. An image whose time is up loses `stored_at` before that, so no
  question can start to use it.
- **Copies can stay for a while** in the cache of Cloudflare and of browsers, because an image may be kept for a year. Clearing that cache would need another key, which the server does not have.

### Turning images on

**Done on 2026-12-31.** The steps are for a new VM or a new key. Without them images are off, the editor shows nothing of them, and everything else works.

1. **Public address:** in Cloudflare, R2 > `kuis-media` > Settings > Custom Domains, add `kuis-media.mctm.web.id`. Leave the `r2.dev` address off.
2. **Key:** R2 > Manage API tokens > create a token with **Object Read & Write**, only for the bucket `kuis-media`. Cloudflare shows the Access Key ID and the Secret Access Key once.
   The token value alone is enough too: the Access Key ID is the ID of the token, and the Secret Access Key is the SHA-256 of its value.
3. **VM:** add three lines to `/etc/kuis/server.env`, without quotes: `R2_ACCOUNT_ID` (on the R2 overview page), `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY`. `R2_PUBLIC_URL` is only
   needed for another address than `https://kuis-media.mctm.web.id`. `kuis-update` passes the whole file to the server, so the script does not change.
4. Run `kuis-update --now` while no game is running. `docker logs kuis` then says "images are stored in R2".

The security policy (`img-src`) lets browsers load images from `https://kuis-media.mctm.web.id`: for the site on Cloudflare in `web/public/_headers`, where another address must be changed by
hand too, and in `server/main.go`, which takes it from `R2_PUBLIC_URL`.

## Presets

Only for the host who owns them, because a warm-up question in a preset contains its answer. For another host a preset does not exist. What a preset does is in
[09-configuration.md](09-configuration.md#presets).

| Request | Sends | Answer |
|---|---|---|
| `GET /api/presets` | | `builtin` (`key`, `label`, `help`, `values`), `own` (`id`, `name`, `values`, `for_new`; the oldest first), `own_max`, and `name_max` |
| `POST /api/presets` | `name`, `values`, and `for_new` | The preset (201). The same name with the same values is not an error, so a save can be repeated; it can set the mark but not remove it |
| `PUT /api/presets/{id}` | `values` | The preset |
| `PATCH /api/presets/{id}` | `name`, `for_new`, or both | The preset. A mark takes away that of any other preset |
| `DELETE /api/presets/{id}` | | `ok` |

- **The page adds `?host=` with the `host` of its quiz's settings.** When somebody else is logged in by now, for example on a shared laptop, the server refuses it with `other_account` (403).
  So a page that was left open never shows or changes the presets of the next host, or adds to them.
- **The page applies a preset itself** and saves the quiz as after any other change. Only a new quiz gets its values on the server.
- **A save with a value that cannot be used stores nothing:** `preset_invalid` (422) with `problems`, as for the settings.
- **Reading leaves out stored values that this version does not know or cannot use,** also for a new quiz. They stay stored.
- The other errors are `preset_name_taken` and `preset_limit` (409), `preset_name_invalid` (400), and `preset_not_found` (404).
- Saves of one host wait for each other (an advisory lock in the database), so the limit and the single mark also hold when two arrive together.

## Reports

Only for the host who opened the game, and only once it is finished, because a report has the correct answers, names, and ID numbers. What it shows is in [04-reports.md](04-reports.md#the-report).

| Request | Answer |
|---|---|
| `GET /api/reports`, with `?before=` the `id` of the last one for older ones | `reports` (`id`, `title`, `opened_at`, `players`; the newest first, at most 50), `more`, and `database`: false when the server has none, and then there are no reports |
| `GET /api/reports/{id}` | `title`, `opened_at`, `incomplete`, `changed` (settings that differ from the defaults), `id_label` (missing when no ID number was asked for), `grade_round`, `total`, `warmup`, `letters`, `questions` (`secret`: the class never got to see the correct answer), and `players` |

- **Both queries filter by `games.host_id` from the session and by `finished_at`.** An unknown game, one that still runs, and one of another host all get `report_not_found` (404). With login off, only games without
  a host exist. `report_broken` (422) means that the stored game cannot be read.
- **The numbers come from the game's own code.** `server/internal/game/report.go` rebuilds the game as after a restart and asks it for points and correct answers, so a rule is never written twice.
- A player's `marks` have one text per question with one sign per round: `+` correct, `x` wrong, `-` no answer. The page makes the CSV file from them, so there is no address with a file.
- The final screen gets `host.report`, the number of its report, but no ID number. The restart after a release does not read ID numbers either (`FinishedGame` does, in `store/reports.go`).
- **The end of a game can be stored before the last answers,** because each player's writes go their own way. So `report_saving` (409) comes back while something about a player of this game still waits in the server's queue.
  Before the end itself is stored, the answer is still `report_not_found`. The list does show the game while it is saving; its number of players may still rise.
- **That lasts at most a minute after the end,** by the database's clock. The end went through the same queue, so the database was reachable then, and a write that hangs is tried again within 7 seconds. What still fails after
  about 8 tries may fail forever, and must not keep the report away. It then opens with `incomplete`: true.
- **`incomplete` also stays when a player has no score.** The score is the last write about a player, so without it the server stopped too early or the database refused something. The server does not write a score after a
  refused write, and does not fill in missing scores after a restart. Two losses stay invisible: a player whose joining was never stored has no row at all, and answers that were lost while the game still ran
  are also missing from its final screen when it continues.

## Configuration

Gameplay code reads every rule from the game's resolved settings, never from constants. Tests must include non-default
settings. See [09-configuration.md](09-configuration.md) for the schema and precedence.

## Database

Martin chose Supabase instead of SQLite on 2026-12-24. The Go server saves to it when `KUIS_DB_URL` is set. Without that,
development and tests keep games in memory only.

- **Only the Go server connects.** Browsers never use Supabase directly, so the publishable key is not needed. Otherwise a player could read
  the correct answers.
- **Every table goes in the schema `kuis`, never in `public`,** because Supabase serves `public` to browsers. A check fails if this is broken.
- **The server logs in as `kuis_server`,** which can use the rows but cannot change or drop tables. The server refuses to start with a stronger role
  or with an address that does not check that the other side is really Supabase (`sslmode=verify-full`).
- **The game never waits for the database** (about 0.1 second per query from Indonesia). Writes queue per player, go out grouped over four
  connections, and are retried until they succeed. A write that fails is retried alone, so it holds up its group for at most 3 seconds. A phone shows "Menyimpan…" until its answer is stored, then "Jawaban terkunci".
- When the database is down, a running game continues and is saved afterwards, but a new game cannot be opened. If the server itself stops
  during that time, answers that still say "Menyimpan" are lost. A normal stop first waits up to 8 seconds for the queue.
- **After a restart** the server reads all unfinished games, and those that finished in the last 30 minutes, before it accepts connections. Otherwise
  phones would be told that their game is gone and forget their seat. A game that was being played is `paused`; the waiting room and the final screen
  simply come back. A choice without a confidence level is not saved, so that player answers again. A game that cannot be read is skipped and logged.
- A game in which nothing happened for 6 hours is finished instead, with its scores.
- **Only one server per database.** Two would both continue the same games, so stop the old one before starting the new one.
- Connect through the session pooler. The direct address is IPv6 only, which GitHub Actions cannot reach.
- **Free plan:** 500 MB, no automatic backups, and a project is paused after about a week with little activity. The nightly backup (K-041)
  therefore matters more, and also keeps the project active.

### Connecting the server

Needed once, before the first release (K-040):

1. In the Supabase SQL editor, run `alter role kuis_server password '…'` with a new long password.
2. Set `KUIS_DB_PASSWORD` to it, and `KUIS_DB_URL` to the session pooler address with `?sslmode=verify-full&sslrootcert=<file>`.
   The file is Supabase's CA certificate, from the SSL section of the database settings in its dashboard. The user in that address should be
   `kuis_server.<project ref>`, in the same form as `postgres.<project ref>`. Tried against Supabase on 2026-12-24.

### Migrations

1. Add a file with `supabase migration new <name>` in `supabase/migrations/`. Never edit one that has been merged; add a new one.
2. Every PR applies all migrations to an empty test database and runs `supabase/check.sql`.
3. The next **Release** applies them after Martin's approval, before the new server starts. There is no separate workflow for it.
4. When another PR with a newer migration was merged first, rename yours to a newer time. GitHub checks this.

A migration must also work with the server version that is still running: add first, remove in a later release. This works the same from the
Mac and from a Claude project, which needs no database password.

## Data

| Table | Content |
|---|---|
| `users` | Google account number, email, name, role (player or host; the admin is only in `ADMIN_EMAIL`), last login |
| `host_requests` | Per account that asked to host: the name and institution as typed, status (`waiting`, `approved`, `refused`, `revoked`), when it asked, when the admin decided, and a `version` that goes up with every change |
| `site` | One row with what the admin turns on for the whole site: `requests_open` |
| `sessions` | Login sessions (only a hash of the token is stored) and when they end |
| `quizzes`, `questions` | Quiz settings, question content, correct answer, explanation, and the key of its image; backup distractors come with K-031. A quiz belongs to one host (`host_id`); without login, to the computer that runs the server. The sample quiz file is copied here each time it is opened, and belongs to nobody |
| `presets` | A host's saved presets: name, settings, and whether new quizzes start with it (`for_new`, one per host). Quizzes do not refer to them |
| `images` | Every file in the bucket `kuis-media`: its key, type, size, width and height, host, and `stored_at`, which is empty until the bucket confirmed it, and `unused_since`, for [cleaning up](#cleaning-up-images) |
| `games` | Code, state, progress, snapshot of questions and settings at play time, and the host when login is on |
| `players` | Nickname, ID number (`student_id`, empty when not asked or left empty), and final score; the account comes later. Reconnect tokens are stored only as a hash |
| `answers` | Question, round, option, confidence, time, points of that round |
| `bluffs` | Author, text, number fooled, hidden or not |

Drafts, meaning a choice without a confidence level, are stored only when they become answers because time ran out.

Questions are copied when a game starts, so editing a quiz never breaks old reports. Each answer is saved to the database
before the phone is told it was saved.

## Security

- In a live game, the correct answer is never sent to phones or the laptop before the reveal, so it cannot be read from the browser. The
  [question editor](#editing-questions) is separate from the game, and sends it only to the logged-in owner of the quiz.
- Only the owning host can control a game, and see, change, open, or delete a quiz or a preset, or read a [report](#reports). For another host it does not exist.
- A host can have 200 quizzes and 20 presets, and the size of a quiz is limited, to protect the free database. This is server configuration, not a host setting.
- The Admin page is only for the Google account set in `ADMIN_EMAIL` on the server. Every request of that page is checked there again. The database can store only `player` and `host`, so nobody becomes an
  admin through it.
- Connections, wrong codes, and login requests are [limited per address](#limits-per-address), but loosely, because a whole class usually shares one Wi-Fi address.
- Google's keys are fetched at most once a minute (5 seconds after a failure or an answer without a usable key), however many tokens with a made-up key arrive. In between, the known keys keep working.
- The server checks the type and size of an [image](#images) by its bytes, and its address cannot be guessed. User text is always rendered as text, never as HTML or code. The one exception is the HTML that KaTeX makes from a [formula](#math-and-code).
- WebSocket and API requests are accepted only from the Khuizzz origin. The site and the server have different addresses, so the server allows
  exactly that site (CORS) to send the session cookie.
- The container runs without extra privileges and with a memory limit, per the VM rules.

### Limits per address

In `server/limits.go`. An address may do a number of things at once, and gets some back every second. What is refused does not count, so
waiting always helps. A request to `/ws` that is not a WebSocket, or that comes from another website, is refused without counting. Otherwise any
page that somebody at a school has open could use up the connections of that school.

| What counts | At once | Back per second | When it is used up |
|---|---|---|---|
| WebSocket connections | 1200 | 50 | 429 before a connection opens. The page says "Menyambung lagi…", keeps the seat, and tries again after 0.4 seconds, then ever later, up to 5 seconds |
| Wrong game codes | 1200 | 10 | `too_many_codes` for new players at that address, also with a right code. A right code uses nothing, and a phone that already has a seat always returns |
| Starting or finishing a login, and sessions that do not exist | 600 | 5 | 429 `failed` ("try again in a moment"). A real session and logging out always work |

**Why a school is not refused.** The server takes 120 players, so a full class can connect 10 times each at the same moment. Three such classes at one
address, 360 phones, can each mistype the code twice and then join, all at once (1080 connections, 720 wrong codes). A quiz that asks for an ID number needs one more
connection per phone, after the player has typed it. If they do run out, 50 connections per second let all 360
back in within about 8 seconds. For logins, 600 is 300 teachers at once, because one login is two requests.

**What it stops.** One address holds at most about 1950 connections that are not in a game (1200, plus 50 for each of the 15 seconds that one may
last: 10 to say who it is, and up to 5 to close). At about 32 KB each that is 62 MB of the 256 MB. Trying all 900,000 codes takes one address about 25 hours, also when it sends many at the same moment.

**Which address.** The release starts with `-behind-cloudflare`. Every request then comes from the Cloudflare Tunnel, and `Cf-Connecting-Ip` names the visitor;
Cloudflare overwrites whatever the visitor sent. The header is believed only with that flag and only from a private or local address. This
is safe because the container's port is open only on the VM itself (`127.0.0.1`), so **never publish that port wider**.
`X-Forwarded-For` is never used, because a visitor can write it. Without a valid header a request is not limited, and the log says so: otherwise everybody would share
one limit. With the flag, a request from any other address also gets a line in the log: its header is ignored and the address of the connection counts, so
everybody who comes that way shares one limit. **Neither line should appear after a release**; if one does, the limits do not work as described here.
Without the flag, the address of the connection itself counts, and this computer is not limited.

- IPv6 counts per /64, because one device can use all addresses in it.
- Each limit remembers at most 10,000 addresses. When there are more, one is forgotten, which only gives it a new start.
- Refusals and failed logins write at most one line per 10 seconds each, without the address.
- Somebody who floods from a school's Wi-Fi can keep others at that school from connecting while it lasts. Many addresses at once are not
  stopped here; that is for Cloudflare.

## Privacy

- Guests: nickname, student ID, and answers are deleted after 90 days, or sooner if the host chooses. Per-question summaries stay, without names.
- Logged-in users: history is kept until they delete their account from the Profile page.
- **Neither deletion above exists yet** (K-036, K-035). Until then, people ask through the contact link on the data page.
- The page `/privasi` explains what is stored, for players and teachers, and is linked from the join and login pages. There are no ad trackers.
  Its text is `privacy` in `web/src/strings.ts`: change it in the same PR as anything that is stored, shared, or deleted.

## Staying in the Cloudflare free tier

| Service | Free limit | Expected Khuizzz usage |
|---|---|---|
| Static files | Unlimited | Safe, because there is no Worker script |
| R2 storage | 10 GB | Capped at 2 GB, about 10,000 images of 200 KB |
| R2 writes (Class A) | 1 million per month | One per image, plus daily backups |
| R2 reads (Class B) | 10 million per month | A 120-player class with 20 images = 2,400 |

The R2 limits are shared with Martin's other projects, so check account usage before release. Images are shrunk in
the browser and uploaded through the Go API, which enforces the 2 GB cap and rejects uploads with a clear message.

**Buckets:** `kuis-media` (question images) and `kuis-backup` (database backups) were created on 2026-12-24.
`kuis-media` has its public address since [images were turned on](#turning-images-on) on 2026-12-31; `kuis-backup` is still empty and always stays private. On 2026-12-24 all projects together used about
4 GB of the free 10 GB.

## Backups

Every night the database is copied to `kuis-backup` and kept for 14 days. Test a restore once before release.
