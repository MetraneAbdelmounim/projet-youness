const zlib = require('zlib');
const { EJSON } = require('bson');
const mongoose = require('mongoose');
const asyncHandler = require('../middlewares/asyncHandler');
const Project = require('../project/project');
const Site = require('../site/site');
const licenceService = require('../licence/licenceService');
const settings = require('../config/setting');

const BACKUP_VERSION = 1;

/**
 * Every collection that makes up the application's state.
 *
 * Dumped through the raw driver rather than the Mongoose models, so fields
 * marked `select: false` — Member.password, the stored SMTP password — travel
 * too: a restored environment must be able to sign in and send mail without an
 * admin re-entering anything.
 *
 * `readings` is included despite its size: the point of this feature is moving
 * an installation to another machine, and leaving the history behind would
 * silently lose months of measurements.
 *
 * `clients` and `devices` are vestigial — no model or query references them any
 * more — but they still hold rows on existing installs, so they are carried
 * rather than quietly dropped during a move.
 *
 * Deliberately absent: `system.views` and `system.buckets.readings`. Those are
 * MongoDB's own internals for the time-series collection and are rebuilt from
 * it; writing to them directly would corrupt the database.
 */
const COLLECTIONS = [
  'members',
  'projects',
  'sites',
  'panneaus',
  'modems',
  'settings',
  'alertstates',
  'licences',
  'readings',
  'clients',
  'devices',
];

/**
 * Creation options worth replaying on restore.
 *
 * `readings` is a time-series collection. Inserting into a name that does not
 * exist yet creates an ordinary one, which looks identical until you notice
 * the history never expires and the bucketing is gone — so the options are
 * captured with the data and replayed before the first insert.
 */
function portableOptions(options) {
  if (!options) return null;
  const keep = {};
  if (options.timeseries) keep.timeseries = options.timeseries;
  if (options.expireAfterSeconds !== undefined) {
    keep.expireAfterSeconds = options.expireAfterSeconds;
  }
  return Object.keys(keep).length ? keep : null;
}

module.exports = {
  createBackup: asyncHandler(async (_req, res) => {
    const db = mongoose.connection.db;

    const existing = await db.listCollections().toArray();
    const byName = new Map(existing.map((c) => [c.name, c]));

    const collections = {};
    const options = {};

    for (const name of COLLECTIONS) {
      if (!byName.has(name)) continue; // absent on this install — nothing to carry
      collections[name] = await db.collection(name).find({}).toArray();
      const portable = portableOptions(byName.get(name).options);
      if (portable) options[name] = portable;
    }

    const payload = {
      version: BACKUP_VERSION,
      generatedAt: new Date().toISOString(),
      options,
      collections,
    };

    const gz = zlib.gzipSync(Buffer.from(EJSON.stringify(payload), 'utf8'));
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="ot-enerpulse-${stamp}.bkp"`);
    return res.status(200).send(gz);
  }),

  /**
   * Replaces every collection above outright.
   *
   * Only ever safe on an environment nothing real has been configured on yet,
   * so it refuses the moment a project or a station already exists. It is
   * deliberately not gated on Member: reaching this endpoint requires being
   * signed in as an admin, so a lone bootstrap account is expected on a fresh
   * machine rather than a sign it is in use. That account is replaced by the
   * backup's own members, like everything else — which is why the caller's
   * session is stale as soon as this returns.
   */
  restoreBackup: asyncHandler(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Fichier de sauvegarde manquant' });

    const [projectCount, siteCount] = await Promise.all([
      Project.countDocuments(),
      Site.countDocuments(),
    ]);
    if (projectCount > 0 || siteCount > 0) {
      return res.status(409).json({
        error:
          "Restauration refusée : cet environnement contient déjà des données (projets ou stations). " +
          "La restauration n'est possible que sur un environnement neuf.",
      });
    }

    let payload;
    try {
      payload = EJSON.parse(zlib.gunzipSync(req.file.buffer).toString('utf8'));
    } catch {
      return res.status(400).json({ error: 'Fichier de sauvegarde illisible ou corrompu' });
    }

    if (!payload || payload.version !== BACKUP_VERSION || typeof payload.collections !== 'object') {
      return res.status(400).json({ error: 'Format de sauvegarde non reconnu' });
    }

    const db = mongoose.connection.db;
    const restored = {};

    for (const name of COLLECTIONS) {
      const docs = Array.isArray(payload.collections[name]) ? payload.collections[name] : [];
      const options = payload.options?.[name];

      // Dropped rather than emptied: a time-series collection cannot be
      // converted in place, and dropping is the only way to guarantee the
      // restored one carries the original options.
      await db.collection(name).drop().catch(() => {});
      if (options) await db.createCollection(name, options);

      if (docs.length) await db.collection(name).insertMany(docs, { ordered: false });
      restored[name] = docs.length;
    }

    // The process is still holding the state it read at boot: no licence, and
    // the previous settings. Without this the restore appears to fail — the
    // data is in place but the API stays locked behind the licence gate and
    // mail keeps using the old server until someone restarts the container.
    settings.invalidate();
    await licenceService.load();

    return res.status(200).json({ restored });
  }),
};
