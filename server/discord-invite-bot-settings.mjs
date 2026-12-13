const settingKey = "discord_invite_verification_bot";
const unavailableClientId = "unavailable";
const isClientId = value => typeof value === "string" && /^\d{16,22}$/.test(value);
const unavailable = () => Object.assign(new Error("The selected invite verification bot is unavailable. Choose another bot in Settings."), { statusCode: 409 });

function parseSelection(raw) {
  if (raw == null) return null;

  try {
    const clientId = JSON.parse(raw)?.botClientId;
    if (clientId === null || isClientId(clientId)) return clientId;
  } catch {
    // Keep invalid settings resettable without exposing their stored value.
  }
  return unavailableClientId;
}

export function createInviteVerificationBotSettings({ pool, load, save, getDefaultConfig, loadPoolBot, readAuthenticatedCooldown = () => null }) {
  async function listBots(defaultConfig, botClientId) {
    // Keep a pool pin visible if that application later becomes the default.
    const { rows } = await pool.query(
      "SELECT client_id, name FROM community_bot_pool WHERE client_id <> $1 OR client_id = $2 ORDER BY name, client_id",
      [defaultConfig.clientId || "", botClientId]
    );
    return rows.map(row => ({ clientId: row.client_id, name: row.name }));
  }

  async function readSelection() {
    return parseSelection(await load(settingKey));
  }

  async function loadBotToken(clientId) {
    const bot = await loadPoolBot(clientId).catch(() => null);
    if (bot?.clientId !== clientId || typeof bot.botToken !== "string" || !bot.botToken.trim()) throw unavailable();
    return bot.botToken;
  }

  async function read() {
    const [defaultConfig, botClientId] = await Promise.all([getDefaultConfig(), readSelection()]);
    return { botClientId, bots: await listBots(defaultConfig, botClientId) };
  }

  async function update(input) {
    const botClientId = input?.botClientId;
    if (botClientId !== null && !isClientId(botClientId)) {
      throw Object.assign(new Error("Choose the default Members bot or a bot from the pool."), { statusCode: 400 });
    }

    const bots = await listBots(await getDefaultConfig(), botClientId);
    if (botClientId !== null) {
      if (!bots.some(bot => bot.clientId === botClientId)) throw unavailable();
      await loadBotToken(botClientId);
    }

    await save(settingKey, JSON.stringify({ botClientId }));
    return { botClientId, bots };
  }

  async function resolveSelection(botClientId, defaultConfig) {
    if (botClientId === null) return defaultConfig ?? await getDefaultConfig();
    if (!isClientId(botClientId)) throw unavailable();

    return { clientId: botClientId, botToken: await loadBotToken(botClientId) };
  }

  async function resolve(defaultConfig) {
    return resolveSelection(await readSelection(), defaultConfig);
  }

  async function diagnostics() {
    const [currentDefault, botClientId] = await Promise.all([getDefaultConfig(), readSelection()]);
    const defaultConfig = currentDefault ?? {};
    const verificationConfig = await resolveSelection(botClientId, defaultConfig);
    const defaultToken = defaultConfig.botToken;
    const verificationToken = verificationConfig.botToken;
    const readCooldown = token => typeof token === "string" && token.trim() ? readAuthenticatedCooldown(token) : null;
    const defaultRead = readCooldown(defaultToken);
    const verificationRead = verificationToken === defaultToken ? defaultRead : readCooldown(verificationToken);
    const [defaultCooldown, verificationCooldown] = await Promise.all([defaultRead, verificationRead]);

    return {
      defaultBot: { clientId: isClientId(defaultConfig.clientId) ? defaultConfig.clientId : null, cooldown: defaultCooldown ?? null },
      verificationBot: { clientId: isClientId(verificationConfig.clientId) ? verificationConfig.clientId : null, cooldown: verificationCooldown ?? null }
    };
  }

  return { read, update, resolve, diagnostics };
}

export function registerInviteVerificationBotSettings(app, requireSession, service) {
  const path = "/api/settings/invite-verification-bot";
  const route = action => async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try {
      res.json(await action(req));
    } catch (error) {
      next(error);
    }
  };
  app.get(path, requireSession, route(() => service.read()));
  app.put(path, requireSession, route(req => service.update(req.body)));
  app.get(`${path}/diagnostics`, requireSession, route(() => service.diagnostics()));
}
