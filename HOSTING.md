# Putting Velo online for free (Render + TiDB Cloud)

The app is a Node server plus a MySQL database. On the free plan the server runs
on **Render** and the database runs on **TiDB Cloud Starter**, which speaks the
MySQL protocol. Nothing here needs a credit card, and nothing needs installing
on your PC except Git for the first push.

You need three free accounts: **GitHub**, **Render**, **TiDB Cloud**.

---

## What runs where

| Part | Where | Free limits |
| --- | --- | --- |
| App (Node 22) | Render, one Free web service | 512 MB RAM, 0.1 CPU, sleeps after 15 min idle, ~1 min to wake, 750 hours/month |
| Database (MySQL-compatible) | TiDB Cloud Starter | 5 GiB storage, 50M request units/month |

Render gives the app a temporary filesystem: files written by the app (uploaded
photos, `demo-login.txt`) are lost on every restart or wake-up. The database is
the only thing that keeps data.

---

## 1. Database: TiDB Cloud

1. Sign up at https://tidbcloud.com (GitHub or Google login is fastest). No card.
2. **Create Cluster** -> choose **Starter**, MySQL-compatible, region
   **AWS / eu-central-1 (Frankfurt)** (closest to Cairo).
3. Wait about a minute for it to be created, then press **Connect** in the top
   right. Choose **General** and copy:
   - `HOST` (looks like `gateway01.eu-central-1.prod.aws.tidbcloud.com`)
   - `PORT` (4000)
   - `USER` (looks like `3Kx9aBcDeF.root`)
   - `PASSWORD` (press **Generate Password** if it is hidden; copy it now)
4. Still in the console, open the **SQL Editor** (left menu) and run:

   ```sql
   CREATE DATABASE velo;
   ```

5. Build the connection string. Replace the four values, and keep the `?ssl=`
   part exactly as written, because TiDB refuses unencrypted connections:

   ```
   mysql://USER:PASSWORD@HOST:4000/velo?ssl={"rejectUnauthorized":true}
   ```

   If the password contains `@`, `:`, `/` or `?`, replace each one with its
   percent code (`@` -> `%40`, `:` -> `%3A`, `/` -> `%2F`, `?` -> `%3F`).

---

## 2. Code: GitHub

From the project folder on your PC:

```
git remote add origin https://github.com/YOUR-NAME/velo.git
git push -u origin main
```

(Create the empty repository on github.com first, **without** a README.)

---

## 3. App: Render

1. Sign up at https://render.com with the GitHub account. No card.
2. **New** -> **Blueprint**, pick the `velo` repository. Render reads
   `render.yaml` and shows one service called `velo`.
3. It asks for the two secret values:
   - `DATABASE_URL`: the string from step 1.5.
   - `DEMO_LEADER_PASSWORD`: the password you want for the first login.
     Use something long, at least 12 characters.
4. **Apply**. The first build takes 3-5 minutes.

Or, without the blueprint: **New** -> **Web Service**, pick the repo, then set
build command `pnpm install --frozen-lockfile --prod=false && pnpm build`, start
command `pnpm db:migrate && pnpm seed && node dist/index.js`, plan **Free**, and
add the same environment variables plus `APP_SECRET` (any long random string)
and `NODE_VERSION` = `22`.

---

## 4. First run

The start command creates the tables (`pnpm db:migrate`), adds the demo data and
the first login (`pnpm seed`), then starts the server. It is safe on every
restart: migrations are tracked, and the seed only fills an empty database.

Open the `onrender.com` URL, log in with:

- username: `leader`
- password: whatever you put in `DEMO_LEADER_PASSWORD`

The first page load after a sleep shows a Render loading screen for about a
minute. That is the free plan waking up, not a crash.

---

## What does not work on the free plan

- **Sleeping.** After 15 minutes without visitors the service stops. The next
  visitor waits about a minute. Data is safe; uploaded photos are not.
- **Uploaded photos.** Profile photos are written to the local disk and are lost
  on every restart. The database keeps everything else.
- **No shell, no one-off commands.** You cannot open a terminal on a Free
  instance, which is why migrations and seeding run inside the start command.
- **No persistent disk, no scaling.** One instance, 0.1 CPU. Fine for a demo,
  slow for real traffic.
- **TiDB does not enforce foreign keys.** It accepts the definitions and ignores
  them, so deleting a parent row will not cascade. The app never relies on that
  for correctness.
- **TiDB has no stored procedures or triggers.** The app uses neither.
- **Quota.** Past 5 GiB or 50M request units in a month, TiDB refuses new
  connections until the next month. A demo will not come close.

---

## What was verified, and how

- The full migration set and `pnpm seed` were run against a real **TiDB v8.5.1**
  server (single-node, `unistore`): 27 tables, 6 demo products, the test order,
  the leader login.
- The app was started against that TiDB server and the whole warehouse flow was
  driven through the UI: login, create order, create GL, two picking scans, two
  sorting scans, close order. The order counter, the transaction, the stock
  movement and the missing-item handling all behaved the same as on MySQL 8.4.
- Not verified: TiDB Cloud's own TLS gateway and console steps, because that
  needs an account. The connection string format above is the one TiDB Cloud
  prints; the `?ssl={"rejectUnauthorized":true}` part is required by it.
