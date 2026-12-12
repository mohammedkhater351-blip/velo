import "dotenv/config";
import { closeDb } from "./db";
import { runSeed } from "./seed";

try {
  console.log(await runSeed({ force: process.argv.includes("--force"), hosted: process.env.NODE_ENV === "production" || process.env.RENDER === "true" }));
} catch (error) {
  console.error("Seed failed:", error instanceof Error ? error.message.split("\n")[0] : "unexpected failure");
  process.exitCode = 1;
} finally {
  await closeDb();
}
