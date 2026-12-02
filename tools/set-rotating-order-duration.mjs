import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { refreshRotatingRows } from "../server/rotating-boost-stock.mjs";
import { ROTATING_DAY_MS, isValidRotatingDurationDays } from "../shared/rotating-duration.mjs";

const inventoryKey = "dcord_rotating_boost_stock";
const usage = "node tools/set-rotating-order-duration.mjs --order ORDER_ID --days 7 [--apply]";

// One-off maintenance only. Importing this file never connects to the database.
export function planDurationChange(order, accounts, days, now = Date.now()) {
  if (!isValidRotatingDurationDays(days)) throw new Error("Duration must be a whole number from 7 to 87 days.");
  if (!order?.uniqid || order.boostStockPool !== "rotating") throw new Error("Choose an existing Rotating order.");
  if (order.status !== "COMPLETED") throw new Error("The order must be COMPLETED before changing its duration.");
  if (order.dcordResults?.some(result => result.taskPending || result.transportUncertain || ["queued", "joining", "processing", "verifying", "pending"].includes(String(result.status).toLowerCase()))) {
    throw new Error("The order still has unconfirmed delivery tasks.");
  }
  const selected = accounts.filter(row => row.orderId === order.uniqid);
  if (!selected.length) throw new Error("This order has no current Rotating assignments.");
  if (selected.some(row => !row.id || row.status !== "in_use" || !Number.isFinite(Date.parse(row.startedAt)))) {
    throw new Error("Every selected assignment must be In use with a known delivery start.");
  }
  const selectedIds = new Set(selected.map(row => row.id));
  const changes = [];
  const rows = accounts.map(row => {
    if (!selectedIds.has(row.id)) return row;
    const end = new Date(Date.parse(row.startedAt) + days * ROTATING_DAY_MS).toISOString();
    // Keep the subscription clock intact, including rows predating its migration.
    const [updated] = refreshRotatingRows([{ ...row, subscriptionStartedAt: row.subscriptionStartedAt ?? null, rotatingDurationDays: days, customerEndsAt: end }], now);
    if (row.subscriptionStartedAt === undefined) delete updated.subscriptionStartedAt;
    changes.push({ accountId: row.id, previousEnd: row.customerEndsAt, newEnd: end, resultingStatus: updated.status });
    return updated;
  });
  return { rows, changes, expiredDeliveries: changes.filter(row => Date.parse(row.newEnd) <= now).length };
}

export async function changeOrderDuration({ pool, decrypt, encrypt, orderId, days, apply = false, now = Date.now() }) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '10s'");
    await client.query("SELECT pg_advisory_xact_lock(73190452)");
    const tracked = await client.query("SELECT payload FROM tracked_orders WHERE uniqid = $1 FOR UPDATE", [orderId]);
    const inventory = await client.query("SELECT encrypted_value FROM app_settings WHERE setting_key = $1 FOR UPDATE", [inventoryKey]);
    if (!tracked.rows[0]) throw new Error("Order not found.");
    if (tracked.rows[0].payload?.uniqid !== orderId) throw new Error("Choose an existing Rotating order.");
    if (!inventory.rows[0]) throw new Error("Rotating inventory not found.");
    const accounts = JSON.parse(decrypt(inventory.rows[0].encrypted_value));
    const plan = planDurationChange(tracked.rows[0].payload, accounts, days, now);
    if (apply) {
      await client.query("UPDATE tracked_orders SET payload = jsonb_set(payload, '{rotatingDurationDays}', $2::jsonb), updated_at = NOW() WHERE uniqid = $1", [orderId, JSON.stringify(days)]);
      await client.query("UPDATE app_settings SET encrypted_value = $2, updated_at = NOW() WHERE setting_key = $1", [inventoryKey, encrypt(JSON.stringify(plan.rows))]);
      await client.query("COMMIT");
    } else await client.query("ROLLBACK");
    return { applied: apply, orderId, durationDays: days, accounts: plan.changes.length, expiredDeliveries: plan.expiredDeliveries, changes: plan.changes };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export function credentialCodec(secret) {
  const key = crypto.scryptSync(secret, "pulcip-members-tokenu-credential-v1", 32);
  return {
    encrypt(value) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
      const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
      return `v1:${iv.toString("base64url")}:${cipher.getAuthTag().toString("base64url")}:${encrypted.toString("base64url")}`;
    },
    decrypt(value) {
      const [version, iv, tag, encrypted] = String(value).split(":");
      if (version !== "v1" || !iv || !tag || !encrypted) throw new Error("Invalid encrypted inventory.");
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
      decipher.setAuthTag(Buffer.from(tag, "base64url"));
      return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64url")), decipher.final()]).toString("utf8");
    }
  };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") { console.log(usage); return; }
  let orderId, days, apply = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--order" && !orderId) orderId = args[++index];
    else if (arg === "--days" && days === undefined) days = Number(args[++index]);
    else if (arg === "--apply" && !apply) apply = true;
    else throw new Error(usage);
  }
  if (!/^dcord_[A-Za-z0-9_-]{1,120}$/.test(orderId || "") || !isValidRotatingDurationDays(days)) throw new Error(usage);
  const secret = process.env.ADMIN_PASSWORD ?? process.env.VITE_ADMIN_PASSWORD;
  if (!secret) throw new Error("Run with the app's ADMIN_PASSWORD and database environment variables loaded.");
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL || undefined,
    host: process.env.DATABASE_URL ? undefined : process.env.PGHOST,
    port: process.env.DATABASE_URL ? undefined : Number(process.env.PGPORT ?? 5432),
    user: process.env.DATABASE_URL ? undefined : process.env.PGUSER,
    password: process.env.DATABASE_URL ? undefined : process.env.PGPASSWORD,
    database: process.env.DATABASE_URL ? undefined : process.env.PGDATABASE,
    ssl: process.env.PGSSL === "true" ? { rejectUnauthorized: false } : undefined,
    max: 1, connectionTimeoutMillis: 10_000
  });
  try {
    console.log(JSON.stringify(await changeOrderDuration({ pool, ...credentialCodec(secret), orderId, days, apply }), null, 2));
    if (!apply) console.log("Preview only. Run the same command with --apply to save.");
  } finally { await pool.end(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    // Never print connection errors, credentials, inventory or account lines.
    const safe = ["Duration must", "Choose an", "The order", "Every selected", "This order", "Order not", "Rotating inventory", "Run with", "node tools/"].some(prefix => error.message?.startsWith(prefix));
    console.error(safe ? error.message : "Could not update the order. Check the database connection and encryption credentials.");
    process.exitCode = 1;
  });
}
