# Running Velo on your own machine (Windows)

Two things must be installed once: **Node 22** and **MySQL 8**.
After that, four commands start the system.

## 1. Install Node 22

Download the LTS installer from https://nodejs.org (it says "LTS", version 22).
Next, Next, Finish. Then open **PowerShell** and check:

```
node -v
```

It should print something like `v22.x.x`.

Install pnpm, the package manager this project uses:

```
npm install -g pnpm
```

## 2. Install MySQL 8

Download **MySQL Installer for Windows** from https://dev.mysql.com/downloads/installer/
(the "mysql-installer-community" one, about 400 MB).

In the installer choose **Custom** and tick only:

- MySQL Server 8.4
- MySQL Workbench (optional, a nice table viewer)

During setup it asks for a **root password**. Write it down. Keep the port **3306**.

## 3. Create the database

Open MySQL Workbench (or the "MySQL 8.4 Command Line Client" from the Start menu),
log in as root, and run:

```sql
CREATE DATABASE velo CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

## 4. Point the app at it

In the project folder, copy `.env.example` to `.env` and edit the one line so the
password matches the root password you chose:

```
DATABASE_URL="mysql://root:YOUR_PASSWORD@127.0.0.1:3306/velo"
```

If the password contains `@`, `:`, `/` or `#`, replace it with its URL code
(`@` becomes `%40`, `#` becomes `%23`).

## 5. Install, create the tables, load the demo data, build, start

Run these in the project folder, in order. The first one takes a few minutes.

```
pnpm install
pnpm build
pnpm start
```

`pnpm start` runs migrations and seeds the database before it starts listening. On the first local run, if you did not set `DEMO_LEADER_PASSWORD`, it writes the first login to `demo-login.txt`:

```
username: leader
password: Velo-xxxxxxxx
```

Open http://localhost:3000 and sign in with that.

## 6. See an order go through

1. **Orders** → fill the form, pick a SKU from the list, press **Create order**.
   The order appears with status `new`.
2. **Work Order** → press **Create GL**. The oldest ready order is put in a batch
   with an `ON01` location.
3. **GLs** → select the batch, press **Start Picking**.
4. **Baking & Sorting** → scan the SKU with the stock location (for example
   `A-01-01`), then the same SKU with the order location (`ON01`).
5. **GLs** → **Close**. The order becomes `done`, and stock goes down by what was
   scanned.

Stock locations in the demo data: `A-01-01`, `A-01-02`, `B-02-01`.
The SKUs are `DEMO-ACC-001` to `DEMO-ACC-006`.

## Everyday commands

| What | Command |
| --- | --- |
| Start the app (after a build) | `pnpm start` |
| Development mode with auto-reload | `pnpm dev` |
| Rebuild after pulling new code | `pnpm build` |
| Apply new database migrations | `pnpm db:migrate` |

## Opening it on your phone

Your phone has to reach your PC. Easiest way, no account and no money:

1. Start the app on the PC (`pnpm start`).
2. Download `cloudflared` for Windows from
   https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
3. In PowerShell, in the folder with `cloudflared.exe`:

```
cloudflared tunnel --url http://localhost:3000
```

It prints a link like `https://something-random.trycloudflare.com`. Open that on
your phone. The link changes every time you run the command, and the PC must stay
on and awake.

## Where things live

- `uploads/` - uploaded photos (product images, avatars). Back this up with the database.
- `.app-secret` - generated on first start, signs the login cookie. Do not delete
  it, or everyone gets logged out.
- `demo-login.txt` - the first login. Delete it once you have your own users.
