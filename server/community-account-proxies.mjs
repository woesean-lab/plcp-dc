export function createCommunityAccountProxies({ pool, encrypt, decrypt, normalizeProxy, getOnlinerConfig }) {
  const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
  async function missing(records) {
    if (!records.length) return [];
    const onliner = await getOnlinerConfig({ hydrateMedia: false });
    const assigned = new Set(onliner.accounts.filter(account => normalizeProxy(account.proxyUrl)).map(account => account.botToken));
    return records.filter(record => {
      try {
        if (record.encrypted_auth_proxy) return !normalizeProxy(decrypt(record.encrypted_auth_proxy));
        return !record.encrypted_account_token || !assigned.has(decrypt(record.encrypted_account_token));
      } catch { return true; }
    }).map(record => record.discord_user_id);
  }
  async function save(guildId, categoryId, input) {
    if (!Array.isArray(input) || !input.length || input.length > 250) throw fail("Add between 1 and 250 account proxies at a time.");
    const seen = new Set();
    const values = input.map(record => {
      const userId = String(record?.userId ?? "");
      const proxyUrl = typeof record?.proxyUrl === "string" ? normalizeProxy(record.proxyUrl) : "";
      if (!/^\d{16,22}$/.test(userId) || !proxyUrl || seen.has(userId)) throw fail("Enter one valid proxy for each selected account. Duplicate account IDs are not allowed.");
      seen.add(userId);
      return { user_id: userId, encrypted_proxy: encrypt(proxyUrl) };
    });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const records = (await client.query(`SELECT discord_user_id,encrypted_auth_proxy,encrypted_account_token FROM community_oauth_joins
        WHERE guild_id=$1 AND discord_user_id=ANY($2::text[]) AND ($3::text IS NULL OR stock_type=$3) FOR UPDATE`, [guildId, [...seen], categoryId || null])).rows;
      if (records.length !== values.length) throw fail("An account is no longer in the selected stock category. Refresh sync status.", 409);
      if ((await missing(records)).length !== values.length) throw fail("An account already has a proxy. Refresh sync status before saving.", 409);
      await client.query(`UPDATE community_oauth_joins AS stock SET encrypted_auth_proxy=proxies.encrypted_proxy
        FROM jsonb_to_recordset($3::jsonb) AS proxies(user_id text,encrypted_proxy text)
        WHERE stock.guild_id=$1 AND stock.discord_user_id=proxies.user_id AND ($2::text IS NULL OR stock.stock_type=$2)`, [guildId, categoryId || null, JSON.stringify(values)]);
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK").catch(() => {}); throw error; }
    finally { client.release(); }
  }
  return { missing, save };
}
