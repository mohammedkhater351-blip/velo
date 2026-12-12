# Deploy Velo on Render Free + TiDB Cloud Starter

No local terminal or Render Shell is needed. Use a fresh, empty database for the demo. This does not copy live data from Manus.

## 1. TiDB Cloud

1. Create a **MySQL-compatible Starter** instance on **AWS Frankfurt**, using the free quota. Do not add a paid spending limit for this demo.
2. In the instance's **SQL Editor**, paste `CREATE DATABASE IF NOT EXISTS velo;` and click **Run**.
3. Open **Connect → Public** on the `main` database branch. Copy the **host**, **port** (normally `4000`), and **username including its prefix**. Generate or retrieve the database password and save it in your password manager. Build this value for Render, with the placeholders replaced and no surrounding quotes:

   ```text
   mysql://USER:PASSWORD@HOST:PORT/velo
   ```

   URL-encode special characters in the username and password (for example, `@` → `%40`, `#` → `%23`, `%` → `%25`, `/` → `%2F`, `?` → `%3F`). Use the TiDB hostname, not an IP. Velo enables TLS and verifies the certificate and hostname automatically. No CA file or extra TLS setting is needed.

## 2. GitHub and Render

Keep the source repository **private**. If you are starting with the ZIP, extract it, then in **GitHub Desktop → File → Add local repository** select `velo-repo`. Click **Publish repository** with **Keep this code private** checked. If the project already has a GitHub repository, copy the updated source files into your existing local project (do not replace its `.git` directory), then commit and push in GitHub Desktop.

In Render, use **New → Blueprint**, connect the GitHub repository, and deploy. Render reads `render.yaml`. Enter the two secrets it asks for. It generates `APP_SECRET`. If using **New → Web Service** instead, use these same settings:

| Setting | Value |
|---|---|
| Runtime / instance type / region | Node / Free / Frankfurt |
| Branch / root directory | `main` / blank (repo root) |
| Build command | `pnpm install --frozen-lockfile --prod=false && pnpm build` |
| Start command | `node dist/boot.js` |
| Health check path | `/api/health` |
| `NODE_VERSION` | `22` |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | The MySQL URL from step 1 |
| `DEMO_LEADER_PASSWORD` | A new, unique password of at least 12 characters, saved privately |
| `APP_SECRET` | Blueprint generates this. For manual setup, use a random value of at least 32 characters and keep it stable. |

Do not set `PORT`: Render supplies it. Do not commit credentials or send them in chat. If TiDB restricts public connections, add the service's **Connect → Outbound** IP ranges to **TiDB → Settings → Networking → Authorized Networks**. If the first deploy failed before those were added, retry from Render. Keep access limited to the needed ranges.

## 3. Check before sharing the URL

Render logs should show migrations complete, seed complete, then the server listening. Open the dashboard's HTTPS URL, sign in as `leader` with `DEMO_LEADER_PASSWORD`, and open `/shop` separately. The demo products and sample order are created once. A restart does not reset the password, restore consumed stock, or duplicate the order. Changing `DEMO_LEADER_PASSWORD` later does not change the existing login.

**Demo limits:** Render Free sleeps after 15 minutes idle, so the first visit can take about a minute. Uploads (such as profile and complaint photos and attachments) use temporary disk and can disappear on sleep, restart or deploy; database records persist. The public shop accepts orders and shows sample products/prices, so do not share it with customers until it is ready for real orders. If a deploy stops partway through a schema migration, inspect logs and the database before retrying on a database with real data: MySQL-compatible DDL is not fully transactional. Back up existing data before any schema upgrade.

Sources: [Render Blueprint](https://render.com/docs/blueprint-spec), [Free limits](https://render.com/docs/free), [Outbound IPs](https://render.com/docs/outbound-ip-addresses), [TiDB public connection](https://docs.pingcap.com/tidbcloud/connect-via-standard-connection-serverless/), [TiDB TLS](https://docs.pingcap.com/tidbcloud/secure-connections-to-serverless-clusters/).
