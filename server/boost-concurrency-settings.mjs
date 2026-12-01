export const BOOST_CONCURRENCY_DEFAULT = 4;
export const BOOST_CONCURRENCY_MAX = 15;

export function validateBoostConcurrencySettings(value) {
  if (!value || !Number.isInteger(value.boosts) || value.boosts < 1 || value.boosts > BOOST_CONCURRENCY_MAX) {
    throw Object.assign(new Error(`Boost concurrency must be a whole number from 1 to ${BOOST_CONCURRENCY_MAX}.`), { statusCode: 400 });
  }
  return { boosts: value.boosts };
}

export function registerBoostConcurrencySettings(app, { requireSession, load, save }) {
  const read = async () => {
    const stored = await load("boost_concurrency");
    return stored ? validateBoostConcurrencySettings(JSON.parse(stored)) : { boosts: BOOST_CONCURRENCY_DEFAULT };
  };
  app.get("/api/settings/boost-concurrency", requireSession, async (_req, res, next) => {
    try { res.set("Cache-Control", "no-store").json(await read()); } catch (error) { next(error); }
  });
  app.put("/api/settings/boost-concurrency", requireSession, async (req, res, next) => {
    try {
      const settings = validateBoostConcurrencySettings(req.body);
      await save("boost_concurrency", JSON.stringify(settings));
      res.set("Cache-Control", "no-store").json(settings);
    } catch (error) { next(error); }
  });
  return read;
}
