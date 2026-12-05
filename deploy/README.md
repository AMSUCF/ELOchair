# Running ELOchair on ELO's server

ELOchair runs as four containers: the app, Postgres 16, a backup service that dumps the database every hour and copies the files people added to proposals, and Caddy, which obtains HTTPS certificates automatically. Everything in this runbook is done from a checkout of this repository on the server.

## What the server needs

- **Host:** Linux with Docker Engine and the Docker Compose plugin.
- **Memory:** 2 GB is enough for now. Allow 4 GB once the on-server model worker for reviewer matching arrives.
- **Domain:** a DNS name pointing at the server, for example `chair.eliterature.org`, with ports 80 and 443 open.
- **Mail:** an SMTP account allowed to send as the `MAIL_FROM` address. SPF and DKIM for `eliterature.org` must cover it, otherwise sign-in emails land in spam.
- **Disk:** room for the files people add to proposals, where a conference's form asks for any (see "Files"), and the same again for the copy the backups keep of them.
- **Backups:** disk space for 82 database dumps and one copy of every file, and somewhere off the server to copy them to.

## Install

```bash
git clone https://github.com/AMSUCF/ELOchair.git /srv/elochair
cd /srv/elochair
cp deploy/.env.example deploy/.env      # then edit: domain, database password, SECRET_KEY, SMTP
docker compose -f deploy/docker-compose.yml up -d --build
```

Database migrations run automatically when the app starts. Check health with `curl https://chair.eliterature.org/healthz`.

If the server sits behind a TLS-intercepting proxy, which is common on university networks, `npm ci` inside the build fails with `SELF_SIGNED_CERT_IN_CHAIN`. Pass the proxy's CA certificate to the build:

```bash
docker build --secret id=extra_ca,src=/path/to/proxy-ca.crt -f deploy/Dockerfile -t elochair:latest .
docker compose -f deploy/docker-compose.yml up -d --no-build
```

## First-time setup

Run the command-line tool inside the app container:

```bash
alias elochair='docker compose -f deploy/docker-compose.yml exec -T app node apps/server/dist/cli.js'
elochair seed                                   # adds elo2026 (archived) and elo2027 (draft placeholder) if missing
elochair site-admin you@example.org             # a site administrator
elochair grant chair@example.org elo2027 chair  # roles: admin, chair, track_chair, reviewer
elochair grant tc@example.org elo2027 track_chair --scope track_key
# Files on the host are not visible inside the container, so pipe them in on standard input:
elochair import-config /dev/stdin --phase cfp_open < elo2027.json   # once the 2027 CFP is final
# A dry run for committee volunteers, as a separate conference with its own window:
elochair import-config /dev/stdin --slug elo2027-dryrun --phase cfp_open \
  --window 2026-12-01T00:00:00-05:00/2026-12-15T23:59:00-05:00 < elo2027.json
elochair set-phase elo2027 cfp_open                                 # opens the call (forward only)
elochair export-config elo2027 > elo2027.json                       # and back out again
```

Phases move forward only (`draft ⇄ cfp_open` is the one exception), whether through `set-phase` or `import-config --phase` on an existing conference. Any other move needs `--force --reason "…"`, and every move is audited with from, to and reason. A refused `import-config` changes neither the configuration nor the phase. It is also refused, whatever the flags, when the new configuration would give a submitted proposal a problem it does not have now (a shorter limit, a new required answer, a format that would need a lead): the message names the formats, how many proposals and which problems. `--force` is about the phase and does not override this. `seed --force`, which rebuilds the built-in placeholders, is refused in production.

After the first import, chairs can adjust the conference's details, deadlines, limits and texts in the app ("Settings", in the menu of "Manage conference"); every save is reviewed first and recorded. Adding or removing formats and fields is still done with `import-config`.

People sign in with a link sent to their email; there are no passwords.

## Files

A conference's form can ask for pictures (a field of kind `files` in its configuration: spec 05, §1.5). No conference has such a field until its configuration is imported with one.

**Where they are.** On the server's disk, in the Docker volume `files-data` (`elochair_files-data` in `docker volume ls`), which the app has at `/data/files` and names with `FILES_DIR`. Never in the database: the database holds a row for each file, and the file's name on the disk, which is of the app's own making. The backup service has the same volume read-only.

- **`FILES_DIR` and the volume belong together**, and `docker-compose.yml` sets both. Where `FILES_DIR` names a directory the app cannot write to, the app does not start, and its log says why. Where `FILES_DIR` is not set at all, the app runs, says so once in its log, and refuses every upload in plain words; `import-config` then refuses a configuration that asks for files.
- **Use the volume, not a directory of the host.** The files are readable by any user inside the containers that mount them (the backup service is another user than the app), and a volume is reached only through Docker. If you mount a directory of the host instead, keep the directory above it closed to other users.
- **Nothing serves that directory.** A file is sent by the app alone, to whoever may see the proposal's answer it belongs to. Do not point a web server at the volume.

**What the app holds an upload to.** The numbers are the app's own (`FILES` in `packages/schema/src/files.ts`), and a configuration sets a field's two within them:

| | |
| --- | --- |
| One file | 10 MB at most; a field may set less (`maxMegabytes`) |
| One field | 10 files at most; a field may set fewer (`maxFiles`) |
| One proposal | 20 files and 50 MB on the disk, over all its fields |
| One picture | 40 million pixels at most; stored no larger than 2560 pixels on a side |
| Its small copy | a WebP no larger than 480 pixels on a side, made with it, for lists; a few tens of kilobytes and never more than 256 KB, counted toward none of the limits above |
| One person, and one proposal | 40 uploads and 200 MB read in 15 minutes |
| One person, in a day | 250 MB added to the disk as stored, counting what they removed since |
| The whole server | 10 uploads held at once, one of each person's; 2 pictures worked on at once |
| One upload | has to keep arriving (128 KB at least in every 5 seconds); 120 seconds at most in all |
| The whole directory | **`FILES_MAX_TOTAL_MB`, 5120 (5 GB) unless `deploy/.env` says otherwise**: everything in the volume counts, removed files that wait a day for the sweep among them |
| The disk | **`FILES_MIN_FREE_MB`, 5120 (5 GB) unless `deploy/.env` says otherwise**: no file is taken while fewer megabytes are free, or where the free space cannot be read |

**The proxy in front has to let a file through.** A request's body may be 10 MB for the one address that takes a file, `POST /api/submissions/<id>/fields/<field>/files`. The Caddy of this stack is set so (`deploy/Caddyfile`). Where nginx sits in front instead, its own limit is 1 MB unless it says otherwise, and a picture over that is refused by nginx before the app sees it. In the `server` block that proxies to ELOchair:

```nginx
client_max_body_size 10m;
```

That is the app's ceiling and no more. A larger number there (a site that already says `client_max_body_size 50m`, say) lets a picture through as well and changes nothing else: the app reads an upload up to its field's own limit and no further, and still takes 64 KB at every other address, whatever nginx lets through.

**The two numbers in `deploy/.env`.** Both have defaults, and a server need set neither.

