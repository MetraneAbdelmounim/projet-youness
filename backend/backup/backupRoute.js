const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const backupController = require('./backupController');
const licenceGuard = require('../middlewares/licenceGuard');
const { authenticate, requireAdmin } = require('../middlewares/auth');
const Member = require('../member/member');

const router = express.Router();

/**
 * A fleet backup carries months of readings, so the ceiling is far above the
 * small fixed uploads elsewhere in this API (a licence file, a spreadsheet).
 */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 500 * 1024 * 1024 },
});

/**
 * Restoring wipes every collection, so it is bounded separately: a loop of
 * attempts against a half-restored database is worse than a failed restore.
 */
const restoreLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de tentatives. Réessayez dans quelques minutes.' },
});

/**
 * Lets a restore run unauthenticated on a machine that has no accounts yet.
 *
 * This is the whole point of the feature: a new VM starts with an empty
 * database, so there is no admin to sign in as and no licence to get past the
 * licence gate — both arrive *inside* the backup. Requiring either would make
 * the feature unusable in exactly the situation it exists for.
 *
 * It grants nothing: with no member in the database nobody can sign in at all,
 * so there is no account to escalate from and nothing yet to destroy. The
 * moment a single member exists, the normal licence + admin checks apply and
 * the controller's own guard refuses any environment holding real data.
 *
 * Mirrors how a licence may be installed anonymously while none is valid.
 */
async function guardFreshRestore(req, res, next) {
  try {
    if ((await Member.estimatedDocumentCount()) === 0) return next();
  } catch (err) {
    return next(err);
  }
  return licenceGuard(req, res, (err) =>
    err ? next(err) : authenticate(req, res, (e) => (e ? next(e) : requireAdmin(req, res, next)))
  );
}

// Downloading always comes from a configured machine, so it keeps the full gate.
router.get('', licenceGuard, authenticate, requireAdmin, backupController.createBackup);

router.post(
  '/restore',
  restoreLimiter,
  guardFreshRestore,
  upload.single('backup'),
  backupController.restoreBackup
);

module.exports = router;
