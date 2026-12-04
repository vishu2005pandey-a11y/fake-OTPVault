const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const IS_VERCEL = Boolean(process.env.VERCEL || process.env.NOW_REGION || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DATA_DIR = IS_VERCEL ? '/tmp' : path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, IS_VERCEL ? 'otpvalt-db.json' : 'db.json');

function findEnvSuffix(suffix) {
  if (process.env['KV' + suffix]) return process.env['KV' + suffix];
  if (process.env['UPSTASH_REDIS' + suffix]) return process.env['UPSTASH_REDIS' + suffix];
  for (const [k, v] of Object.entries(process.env)) {
    if (v && k.toUpperCase().endsWith(suffix)) return v;
  }
  return '';
}

const REDIS_URL = findEnvSuffix('_REST_API_URL');
const REDIS_TOKEN = findEnvSuffix('_REST_API_TOKEN');
const REDIS_KEY = 'otpvalt:db:v1';
const AUTH_SECRET =
  process.env.AUTH_SECRET ||
  crypto
    .createHash('sha256')
    .update('otpvalt-hmac-v1:' + (process.env.VERCEL_PROJECT_ID || process.env.VERCEL_URL || 'otpvalt-local'))
    .digest('hex');

function hasRemoteKv() {
  return Boolean(REDIS_URL && REDIS_TOKEN);
}

function getStorageMode() {
  if (hasRemoteKv()) return 'redis';
  if (IS_VERCEL) return 'ephemeral';
  return 'local';
}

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
      usdtBep20Address: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
      usdtQrImageData: '',
      minCryptoUsd: 10,
      usdtInrRate: 85,
      autoApproveTopup: false,
      paymentNote: 'Scan the QR code or copy the UPI ID above. Minimum top-up is ₹500. Enter your 12-digit UTR number after payment.',
      cryptoNote: 'Send only USDT on BNB Smart Chain (BEP20). Minimum deposit is $10 USDT. Enter your TxID / TxHash below after transfer.',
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

function normalizeDb(parsed) {
  const base = createInitialDb();
  const db = parsed && typeof parsed === 'object' ? parsed : base;
  db.settings = { ...base.settings, ...(db.settings || {}) };
  if (!Array.isArray(db.users) || !db.users.length) db.users = base.users;
  if (!db.sessions || typeof db.sessions !== 'object') db.sessions = {};
  if (!Array.isArray(db.topups)) db.topups = [];
  if (!Array.isArray(db.orders)) db.orders = [];
  return db;
}

let dbCache = null;
let dirty = false;

async function initStore() {
  if (hasRemoteKv()) {
    try {
      const res = await fetch(`${REDIS_URL.replace(/\/$/, '')}/get/${encodeURIComponent(REDIS_KEY)}`, {
        headers: { Authorization: `Bearer ${REDIS_TOKEN}` }
      });
      if (res.ok) {
        const json = await res.json();
        if (json && typeof json.result === 'string' && json.result.length) {
          dbCache = normalizeDb(JSON.parse(json.result));
          dirty = false;
          return dbCache;
        }
      }
    } catch {
      // Fall back to local/tmp file if remote KV fetch fails temporarily
    }
    dbCache = loadDb();
    await flushDb();
    return dbCache;
  }

  return loadDb();
}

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
    dbCache = normalizeDb(JSON.parse(raw));
    return dbCache;
  } catch {
    dbCache = createInitialDb();
    saveDb(dbCache);
    return dbCache;
  }
}

function saveDb(db = dbCache) {
  dbCache = db;
  dirty = true;
  try {
    ensureDir();
    const tmpPath = DB_PATH + '.tmp';
    fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
    fs.renameSync(tmpPath, DB_PATH);
  } catch {
    // Ignore file write errors if remote KV is primary
  }
}

async function flushDb() {
  if (!dirty || !dbCache) return;
  dirty = false;
  if (!hasRemoteKv()) return;
  try {
    await fetch(REDIS_URL.replace(/\/$/, ''), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', REDIS_KEY, JSON.stringify(dbCache)])
    });
  } catch {
    // Ignore transient network errors
  }
}

function signTokenPayload(payloadObj) {
  const data = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifySignedToken(token) {
  if (!token || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const data = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!data || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', AUTH_SECRET).update(data).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (!parsed || !parsed.uid || (parsed.exp && parsed.exp < Date.now())) return null;
    return parsed;
  } catch {
    return null;
  }
}

function createSession(user) {
  const db = loadDb();
  const now = Date.now();
  const ttlMs = 30 * 24 * 60 * 60 * 1000;
  const token = signTokenPayload({
    uid: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    exp: now + ttlMs
  });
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
  if (db.revokedTokens && db.revokedTokens[token]) return null;

  const signed = verifySignedToken(token);
  if (signed) {
    let user = db.users.find((u) => u.id === signed.uid || (signed.email && u.email === signed.email));
    if (!user && signed.role !== 'admin') {
      // Re-hydrate user session if a fresh serverless container handles the request
      user = {
        id: signed.uid,
        name: signed.name || 'User',
        email: signed.email || '',
        passwordHash: '',
        salt: '',
        balance: 0,
        role: 'user',
        createdAt: Date.now()
      };
      db.users.push(user);
      saveDb(db);
    }
    return user || null;
  }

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
  let changed = false;
  if (db.sessions[token]) {
    delete db.sessions[token];
    changed = true;
  }
  if (token.includes('.')) {
    if (!db.revokedTokens) db.revokedTokens = {};
    db.revokedTokens[token] = Date.now();
    changed = true;
  }
  if (changed) saveDb(db);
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
  initStore,
  loadDb,
  saveDb,
  flushDb,
  getStorageMode,
  hashPassword,
  verifyPassword,
  createSession,
  getSessionUser,
  deleteSession,
  sanitizeUser
};
