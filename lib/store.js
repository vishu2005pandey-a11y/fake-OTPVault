const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, expectedHash) {
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function createInitialDb() {
  const adminCreds = hashPassword('admin123');
  const now = Date.now();
  return {
    settings: {
      brandName: 'OTPValt',
      upiId: 'otpvalt.pay@okicici',
      payeeName: 'OTPValt Telecom Services',
      minTopup: 500,
      qrImageData: '',
      autoApproveTopup: false,
      paymentNote: 'Scan the QR code or copy the UPI ID above. Minimum top-up is ₹500. Enter your 12-digit UTR number after payment.',
      updatedAt: now
    },
    users: [
      {
        id: 'usr_admin_01',
        name: 'OTPValt Admin',
        email: 'admin@otpvalt.in',
        passwordHash: adminCreds.hash,
        salt: adminCreds.salt,
        balance: 0,
        role: 'admin',
        createdAt: now
      }
    ],
    sessions: {},
    topups: [],
    orders: []
  };
}

let dbCache = null;

function loadDb() {
  if (dbCache) return dbCache;
  ensureDir();
  if (!fs.existsSync(DB_PATH)) {
    dbCache = createInitialDb();
    saveDb(dbCache);
    return dbCache;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    dbCache = JSON.parse(raw);
    if (!dbCache.settings) dbCache.settings = createInitialDb().settings;
    if (!Array.isArray(dbCache.users)) dbCache.users = [];
    if (!dbCache.sessions || typeof dbCache.sessions !== 'object') dbCache.sessions = {};
    if (!Array.isArray(dbCache.topups)) dbCache.topups = [];
    if (!Array.isArray(dbCache.orders)) dbCache.orders = [];
    return dbCache;
  } catch (err) {
    dbCache = createInitialDb();
    saveDb(dbCache);
    return dbCache;
  }
}

function saveDb(db = dbCache) {
  ensureDir();
  const tmpPath = DB_PATH + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

function createSession(user) {
  const db = loadDb();
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const ttlMs = 30 * 24 * 60 * 60 * 1000; // 30 days cross-device persistence
  db.sessions[token] = {
    userId: user.id,
    role: user.role,
    createdAt: now,
    expiresAt: now + ttlMs
  };
  saveDb(db);
  return token;
}

function getSessionUser(token) {
  if (!token) return null;
  const db = loadDb();
  const sess = db.sessions[token];
  if (!sess) return null;
  if (sess.expiresAt && sess.expiresAt < Date.now()) {
    delete db.sessions[token];
    saveDb(db);
    return null;
  }
  const user = db.users.find((u) => u.id === sess.userId);
  if (!user) return null;
  return user;
}

function deleteSession(token) {
  if (!token) return;
  const db = loadDb();
  if (db.sessions[token]) {
    delete db.sessions[token];
    saveDb(db);
  }
}

function sanitizeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    balance: Number(user.balance || 0),
    role: user.role,
    createdAt: user.createdAt
  };
}

module.exports = {
  loadDb,
  saveDb,
  hashPassword,
  verifyPassword,
  createSession,
  getSessionUser,
  deleteSession,
  sanitizeUser
};