- `FILES_MAX_TOTAL_MB` (default `5120`): the most the volume of files may hold in all. At it no file is taken until files have left (a removed file leaves a day after it was removed) or the number is raised. Raise it where the conference needs more and the disk has it: allow the same again for the copies in `deploy/backups/files/`. Set it in `deploy/.env` and start the app again (`up -d app`, or `up -d app backup` where services are named).
- `FILES_MIN_FREE_MB` (default `5120`): what must stay free on the disk that holds the volume. The disk is shared with the database, the backups and whatever else the machine runs; lower it only on a disk that is the files' own.
- **When either is reached**: whoever adds a picture is told "This site cannot take pictures at the moment. Please write to …" (the conference's contact address); the app's log says why, once a minute at most (`files: no file is being taken: …`, with the number that was reached and the setting's name); and `GET /healthz` answers `"files": "store_full"`, `"disk_low"` or `"disk_unknown"` in place of `"ok"` (the app itself stays healthy: only uploads are refused).
- **Neither number is ever passed.** Before a picture is read, room is held for the most it could come to (its field's limit, and 256 KB for its small copy), counting what is held for every other upload on its way; a picture that could take the volume over `FILES_MAX_TOTAL_MB`, or the disk under `FILES_MIN_FREE_MB`, is refused unread. So the last picture before a limit may be refused although it would have fitted: with the default field limit of 10 MB, uploads to such a field stop about 10 MB short of either number.
- One person can add 250 MB a day at most, as stored, whether or not they remove it again; so no single account can fill the volume, and twenty of them need a day to reach the default ceiling. That count is kept in memory: a restart of the app forgets it, and the ceiling, which is measured from the volume, is not forgotten.

**Watch the disk.** Pictures are the one thing here that grows with use. A full disk stops the database too, so the app stops taking files while 5 GB are still free (or what `FILES_MIN_FREE_MB` says), and its log says so (`files: no file is being taken: fewer than 5120 MB are free …`). Look now and then, and before a deadline:

```bash
docker compose -f deploy/docker-compose.yml exec app df -h /data/files     # room left where the files are
docker system df -v | grep files-data                                      # what the files take
du -sh deploy/backups/files                                                # what the copy of them takes
```

A proposal can hold 50 MB at the very most, and a picture as it is stored is usually a few hundred kilobytes; its small copy adds a few tens. The backups keep one copy of each file, so allow twice what the volume holds.

**Whether the files are the ones that were stored.** When the app stores a picture it records the SHA-256 of the picture and of its small copy in the file's row, from the bytes it wrote. The backups carry it beside each list and hold their copies to it ("Each file once, and held to its SHA-256", below), and one command holds the app's own files to it:

```bash
elochair check-files        # the alias of "First-time setup"
```

It reads every stored file, names each one that is missing or is not the file that was stored, says how many are as they were stored, and fails if any is not. It changes nothing: a file it names is put back from a backup (move the damaged file out of the volume, then `restore-files`, under "Restoring"). A picture stored before the app recorded hashes gets its SHA-256 the first time the app starts under this version, from the file as it is then; the app's log says how many (`files: recorded the SHA-256 of …`), and names one where a picture a proposal holds is not on the disk. The SHA-256 is in no page and no answer of the site.

**When a file goes.** Taking a picture off a form, deleting a draft and `reset-test-data` remove the row at once. The file and its small copy leave the disk a day later, by a sweep the app runs when it starts and every hour, so that a backup of the database made just before never names a file that is no longer there to copy. Do not delete files from the volume by hand: a backup whose dump names a file that the volume lacks fails, and says which.

## Agent tokens for chairs

Chairs can run the conference through agents. Every agent request is recorded in the audit log.

```bash
elochair create-token chair@example.org elo2027 --tier M --name "Claude Code on Ana's laptop"
elochair create-token chair@example.org elo2027 --tier C --name "Local model on the ELO server"
elochair list-tokens elo2027
elochair revoke-token <token-id>
```

- **MCP (for agents such as Claude Code):** point the agent at `https://<domain>/api/mcp` (Streamable HTTP) with the header `Authorization: Bearer elo_m_…`. The tools are read-only:
  - `conference_overview`
  - `list_submissions`
  - `get_submission`
  - `presenter_cap_report`

  Each call is recorded in the audit log.
- **Tier M (metadata)** works at `https://<domain>/api/…` with `Authorization: Bearer elo_m_…`. It returns IDs, statuses, counts and dates, but never names, titles, abstracts or reviews. It is safe to give to a cloud agent.
- **Tier C (content)** works only on the internal listener. That listener is bound to the server's loopback interface and never published to the internet. Reach it over SSH:

  ```bash
  ssh -L 8081:127.0.0.1:8081 you@server
  curl -H "Authorization: Bearer elo_c_…" http://localhost:8081/api/conferences/elo2027/submissions
  ```

  **Use tier C only with models running on your own machine or on ELO's server.** The server refuses tier C tokens on the public address, and it logs the attempt.

## Backups

The `backup` service takes a backup into `deploy/backups/` every hour, and deletes old ones by a fixed rule. **A backup is a dump of the database together with the files its rows name** (the pictures people added to proposals): one without the other is not a backup. It is part of the stack, so there is nothing to schedule.

- With the whole stack, `docker compose -f deploy/docker-compose.yml up -d` starts it with everything else.
- Where another web server sits in front and the services are started by name (Caddy is left out), name it too, every time. Nothing else depends on the backup service, so it does not start on its own, and a bare `up -d` must never be run there because it would start Caddy:

  ```bash
  docker compose -f deploy/docker-compose.yml up -d --build app backup
  ```

**An installation that was running before this service existed has no backups until it is started once.** On the upgrade that brings it in, start it by name as above (or with `up -d backup` alone), and do not leave before the two checks below pass. The jtm.io installation is one of these: its procedure is in "Deploying to jtm.io" in [AGENTS.md](../AGENTS.md), and names `app backup` as here.

Check on it after every deployment, and now and then:

```bash
docker compose -f deploy/docker-compose.yml ps backup               # Up, and "healthy" once the first dump is written
docker compose -f deploy/docker-compose.yml run --rm backup healthy # the newest backup, its age and its files; fails if the last one failed
docker compose -f deploy/docker-compose.yml logs --tail 20 backup
docker compose -f deploy/docker-compose.yml run --rm backup list    # the backups, newest first, and those set aside
docker compose -f deploy/docker-compose.yml run --rm backup verify  # reads every copy of a file and holds it to its SHA-256: before a backup is trusted
```

The service reports `unhealthy`:

- **at once when the last backup failed or was cut off before it finished**, whatever the reason and however recent the one before it (`deploy/backups/last-failure` holds the word until a backup is complete, and `healthy` prints it);
- when the newest dump is more than two hours and five minutes old;
- when the newest dump is not a whole backup: it has no list of files beside it (a database-only backup), or a file its list names is missing from `deploy/backups/files/` or is not the size it was, or its list and its `.sha256` do not agree (the health check goes by names and sizes and opens no file);
- **while a copy is on record as wrong** (`deploy/backups/damaged`): a check that read the copies found one that is not the file its list names, and nothing has found it right since. `healthy` names it. See "Each file once, and held to its SHA-256" below;
- when a retention setting is not a whole number.

A backup that fails is logged (`FAILED:` and why), leaves nothing behind, deletes nothing older, and is tried again five minutes later; the service keeps running. Nothing sends an alert: someone has to look, or the server's monitoring has to watch the container's health.

**A backup that is interrupted** (the container is stopped or restarted while one is being taken, the process is killed, the machine goes down) is a failed backup too, and **nothing needs doing by hand**:

- What you see: `healthy` fails with `the last backup was interrupted`, `deploy/backups/last-failure` begins with `started` and the time, and there may be files ending in `.partial` beside the dumps and in `deploy/backups/files/`. A `.partial` is never a backup: it is not counted, not listed, never the `latest`, and `restore`, `restore-files` and `set-aside` refuse one that is named outright.
- What happens next: the service's next round (within half a minute of its start) takes a new backup without waiting for the hour, removes the half-written files first, and says in its log that the one before it did not finish. `healthy` passes again once that backup is complete. The last complete backup is not touched by any of it.
- How a run that was cut off is told from one that is at work: before any work a run writes `started` and the time into `last-failure`, and removes the file only when the dump and its files are complete and checked; and while it works it holds a lock on `deploy/backups/`, which the system releases however the process ends. `started` or a `.partial` with nobody holding the lock means the run did not finish. The same lock is why two runs never write at once, and why the clean-up never removes a file that a run is still writing. While a backup is at work, `healthy` says so and judges by the last complete one.

### What is kept

Each backup is a dump, `deploy/backups/elochair-<UTC date and time>.dump` (for example `elochair-20270214T230000Z.dump`), the list of the files it names beside it under the same name ending in `.files`, the SHA-256 of each of those files under the same name ending in `.sha256`, and those files in `deploy/backups/files/`. The dump is written under a `.partial` name and read back in full; its files are copied and checked; and only then are the list, its `.sha256` and the dump written through to the disk and given their final names. So a dump with the final name is complete, and so are its files. If any of that cannot be done (the disk is full or failing, a file cannot be read, the files' volume is not mounted), that backup has failed: nothing of it is left, and nothing older is deleted on its account. The dumps hold personal data and confidential reviews: they are readable only by the owner of `deploy/backups/`, which is whoever checked out the repository, and that user can copy them without root.

After each backup, `deploy/backup-retention.sh` decides what stays. It keeps the newest dump of each of:

- the latest 48 hours,
- the latest 14 days,
- the latest 8 weeks (Monday to Sunday), and
- the latest 12 months

that have a dump, all in UTC, and it always keeps the newest dump of all. Hours, days, weeks and months without a dump are not counted, so nothing ages out while backups are stalled.

**With each dump, exactly the files it names.** Which files a dump names is read out of the dump itself (its rows of the table of files, as `pg_restore` prints them), not out of the app's volume and not out of the live database: the list cannot disagree with the dump it stands beside. Each of those files that the backup does not have yet is copied to `deploy/backups/files/` under its own name, with its small copy, and the list (`elochair-<the same date and time>.files`: a file's name and its size on each line, as it has always been) is checked against the copies before the backup counts. Beside the list is its companion, `elochair-<the same date and time>.sha256`: the SHA-256 of each of those files, as the app recorded it when it stored the file. The app keeps a file on its disk for a day after the row that named it went, so everything a dump names is still there to be copied.

- A file is copied once, and one copy serves every dump that names it: the app never writes a file a second time.
- A file in the volume that the dump does not name is not copied. A picture someone took off a form is in no backup taken afterwards, although its bytes stay on the app's disk for a day; and it is gone from the backups when the last dump from before that moment is.
- The list and its `.sha256` go when their dump goes, and a copy goes when no list in the directory names it any more (`deploy/backup-files.sh` says which).
- **A backup that is not whole never counts as the newest good one.** The retention rule is applied to the whole backups among themselves: one goes only when a newer whole backup takes its place. A dump that is not whole (see the next point) is held to the rule among all the dumps, so it ages out as dumps always did, and never pushes a whole backup out.
- **A dump with no `.files` beside it is a database-only backup**: it was taken before files were backed up (before the upgrade that brought this in), or was copied here without its list. `backup list` shows it as `database only`, `healthy` says so when it is the newest, and `restore-files` says so and puts nothing back. The first round after the upgrade takes a whole backup without waiting for the hour.
- `backup list` shows each dump with how many files it names, and whether a SHA-256 is beside its list for each (`2 files, each with its SHA-256`) or some are known by their size only (`2 files, 3 of its 4 copies known by size only`); `healthy` says the same of the newest. A backup with a list and no `.sha256` is one whose every file is known by size only: one from before the SHA-256, or one copied here without it.
- Where a dump names a file that the volume lacks, or that is not the size its row says, or that is not the file that was stored, the backup fails and names it. That is a lost or damaged picture on the live site, and worth the alarm: put the file back from the newest backup that has it (`restore-files`), or have the picture taken off its form.

**Each file once, and held to its SHA-256.** The SHA-256 of a file is read out of the dump with the file's row: it is the app's own record of what it stored (see "Files"). It is kept beside the list, in the list's companion, one line for each file, written as every checksum tool writes and reads it:

```
<sixty-four hexadecimal digits><two spaces>files/<the file's name>
```

So a backup can be checked with a stock tool and without these scripts, from inside the directory:

```bash
cd deploy/backups && sha256sum -c elochair-20270214T230000Z.sha256      # each file: OK, or FAILED
```

The list itself is what it always was, a name and a size on each line, and every version of the backup scripts reads it: a backup this version takes is put back by the scripts from before the SHA-256 as their own.

**A copy is made only where none exists.** One copy of a file serves every dump that names it, and a copy that is there is never replaced by a backup, whatever is wrong with it (it is cut short, it is another file): the backup fails, names it, writes it down (below), and leaves it and every older backup as they are. Which of two files is the damaged one is for a person to say ("A copy that is not the file its list names").

**When a copy is read**, to be held to its SHA-256:

- **when it is made**: the new copy is hashed before it is given its name among the copies. One that is not the file that was stored is not kept, and fails the backup.
- **the first time a dump has a SHA-256 for it**, where the copy was there already and no `.sha256` in the directory holds that SHA-256 for it: the first backup after the upgrade that brought the hashes in, or a copy that was brought here by hand. Once.
- **once a day, by the backup service itself**: it reads every copy the backups name, as `verify` does. It does so in the first of its rounds (they are half a minute apart) that comes a day or more after the last such check began; after an upgrade or on a new server, in its first round. It takes as long as reading every picture takes: on the machine this was measured on, about 106 seconds for 5 GB. It holds the lock a backup holds, so a backup that falls due meanwhile is taken when the check has ended, `healthy` says meanwhile that a backup or a restore is at work, and a backup or a restore run by hand waits for it (for ten minutes at most, then says so and fails: run it again). `deploy/backups/last-verify` holds when the last one began. The service's log says `the day's check`, what it found wrong, and `verified` or `NOT VERIFIED`.
- **by `backup verify`**, which does the same when you ask: every copy the backups name, or one backup's (`backup verify elochair-<date and time>.dump`, `verify latest`). It prints a line for each backup, `whole` or `NOT WHOLE`, with how many copies it checked by SHA-256 and how many by size only; above it a line for each copy that is missing, is not the size its list says, or is not the file its list names, and for each line of a list or of a `.sha256` that it cannot read; and it fails if anything is wrong. **Run it before you trust a backup**: before an upgrade, before a restore, after `deploy/backups/` was moved or brought back. A check of every backup counts as the day's.
- **whenever it is on record as wrong** (next paragraph), by every backup whose dump names it.
- **by `restore-files`**, which reads the whole backup before it puts anything back ("Restoring").

**An hourly backup opens no copy that it does not make, and the health check, `list` and `prune` open no file at all**: they go by names and sizes, and cost the same however much the pictures hold. So a copy that goes bad where it lies is found within a day, by the service's check, and not by the next backup.

**What a check finds wrong is written down**, in `deploy/backups/damaged`: a line for each copy that is there and is not what its list or its row says of it, with the copy's name, what kind of thing is wrong and what was found, for example

```
0123456789abcdef0123456789abcdef.jpg sha256: is not the file elochair-20270214T230000Z.files names
0123456789abcdef0123456789abcdef-small.webp size: is 512 bytes, and its row says 20480
```

While a line stands there:

- `healthy` fails and names the copy (`a copy among the backups is on record as wrong: …`), so the service is `unhealthy`;
- **nothing is pruned**, by a backup or by `backup prune`: no dump, no list, no copy. A backup that holds a damaged copy is no good backup, and may not take a good one's place. Backups go on being taken, and pile up;
- a backup whose dump names that copy reads it again, and fails while it is wrong.

A line goes when the copy is read again and is the file its lists name (by `backup verify` of every backup, or by the day's check), when a backup whose dump has its SHA-256 reads it and finds it right, or when the copy itself is taken away (it is then made afresh by the next backup, and checked as it is made). A line that says `size:` also goes when such a check finds the copy the size every list says, where no SHA-256 is on record to read it for. Nothing else clears one: not time, not a backup that does not name the copy, not a check of one other backup.

What the SHA-256 protects against: a copy damaged on the backup's disk, on its way to another machine, or there; a copy that went wrong while it was made; a file put in another's place under its name, in the volume before its first backup or among the copies. What it does not: **a picture that was damaged before the app hashed it.** For a picture stored under this version that is before it was written at all. For a picture from before, whose SHA-256 the app recorded at its first start from the file as it then was, it is everything up to that start. And nothing compares the app's own files with their rows between backups: a picture that goes bad in the volume after its copy was made is found by `check-files` ("Files"), and its copy stays good.

A file whose row has no SHA-256 yet (the app records it at its next start) is on the list and not in the `.sha256`: it is known by its size, as every file was before, and `list`, `healthy` and `verify` say how many are. No backup fails for lack of a SHA-256. The scripts compute one with `sha256sum`, which the backup service's image has; on a machine that has neither it nor `shasum`, `verify` refuses in plain words (status 69) and checks nothing.

**A copy that is not the file its list names.** When a backup fails with `is not the file its row names` or `is not the file that was stored`, or with a copy that `is N bytes, and its row says M`, or `verify` or the day's check names a copy, nothing is replaced for you: one of two files is damaged, and which one is for a person to say.

1. Ask the app about its own file: `elochair check-files`.
2. **The app's file is as it was stored** (the usual case: `check-files` does not name it). Then the copy among the backups is the damaged one. Delete that one file from `deploy/backups/files/`. Its line on the record no longer stands, the backups that name it are then not whole, and the service's next round takes a new backup without waiting for the hour, with a new copy that is checked as it is made. Where the picture has since been taken off its form, no backup makes it afresh: the older backups that named it stay not whole until they age out, and a copy kept on another machine has the only other one.
3. **The app's file is the one that changed** (`check-files` names it). Then run `backup verify`: if the copy is the file its lists name, move the damaged file out of the volume and put the copy back with `restore-files` ("Restoring"). If a backup fails on such a picture before any copy of it was made, there is no copy to put back: the copy kept on another machine, or the picture's owner, has the only other one.
4. **You have the right bytes from elsewhere** (the copy kept on another machine): put them where the copy lies, and run `backup verify`. It reads the copy, finds it the file its lists name, and takes it off the record.
5. **A picture from before the hashes**, where the app took the SHA-256 from its own file at its first start: `check-files` will not name the app's file, whichever of the two is damaged. Look at both pictures before you delete either.

**The directory never holds more than 82 dumps** (48 + 14 + 8 + 12), however often dumps are taken, and usually fewer, because one dump can be the newest of its hour, its day, its week and its month at once. Only while a new dump is being written is there one more.

The numbers are settings in `deploy/.env`: `BACKUP_KEEP_HOURLY`, `BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY`, `BACKUP_KEEP_MONTHLY`, and `BACKUP_INTERVAL_MINUTES` for how often a dump is taken. The limit is always the sum of the four, and 0 turns a tier off.

Two things follow from "one dump for each hour":

- A second dump in the same clock hour replaces the first. Two manual backups ten minutes apart leave only the later one, and with `BACKUP_INTERVAL_MINUTES` under 60 only the latest dump of each hour stays.
- To keep one backup for good, set it aside under a name of your own, with one command that copies the dump **with its list and its `.sha256`**:

  ```bash
  docker compose -f deploy/docker-compose.yml run --rm backup set-aside before-the-deadline             # the latest backup
  docker compose -f deploy/docker-compose.yml run --rm backup set-aside before-the-deadline elochair-20270214T230000Z.dump
  ```

  This writes `before-the-deadline.dump`, `before-the-deadline.files` and `before-the-deadline.sha256`. Files with such a name are never deleted by the service, `restore` and `restore-files` accept them, and **every list in the directory keeps the files it names, whatever it is called**: the pictures of that backup stay in `deploy/backups/files/` for as long as `before-the-deadline.files` is there. When the backup is no longer wanted, delete the three files together; its pictures go at the next round.

  Do not copy the dump alone (`cp … before-the-deadline.dump`): without its list it is a database-only backup, which keeps no picture, and with its list and without its `.sha256` it is one that is checked by size only. `healthy` and `backup list` say so of any dump that stands without a list.

A file named like a dump whose date or time cannot exist (`elochair-20270231T120000Z.dump`, for 31 February) is not taken for one: it is never counted, listed or deleted, here or in the bucket.

### A backup now

```bash
docker compose -f deploy/docker-compose.yml run --rm backup now
```

### Off the server

**A backup on the same disk is not a backup.** `deploy/backups/` covers a bad upgrade or a mistaken deletion, not the loss of the server. Until the dumps are also copied somewhere else, losing the server loses them with the database, and the backup service will not say so: it is healthy either way.

There are two ways to copy them, and either one is enough:

- **To a bucket, automatically.** [backup-offsite.md](backup-offsite.md) sets up a second service on the server that uploads every finished dump to S3-compatible object storage, and a pruner on another machine that keeps the bucket to the same rolling set. The uploader reports `unhealthy` when the newest dump is not in the bucket.
- **To another machine, which pulls them.** No bucket and no extra service: the other machine fetches the dumps over SSH, so that the server holds no key to the place its backups go, and checks what arrived against the SHA-256 in each backup's list. Nothing reports when this stops.

**The bucket takes the database dumps only.** The uploader of [backup-offsite.md](backup-offsite.md) does not copy the files people added to proposals, or the lists of them. Where a conference's form asks for files, copy them off the server the second way, which takes both.

For the second way, on the other machine, make a private directory and put a copy of `deploy/backup-retention.sh` and of `deploy/backup-files.sh` in it:

```bash
mkdir -p ~/elochair-backups && chmod 700 ~/elochair-backups
cp deploy/backup-retention.sh deploy/backup-files.sh ~/elochair-backups/      # from a checkout of this repository
```

Then run these every hour, from cron or a scheduled task. `<user>` is whoever owns `deploy/backups/` on the server: the dumps are readable by nobody else.

```bash
cd ~/elochair-backups
rsync -a --include='*.dump' --include='*.files' --include='*.sha256' --include='files/' --include='files/*.jpg' --include='files/*.png' --include='files/*.webp' --exclude='*' <user>@<server>:/srv/elochair/deploy/backups/ .
sh ./backup-files.sh verify . || echo "ELOchair: a backup in $PWD is not what its list says" >&2
sh ./backup-files.sh prune . | while IFS= read -r name; do rm -f -- "$name" "${name%.dump}.files" "${name%.dump}.sha256"; done
sh ./backup-files.sh unused . | while IFS= read -r name; do rm -f -- "files/$name"; done
```

- The `rsync` line copies every finished dump the copy does not have yet, with the list of the files it names, the list's `.sha256` and the files themselves, and never a `.partial`. It deletes nothing, in the copy or on the server. A backup is whole in the copy once the line has ended without an error: dumps and lists come over before the files do.
- The second line reads every file the copy's lists name and holds it to its size and its SHA-256, as `backup verify` does on the server: it is how you know that what arrived is what the app stored. It prints a line for each backup (`whole` or `NOT WHOLE`, how many copies it checked by SHA-256 and how many by size only) and a line for each copy that is wrong, and what follows `||` runs when anything is: put there whatever tells you (the line as written says so on standard error, which cron mails). **What it finds wrong it writes down, in `damaged` beside the dumps, and while that stands the next line deletes nothing**: it comes before the pruning for that reason. A copy it names is put right by deleting that file from `files/` here: the next run pulls it again, reads it, and clears the record. If the server's own `backup verify` names it too, see "A copy that is not the file its list names" above. It reads every file each time: where the pictures come to gigabytes, run that line once a day instead of every hour, as the server does. It needs `sha256sum` or `shasum` on that machine, and refuses in plain words without one. Right after a pull that was cut short it says `NOT WHOLE` of the backup whose files have not all arrived, until the next pull brings them; a file that has not arrived is not on record, and holds up nothing. Any one backup can also be checked with a stock tool: `sha256sum -c elochair-<date and time>.sha256`.
- The third line keeps the copy to the same rolling set as the server, by the same rule (`backup-files.sh prune` applies `backup-retention.sh`, which has to be beside it): a whole backup goes only when a newer whole one has arrived, so a pull that was cut short before the files came over never costs the copy its last whole backup. It removes the list and the `.sha256` of a dump with the dump. While a copy is on record as wrong it prints nothing (and says why on standard error), so nothing is deleted. Set the same four `BACKUP_KEEP_*` values for it if you changed them on the server.
- The fourth line removes the copies of files that no list in the copy names any more, as the server does. With no list at all in the copy it removes nothing.
- **Copy both scripts over again after an upgrade of the server.** A `backup-files.sh` from before the SHA-256 goes on working on what this version writes, because the list is unchanged: it keeps and prunes as it did, by size. It knows nothing of the `.sha256`: it cannot check one, and when it prunes a dump it leaves that dump's `.sha256` behind.
- A backup you set aside under a name of your own on the server is copied too, dump, list and `.sha256`, and is never deleted; its list keeps its files in the copy as it does on the server.
- If a setting is not a whole number the policy prints nothing, so nothing is deleted.
- While the server cannot be reached the copy stays as it is. Nothing ages out of it, because the policy counts dumps, not days.
- Nothing reports that the copying has stopped. Look at the newest file there now and then, or have the other machine's own monitoring do it.

The key that machine uses can read every dump, so let it do nothing else. Where `rrsync` is installed on the server (it comes with the rsync package on Ubuntu 24.04), a line like this in `<user>`'s `~/.ssh/authorized_keys` confines the key to reading that one directory:

```
command="rrsync -ro /srv/elochair/deploy/backups",restrict ssh-ed25519 AAAA... elochair-backup-pull
```

The key then sees that directory as `/`, so the source in the `rsync` line becomes `<user>@<server>:/`.

The dumps hold the database, and `deploy/backups/files/` the files people added to proposals; nothing else is in either. `deploy/.env` is not in them; keep a copy of it somewhere safe and separate.

### Restoring

```bash
docker compose -f deploy/docker-compose.yml stop app
docker compose -f deploy/docker-compose.yml run --rm backup list
docker compose -f deploy/docker-compose.yml run --rm backup verify elochair-YYYYMMDDTHHMMSSZ.dump    # its files are there, and are the ones that were stored
docker compose -f deploy/docker-compose.yml run --rm backup restore elochair-YYYYMMDDTHHMMSSZ.dump   # or: restore latest
docker compose -f deploy/docker-compose.yml run --rm restore-files elochair-YYYYMMDDTHHMMSSZ.dump    # the same dump: its files
docker compose -f deploy/docker-compose.yml start app
```

The database and the files are restored together, by the `restore` and the `restore-files` line, from the same dump. The `verify` line before them reads that backup's files and says whether each is there and is the file that was stored, so that a damaged copy is known before the live database is replaced.

`restore-files` puts back every file that dump names and the volume lacks (pictures and their small copies), from `deploy/backups/files/`. It replaces and removes nothing: a file added after the dump has no row once the database is restored, and the app clears it away by itself a day later. **It puts back a backup that is right from end to end, and nothing of any other.** Before it puts anything back it reads the whole backup: every line of its list and of the list's `.sha256`, and every copy they name, held to its size and its SHA-256 (as `verify` of that backup does). A line it cannot read, a name that is not the app's, a copy that is missing, of another size or not the file the backup names: each is said, and the command stops there with an error, **having put back nothing**. Put the backup right ("A copy that is not the file its list names"), or restore from another. Then each file is put back, and read once more where it lies in the volume before it is given its name. It says how many files it put back (and how many of those it held to their SHA-256), and how many were there already. A file that was there already is left as it is and is not read: `check-files` ("Files") holds those to their rows once the app runs. The service has the backups read-only, so what its check finds wrong is said and not written down: `backup verify` writes it down. It is a service of its own because it is the one thing beside the app that writes to the files: the backup service cannot. A dump with no list beside it is a database-only backup: `restore` says so when it has restored one, and `restore-files` says so and does nothing. On a new server, bring `deploy/backups/` over whole (the dumps, the `.files` lists and `files/`) before these lines.

`restore` loads the dump into a new database and, only if all of it loads, gives that database the name `elochair`. A dump that does not load leaves the live database as it was. The result holds exactly what the dump holds: a table added by a later migration is gone as well, so the version of the app that wrote the dump starts on it cleanly.

The database as it was before the restore is kept, and `restore` prints its name, `elochair_before_restore_<time>`. Once you are sure of the restore, remove it:

```bash
docker compose -f deploy/docker-compose.yml exec db dropdb -U elochair elochair_before_restore_<time>
```

To check that a dump restores, without touching the live database:

```bash
docker compose -f deploy/docker-compose.yml run --rm backup restore --into elochair_check latest
docker compose -f deploy/docker-compose.yml exec db psql -U elochair -d elochair_check -c "SELECT count(*) FROM submissions"
docker compose -f deploy/docker-compose.yml exec db dropdb -U elochair elochair_check
```

## Upgrades

```bash
cd /srv/elochair
docker compose -f deploy/docker-compose.yml run --rm backup now   # a backup first
git pull
docker compose -f deploy/docker-compose.yml up -d --build         # migrations run on start
docker compose -f deploy/docker-compose.yml restart backup        # so that it runs the scripts just pulled
docker compose -f deploy/docker-compose.yml ps backup             # Up, and healthy
docker compose -f deploy/docker-compose.yml run --rm backup healthy
```

Where the services are started by name, the third command is `up -d --build app backup` instead, never a bare `up -d`.

On the upgrade that first brings in the backup service there is nothing to run the first line with: pull first, then take the backup, then carry on. That upgrade is also the one that has to start the service; the last two commands show that it did.

If an upgrade goes wrong, check out the version that was running before, restore the dump taken in the first line (see "Restoring"), and start that version. Do not take another backup before you restore: a second dump in the same hour would replace the good one.

### The upgrade that brings in files

One upgrade adds the volume for the files people add to proposals (spec 05, §1.5), a table for them (migration `0016_submission_files`), and their backup. Nothing changes for anyone until a conference's configuration asks for files. **What the operator must do**, on a server where services are started by name, in this order:

1. **A backup first**, with the scripts that are running: `run --rm backup now`.
2. **Read the server's own Compose files before starting anything.** A server may start its services with Compose files of its own beside the repository's ("Deploying to jtm.io" in [AGENTS.md](../AGENTS.md) names one): whatever starts the `app` and `backup` services there has to give them what `deploy/docker-compose.yml` now gives them, which is the volume `files-data` (at `/data/files` for the app, read-only at `/files` for the backup service), `FILES_DIR` for both, and `backup-files.sh` mounted beside `backup.sh` and `backup-retention.sh`.
3. **Pull**, then start the two services by name: `up -d --build app backup`. This makes the volume `elochair_files-data`, gives it to the two services, and runs the migration. Both containers are made again, so no `restart backup` is needed this once.
4. **Check the app**: `logs --tail 30 app` must not say `FILES_DIR is not set`, and `exec app sh -c 'ls -ld /data/files'` shows a directory that belongs to `node`.
5. **Check the backups**: the dumps from before the upgrade are database-only backups (they have no list), so the first round takes a whole backup at once, without waiting for the hour. Within a minute `run --rm backup healthy` ends with `with the 0 files it names`, `ls deploy/backups/` shows a `.files` beside the newest dump, and `run --rm backup list` shows the older ones as `database only`. They age out by the usual rule.
6. **Backups that were set aside before** (a dump copied to a name of your own) are database-only too, which is all they can be: there were no files then. From now on set a backup aside with `backup set-aside`, never with `cp` of the dump alone.
7. **The proxy**: where nginx is in front, the `server` block that proxies to ELOchair has to allow a body of 10 MB (`client_max_body_size 10m;` or more). A site that already allows more needs no change. Where it has to be added, test the configuration (`nginx -t`) and reload; this needs an account that may edit nginx, which the one that deploys the app may not be. Until then a picture over 1 MB is refused by nginx, and the page says that the file is too large.
8. **Off the server**: where another machine pulls the dumps, give it the new `backup-files.sh` beside `backup-retention.sh`, and the lines of "Off the server" in place of its own. Its first run brings the lists and the files over.
9. **Room, and the two numbers**: pictures take disk in the volume and once more in `deploy/backups/files/`; decoding one takes memory for a moment (two at once at most, a few hundred megabytes each in the worst case). The app keeps the volume to `FILES_MAX_TOTAL_MB` (5 GB by default) and takes no file while fewer than `FILES_MIN_FREE_MB` are free on its disk (5 GB by default): decide before the first conference asks for files whether those defaults suit the server, and set them in `deploy/.env` if not ("The two numbers in `deploy/.env`"). After the app has started, `curl -s localhost:8080/healthz` (or the address the app listens on) shows `"files": "ok"`.

Only then is a conference given a form that asks for files (`import-config`), and from then on there is no way back past this version for that server: see the next section.

### Going back to a version from before files

A version from before this one knows nothing of the files, and what it does depends on one thing: **whether any conference's stored configuration has a field of kind `files`.**

- **While none has**, an older version runs as it always did. It reads and writes nothing of the table `submission_files`; a draft it deletes takes its rows with it; the volume stays where it is, unmounted and untouched (the older `docker-compose.yml` does not name it), and this version finds it again. The older backup script copies no files and leaves the lists and the copies alone.
- **Once one has, an older version cannot read that configuration at all** (a field's kind is one of a fixed list), and not only that conference is lost to it. It starts, and its health check passes; but whatever reads every conference's configuration fails for everyone. Tried on 2026-12-03 with the version before this one: the list of conferences (`GET /api/conferences`, which the front page shows) and that conference's own page answer `400 invalid`. Read in its code, and not tried: what the app says about whoever is signed in (`/api/me`, which every signed-in page asks), "My reviews", the list of the conferences a person manages and the job that makes the emails of the review phase list every conference in the same way. In effect the site is down for everyone who signs in, at every conference.

So: **give a conference its first files field only when nobody means to roll back past this version.** If it has to be done all the same, there are two ways, and both lose the pictures from the site:

- restore the dump taken before the configuration with the files field was imported, and start the older version on it (everything since that dump is lost with it); or
- with this version still running, import the conference's configuration again without its files fields, and only then start the older version. The import is refused while a submitted proposal holds a picture under such a field: those proposals' owners remove them first, or the proposals are withdrawn.

`reset-test-data` before a roll-back past spec 04 is as it was; it takes the test proposals' pictures with them.

### The upgrade that brings in the SHA-256

One upgrade adds two columns to the table of files (migration `0017_submission_file_hashes`, which only adds) and the SHA-256 to the backups. It is an ordinary upgrade, by the lines at the top of "Upgrades"; nothing has to be done by hand on the server, and this is what to expect:

1. **The app, at its first start**, records the SHA-256 of every picture stored before, from the file in the volume, and says so in its log (`files: recorded the SHA-256 of …`). Where a picture a proposal holds is not in the volume it says that instead, and names one: that picture was already failing every backup.
2. **The backup service has to be restarted** to run the new scripts (the `restart backup` line of "Upgrades"). Its next backup writes a `.sha256` beside its list, and reads each copy it already has, once, to hold it to that. In its first round it also makes the day's check of every copy, and then one each day.
3. **Check**: `run --rm backup healthy` ends with `each with its SHA-256` once a backup was taken after the app's start (with `0 files it names` it says nothing of hashes: there is nothing to hash), and the last line of `run --rm backup verify` says `verified: every copy named above is there`. Backups from before the upgrade stay whole, have no `.sha256`, and are listed with their copies `known by size only` until they age out.
4. **Off the server**: give the other machine the new `backup-files.sh` and `backup-retention.sh`, and the four lines of "Off the server" in place of its own: the pull takes the `.sha256` files too, the pruning removes them with their dumps, and the check comes before the pruning. A pull script from before goes on working as it did, without the SHA-256.

### Going back to a version from before the SHA-256

- **The app** from before this version runs on the database as it is: it reads and writes none of the two columns, and a picture it stores has no SHA-256 until this version starts again and records it. Nothing has to be undone in the database.
- **The backup scripts** from before read a dump of this version as they read their own (they look for the columns they know by name), and they read a backup of this version as their own too: its list is the list they write. They call it whole, and their `restore-files` puts every file of it back (tried with the scripts of the version before this one). They know nothing of the `.sha256` beside it: they check nothing by it, their backups write none (so those are checked by size only), and when they prune a dump of this version they leave its `.sha256` behind, which this version clears away when it runs again. They also know nothing of `deploy/backups/damaged`: a copy on record as wrong holds up nothing while they run.

### The upgrade that brings in the conference's own page

One upgrade adds two tables (migration `0019_conference_pages`, which only adds), the pictures of a conference's page to the backups, and the page itself (spec 06). It is an ordinary upgrade, by the lines at the top of "Upgrades". Nothing changes for anyone until a conference has a published page. What to expect, and what to do:

1. **The backup service has to be restarted** to run the new scripts (the `restart backup` line of "Upgrades"): the list of a dump's files is then read from both tables that name files. A dump from before has no page pictures to name.
2. **To give ELO 2027 its page** (the call, as the repository holds it: `packages/schema/src/pages/elo2027.ts`), with the alias of "First-time setup":

   ```bash
   elochair load-page elo2027              # the draft only: a chair looks at it and publishes it
   elochair load-page elo2027 --publish    # or: the draft and the public page at once
   ```

   It touches nothing else of the conference. Run twice it changes nothing. If the chairs have changed the page since the last load it stops and says so; `--overwrite` replaces it, and what was public is kept as the page before, which "Bring back the previous page" restores. It needs `FILES_DIR` (the page has four pictures).
3. **Check**: the conference's page shows the call; `elochair check-files` counts four more files; the next backup's list names eight more (each picture and its small copy), and `run --rm backup healthy` passes.
4. **One conference**: where exactly one conference is public and not archived, the front address shows that conference's page (spec 06, §1.7). A second public conference turns the front address back into the list.

**The look** (spec 06, §8) comes with one more table that only adds (migration `0020_conference_looks`). It needs nothing done on the server: a conference that chooses nothing looks as it did, and a version from before reads and writes none of it.

### Going back to a version from before the conference's page

A version from before runs on the database as it is: it reads and writes neither table, shows every conference as it was shown before pages, and the front address is the list again. Going forward again shows the published page as it was left. **What going back loses is the pictures' files**: the older version's sweep takes them for files that no row names, and removes each from the volume once it is a day old. So before going back, set a backup aside (`backup set-aside before-going-back`); after going forward again, put the files back from it (`restore-files`), or load ELO 2027's page again (`load-page`, which stores its pictures anew). `check-files` names every picture that is missing. Spec 06, §3 has the rest.

### The upgrade that brings in a practice conference

One column is added to `conferences` (migration `0021_practice_conferences`, which only adds): every conference that exists stays a real one, and nothing changes for anyone until a practice conference is made (spec 07). An ordinary upgrade.

**To make one**, a hidden copy of a conference in which its chairs and committee try the whole thing with their own accounts (with the alias of "First-time setup"):

```bash
elochair copy-conference elo2027 elo2027-practice --alias practice
```

- It copies `elo2027`'s configuration, phase, page (with its pictures, as files of the new conference) and look, and gives its chairs and admins the same role in the copy. No proposal, person, invitation, reviewer or review is copied. It needs `FILES_DIR` where the page or the look has pictures.
- The copy is at `/c/elo2027-practice`, and at `/practice` with `--alias practice`. It is in no list for anyone who holds no role in it; its chairs find it under "Manage conference", marked "Practice". Every screen of it and every email about it says that it is not the real one.
- Named `<source>-practice`, it wears what the source wears. Its title is the source's with " (practice)"; `--title "…"` gives it another.
- **Run it again** to bring the copy's configuration, page and look up to date with the source. Nothing else of the copy is touched (its phase, its people, what was sent there). Where something sent there would no longer be valid under the source's configuration, it says what and changes nothing. With nothing new it says that nothing was changed.
- It refuses a target that is a real conference, and a source that is a practice conference. It never deletes a proposal, a person or a conference.
- Its chairs move its phase themselves as they practise (`set-phase`, or "Manage conference"). Reviewers and track chairs are not copied: invite them on its People page, or `elochair grant`.

### Going back to a version from before practice conferences

A version from before runs on the database as it is, and does not see the column: **it shows a practice conference as an ordinary conference**. It is listed for everyone; with one real conference and its practice copy the front address is a list of the two, not the real conference's page; it has no banner, its emails have no mark, and its pages are not `noindex`. Its title, which ends in " (practice)" unless it was given another, is then all that tells it apart.

So **before going back, hide it**: `elochair set-phase elo2027-practice draft` (from `cfp_open` an ordinary move; from a later phase it needs `--force --reason "…"`). A draft conference does not exist for anyone but its chairs, under every version. After going forward again, move it back. Nothing is lost either way: the column stays, and the newer version finds the practice conference as it left it.

### The upgrade that brings in the questions about a work

Five columns are added to `contribution_entries` (migration `0022_entry_entities`, which only adds): what ELMS, the schema of ELO's archive The NEXT, records of whoever made a work (spec 08). Nothing changes for anyone until a conference's formats ask. An ordinary upgrade.

**To give a conference that is stored the questions** ("About the work", and for each person what they did), on its works for the exhibition and its performances:

```bash
elochair add-work-metadata elo2027-practice
elochair add-work-metadata elo2027
```

- It adds to the formats `exhibition` and `performance` (others with `--formats a,b`) the 23 questions of the block that the format does not have yet, after the format's own, and the list of roles where the format has none. **Nothing else of the conference is touched**: not its other settings, not a question that is there, not a proposal. Every question added is optional, so no proposal that was sent gets a problem.
- It is held to every check a settings save is held to, and says what it added for each format. Run again, it says that nothing was changed. A format the conference does not have is said, with the formats it has, and nothing is changed.
- The practice conference first, to try them there; then the real one. (Or the real one alone, and `copy-conference elo2027 elo2027-practice` again: the copy then has them as the real one does.)
- Chairs then find "Works for The NEXT" in the conference's management menu: the works to download under ELMS's field names (CSV and JSON), and the terms people typed that are in no list.

### Going back to a version from before the questions about a work

A version from before runs on the database as it is. It reads the configuration (every question in the block is a kind of question it knows): it shows the block's questions among the format's own, a list of terms as checkboxes without definitions, a question of typed terms as a line of text with "; " between the terms. An answer given under the newer version is valid under the older one; a line typed under the older one is read by the newer one as terms, and where someone wrote more than 120 characters without a ";" it says at the question that a term is too long. It does not show or ask what each person did, and has no export; what was said stays in the database, unseen.

**A settings save under that version drops what it does not know of the questions** (which ELMS field each answers, the archive's terms and definitions, the suggestions, the formats' roles), as every save rewrites the configuration whole. The questions, their options and every answer stay. So **after going forward again, run `add-work-metadata` again** for each conference that had them: it puts all of that back on the questions that are there, and says so. Only changes the chairs had made to the suggestions of a question of typed terms are not brought back: those are the repository's again.

### Moving the site to another address or another server

Spec 06, §4. In short: one installation answers at one address, set by `APP_ORIGIN` (and `ELOCHAIR_DOMAIN` for the certificate, and `MAIL_FROM` if the sender should follow); every other name redirects to it at the web server in front. A conference's page and its pictures travel in a backup and its restore (`restore`, then `restore-files`), like everything else.

## What has been verified

These were checked on 2026-11-08 in a development sandbox, not yet on ELO's server:
- The image builds.
- `docker compose up` brings up all three services healthy, and the app is served through Caddy.
- The internal listener answers only on `127.0.0.1:8081`.
- Security headers are present.
- `seed` works inside the container.
- After the review fixes, the checks were repeated:
  - the app shell is served `no-cache` and hashed assets `immutable`, with a 404 for missing assets
  - a `openssl rand -hex 32` password works in the database URL
  - a second `seed` leaves existing conferences unchanged
  - the app refuses to start without `SECRET_KEY`, and with it is healthy and sends sign-in mail

Real TLS certificates and SMTP delivery have not been tested, because they need the real domain and mail account.

The backup service was checked on 2026-11-17, in a development sandbox and in CI, by `deploy/test/backup-e2e.sh` against Postgres 16 with the real schema. CI runs it again whenever the backup scripts, the Compose file or the migrations change.
- Starting `db` and `backup` writes a first dump unasked. It is mode 600 and belongs to the owner of the backup directory.
- A manual dump restores over later changes: the rows come back, a table created after the dump is gone, the audit log is append-only again, a client that was still connected is disconnected, and the previous database is kept.
- Restoring into a spare database leaves the live one untouched, and works from a dump copied to a name of its own.
- The retention policy gives the same answer in the `postgres:16` image (dash and mawk), in the `rclone/rclone` image (busybox) and on the machine that runs the test.
- With the backup directory read-only, the service turns `unhealthy` once the newest dump is too old, keeps running, logs the failure, and takes a dump by itself when the directory is writable again.

The backup of the files was checked on 2026-12-03, in a development sandbox and in CI, by the same `deploy/test/backup-e2e.sh`, with the real table of files and a volume standing in for the app's:
- A dump of a database from before files gets an empty list and is a whole backup.
- A dump is followed by a copy of exactly the files its rows name, each with its small copy, and a list of their names and sizes; a file in the volume that no row names, a link and a file still being written are not copied, and neither is a name that only a description mentions.
- A picture whose row was deleted (the bytes still in the volume) is in no later backup; its copy goes when the last dump that names it does.
- A picture the backup cannot read, and one missing from the volume, each fail the backup: the set of dumps is unchanged, nothing half-written is left, and `healthy` fails at once.
- A backup whose container is killed while its dump waits on a held table: `healthy` fails at once and says it was interrupted, the set of dumps is unchanged, and the service's own next round takes a new backup and leaves nothing half-written.
- `restore-files` puts back what the volume lacks, as the user the volume belongs to, and leaves what is there; after a restore of the database from the same dump, its picture is put back too.
- A backup set aside with `set-aside` keeps its picture through later backups and puts it back; a dump copied without its list is said to be a database-only backup.
- `backup-files.sh` gives the same answers in the `postgres:16` image, in the `rclone/rclone` image and on the machine that runs the test.
- The backup service cannot write to the volume: it is mounted read-only there.
- `deploy/Caddyfile`, in front of a stand-in for the app, lets a body of exactly 10 MB through to the address that takes a file and refuses one byte more, with a stated length and without; it refuses over 1 MB at every other address and for every other method. This was tried by hand, not in CI.

Not checked for files: the nginx setting on a real server, a volume of real size (how long the first copy takes is unknown), a backup disk that is really full (the tests stand in for it with a `cp` that fails), and the pull over SSH with the three lines.

The SHA-256 of the files was checked on 2026-12-04, in a development sandbox and in CI, by the same `deploy/test/backup-e2e.sh`, with the real table and its two columns:
- A backup's list is a name and a size on each line, and its `.sha256` has, for each picture and each small copy, the SHA-256 that its row holds, read out of the dump; a row with none gives a line of the list and none of the `.sha256`. `sha256sum -c` passes on it from inside the directory, with coreutils in the `postgres:16` image and with busybox in the `rclone/rclone` image.
- A picture whose bytes in the volume are not the ones its row's SHA-256 names, at the same size, fails the backup: the set of dumps is unchanged, no copy of it is kept, nothing half-written is left, and `healthy` fails at once and names it.
- A copy that is there is never replaced: one made before the hashes that has gone bad at its size, and one that is cut short, each fail the backup that meets them, are left as they are and are on record; with the copy taken away, the next backup makes a new one and the record is clear.
- A copy changed where it lies after it was checked: the hourly backup and the health check do not see it; the service's round whose day's check is due reads every copy, names it and writes it down; from then on `healthy` fails and names it and a backup prunes nothing; with the right bytes back, `backup verify` clears the record and `healthy` passes.
- `restore-files` reads the whole backup first: with one copy that is not the file the backup names, or a list with a line it cannot read, it puts back nothing and fails; the volume is as it was.
- `backup-files.sh verify`, `complete`, `damaged`, `prune` and `sha256` give the same answers, line for line, in the `postgres:16` image (dash, mawk, coreutils), in the `rclone/rclone` image (busybox) and on the machine that runs the test, for a list whose copies are all the files it names, one without a `.sha256` whose copy is cut short, and one whose copy is the right size and is not the file it names; and with a copy on record as wrong, where `prune` prints nothing and fails in all three.
- A version of the app from before the two columns runs on a database that has them: its own tests of files pass against a Postgres that this version migrated (run by hand, not in CI).
- The backup scripts of the version before the SHA-256 put back every file of a backup this version took (in `npm run check` wherever the repository's history is at hand; CI's checkout has none, so it runs on a developer's machine).

Not checked for the SHA-256: how long `verify`, the day's check and the first backup after the upgrade take on a volume of real size (the 106 seconds for 5 GB are one measurement, on one machine); `shasum` in place of `sha256sum` (no machine without `sha256sum` was at hand: the tests cover the case where neither is installed); the four lines of "Off the server" over a real SSH connection.


`npm run check` covers the retention policy and the failure paths of `backup.sh` (`apps/server/src/backup-scripts.test.ts`), among them a dump or a name the disk does not take, with a stand-in for `sync` that fails: nothing older is deleted then. It also checks that a prune run by hand waits for a dump or a restore in progress, and it runs the four commands under "Off the server" as they are written there, between two directories, with files and their lists among the dumps, a backup set aside, a pull cut short, and a file that arrived damaged (which holds up the pruning until it is put right). Which files a dump names, each way a copy can fail (a file that cannot be read, a full disk, a volume that is not mounted or is the wrong one, a file that is not the one that was stored), which backups are whole, setting one aside, the health check and `restore-files` are covered there too, with stand-ins for the Postgres tools; that an hourly backup opens no copy it does not make and that the service reads every copy once a day (a stand-in for `sha256sum` counts each file it reads), that a copy that is there is never replaced, what is on record after a check and what clears it, that `restore-files` puts back nothing of a backup that is not right from end to end, and what happens where no tool computes a SHA-256.

The commands under "Off the server" were run by hand on 2026-11-18 between two directories on one machine: the copy took 60 dumps and one under a name of its own, left the `.partial` behind, and was cut to the 49 the policy keeps of them. With `rrsync -ro` standing where SSH would run it, the copy still worked and a write to the server's directory was refused.

Not checked: a database of real size (the test database is almost empty, so how long a dump or a restore takes is unknown), a full disk, an upgrade on a server that was running without the backup service, and the copy off the server over a real SSH connection between two machines, including the `authorized_keys` line.

## Needed from ELO's server administrator

- [ ] Shell access (with Docker) for whoever deploys, and the server's OS, CPU and RAM.
- [ ] A subdomain (for example `chair.eliterature.org`) pointed at the server.
- [ ] SMTP credentials for a `no-reply@eliterature.org` sender, with SPF and DKIM set up for it.
- [ ] Somewhere off the server to keep backups.
- [ ] A named contact for outages during the CFP and review periods.
