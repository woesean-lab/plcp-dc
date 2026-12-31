import { SOLARIX_RECEIPT_PREFIX } from "./solarix-aio.mjs";

function conflict(message) {
  return Object.assign(new Error(message), { statusCode: 409, expose: true });
}

export function createSolarixOrderBinding({ pool, encrypt, decrypt }) {
  return async function bindOrder({ key, previous, receipt, checkHistory = false }) {
    const bindingKey = `solarix_aio_link_${receipt.providerOrderId}`;
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      // The unique setting key serializes claims for the same provider order.
      const claim = await db.query(
        "INSERT INTO app_settings (setting_key, encrypted_value) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING setting_key",
        [bindingKey, encrypt(receipt.id)]
      );
      if (!claim.rowCount) {
        const { rows: [binding] } = await db.query("SELECT encrypted_value FROM app_settings WHERE setting_key = $1", [bindingKey]);
        if (!binding || decrypt(binding.encrypted_value) !== receipt.id) {
          throw conflict("This SolarixAIO Order ID is already linked to another receipt.");
        }
      }
      if (checkHistory) {
        const { rows } = await db.query("SELECT encrypted_value FROM app_settings WHERE starts_with(setting_key, $1) AND setting_key <> $2", [SOLARIX_RECEIPT_PREFIX, key]);
        if (rows.some(row => {
          const saved = JSON.parse(decrypt(row.encrypted_value));
          return saved?.providerOrderId === receipt.providerOrderId || saved?.result?.orderId === receipt.providerOrderId;
        })) throw conflict("This SolarixAIO Order ID is already linked to another receipt.");
      }
      const { rows: [current] } = await db.query("SELECT encrypted_value FROM app_settings WHERE setting_key = $1 FOR UPDATE", [key]);
      if (!current || decrypt(current.encrypted_value) !== previous) throw conflict("This receipt changed. Refresh it and check again.");
      await db.query("UPDATE app_settings SET encrypted_value = $2, updated_at = NOW() WHERE setting_key = $1", [key, encrypt(JSON.stringify(receipt))]);
      await db.query("COMMIT");
    } catch (error) {
      await db.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      db.release();
    }
  };
}
