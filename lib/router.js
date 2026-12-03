const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const {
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
} = require('./store');
const {
  COUNTRIES,
  getCountry,
  normalizeService,
  getServicePrice,
  generateCountryPhone,
  generateServiceOtp
} = require('./countries');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

function sendJson(res, status, data, extraHeaders = {}) {
  const payload = JSON.stringify(data);
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  };
  if (typeof res.setHeader === 'function') {
    res.statusCode = status;
    for (const [k, v] of Object.entries(headers)) {
      res.setHeader(k, v);
    }
  } else if (typeof res.writeHead === 'function') {
    res.writeHead(status, headers);
  }
  res.end(payload);
}

function readJsonBody(req, maxBytes = 4 * 1024 * 1024) {
  if (req.body !== undefined) {
    if (Buffer.isBuffer(req.body)) {
      try {
        return Promise.resolve(JSON.parse(req.body.toString('utf8') || '{}'));
      } catch {
        return Promise.reject(new Error('INVALID_JSON'));
      }
    }
    if (typeof req.body === 'string') {
      try {
        return Promise.resolve(JSON.parse(req.body || '{}'));
      } catch {
        return Promise.reject(new Error('INVALID_JSON'));
      }
    }
    return Promise.resolve(req.body && typeof req.body === 'object' ? req.body : {});
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function getAuthToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const cookies = parseCookies(req);
  return cookies.otpvalt_session || '';
}

function setSessionCookie(token) {
  const maxAge = 30 * 24 * 60 * 60;
  return `otpvalt_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

function clearSessionCookie() {
  return 'otpvalt_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
}

function refreshOrdersState(db, userId = null) {
  const now = Date.now();
  let changed = false;
  for (const order of db.orders) {
    if (userId && order.userId !== userId) continue;
    if (order.status === 'waiting' && order.otpReadyAt && now >= order.otpReadyAt) {
      order.status = 'received';
      order.receivedAt = order.otpReadyAt;
      changed = true;
    } else if ((order.status === 'waiting' || order.status === 'ready') && now >= order.expiresAt) {
      order.status = 'expired';
      changed = true;
    }
  }
  if (changed) saveDb(db);
}

function sanitizeOrder(order) {
  const now = Date.now();
  const ready =
    order.status === 'received' ||
    (order.status === 'waiting' && order.otpReadyAt && now >= order.otpReadyAt);
  return {
    id: order.id,
    countryIso: order.countryIso,
    countryName: order.countryName,
    dialCode: order.dialCode,
    phoneNumber: order.phoneNumber,
    formattedNumber: order.formattedNumber,
    price: order.price,
    service: normalizeService(order.service),
    status: ready ? 'received' : order.status,
    otpCode: ready ? order.otpCode : null,
    smsBody: ready ? order.smsBody : null,
    latencySec: ready && order.otpDelayMs ? Number((order.otpDelayMs / 1000).toFixed(1)) : null,
    createdAt: order.createdAt,
    checkStartedAt: order.checkStartedAt || order.createdAt,
    otpReadyAt: order.otpReadyAt || null,
    expiresAt: order.expiresAt,
    receivedAt: ready ? (order.receivedAt || order.otpReadyAt) : null
  };
}

function getPublicSettings(db) {
  const s = db.settings || {};
  return {
    brandName: s.brandName || 'OTPValt',
    upiId: s.upiId || '',
    payeeName: s.payeeName || 'OTPValt Services',
    minTopup: Math.max(500, Number(s.minTopup || 500)),
    qrImageData: s.qrImageData || '',
    usdtBep20Address: s.usdtBep20Address || '',
    usdtQrImageData: s.usdtQrImageData || '',
    minCryptoUsd: Math.max(10, Number(s.minCryptoUsd || 10)),
    usdtInrRate: Math.max(50, Number(s.usdtInrRate || 85)),
    autoApproveTopup: Boolean(s.autoApproveTopup),
    paymentNote: s.paymentNote || '',
    cryptoNote: s.cryptoNote || '',
    updatedAt: s.updatedAt || Date.now()
  };
}

// Explicit path.join calls allow Vercel @vercel/nft to bundle all public assets
const STATIC_FILES = {
  '/': { file: path.join(__dirname, '..', 'public', 'index.html'), type: 'text/html; charset=utf-8', noStore: true },
  '/index.html': { file: path.join(__dirname, '..', 'public', 'index.html'), type: 'text/html; charset=utf-8', noStore: true },
  '/admin': { file: path.join(__dirname, '..', 'public', 'admin.html'), type: 'text/html; charset=utf-8', noStore: true, noIndex: true },
  '/admin.html': { file: path.join(__dirname, '..', 'public', 'admin.html'), type: 'text/html; charset=utf-8', noStore: true, noIndex: true },
  '/styles.css': { file: path.join(__dirname, '..', 'public', 'styles.css'), type: 'text/css; charset=utf-8' },
  '/client.js': { file: path.join(__dirname, '..', 'public', 'client.js'), type: 'application/javascript; charset=utf-8' },
  '/admin.js': { file: path.join(__dirname, '..', 'public', 'admin.js'), type: 'application/javascript; charset=utf-8' },
  '/qr.js': { file: path.join(__dirname, '..', 'public', 'qr.js'), type: 'application/javascript; charset=utf-8' }
};

async function serveStaticFile(req, res, pathname) {
  if (pathname === '/favicon.ico' || pathname === '/favicon.png') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const mapped = STATIC_FILES[pathname];
  if (mapped) {
    try {
      const data = await fs.promises.readFile(mapped.file);
      res.statusCode = 200;
      res.setHeader('Content-Type', mapped.type);
      res.setHeader('Cache-Control', mapped.noStore ? 'no-store' : 'public, max-age=300');
      if (mapped.noIndex) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      }
      res.end(data);
      return;
    } catch {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Not found');
      return;
    }
  }

  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }

  try {
    const stats = await fs.promises.stat(fullPath);
    if (!stats.isFile()) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Not found');
      return;
    }
    const data = await fs.promises.readFile(fullPath);
    const ext = path.extname(fullPath).toLowerCase();
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
    res.setHeader('Cache-Control', ext === '.html' ? 'no-store' : 'public, max-age=300');
    res.end(data);
  } catch {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Not found');
  }
}

async function handleApi(req, res, urlObj) {
  await initStore();
  try {
    return await handleApiRoutes(req, res, urlObj);
  } finally {
    await flushDb();
  }
}

async function handleApiRoutes(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method;
  const db = loadDb();
  const token = getAuthToken(req);
  const currentUser = getSessionUser(token);

  // Health
  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, time: Date.now() });
  }

  // Countries
  if (method === 'GET' && pathname === '/api/countries') {
    const q = (urlObj.searchParams.get('q') || '').trim().toLowerCase();
    const region = (urlObj.searchParams.get('region') || '').trim().toLowerCase();
    let list = COUNTRIES;
    if (region && region !== 'all') {
      list = list.filter((c) => c.region.toLowerCase() === region);
    }
    if (q) {
      list = list.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.iso.toLowerCase().includes(q) ||
          c.dial.toLowerCase().includes(q)
      );
    }
    return sendJson(res, 200, {
      total: COUNTRIES.length,
      countries: list.map(({ iso, name, dial, region: r, price, whatsappPrice, telegramPrice, stock }) => ({
        iso,
        name,
        dial,
        region: r,
        price,
        whatsappPrice,
        telegramPrice,
        stock
      }))
    });
  }

  // Payment config (public for logged-in user dashboard + preview)
  if (method === 'GET' && pathname === '/api/payment-config') {
    return sendJson(res, 200, { settings: getPublicSettings(db) });
  }

  // Auth: Register
  if (method === 'POST' && pathname === '/api/auth/register') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (e) {
      return sendJson(res, 400, { error: 'Invalid request body' });
    }
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (name.length < 2) {
      return sendJson(res, 400, { error: 'Please enter your full name (at least 2 characters).' });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return sendJson(res, 400, { error: 'Please enter a valid email address.' });
    }
    if (password.length < 6) {
      return sendJson(res, 400, { error: 'Password must be at least 6 characters.' });
    }
    const existing = db.users.find((u) => u.email === email);
    if (existing && existing.passwordHash) {
      return sendJson(res, 409, { error: 'An account with this email already exists. Please log in.' });
    }

    const { salt, hash } = hashPassword(password);
    let user;
    if (existing && !existing.passwordHash) {
      existing.name = name;
      existing.passwordHash = hash;
      existing.salt = salt;
      user = existing;
    } else {
      user = {
        id: 'usr_' + crypto.randomBytes(6).toString('hex'),
        name,
        email,
        passwordHash: hash,
        salt,
        balance: 0,
        role: 'user',
        createdAt: Date.now()
      };
      db.users.push(user);
    }
    saveDb(db);

    const newToken = createSession(user);
    return sendJson(
      res,
      201,
      { token: newToken, user: sanitizeUser(user) },
      { 'Set-Cookie': setSessionCookie(newToken) }
    );
  }

  // Auth: Login
  if (method === 'POST' && pathname === '/api/auth/login') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { error: 'Invalid request body' });
    }
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    const user = db.users.find((u) => u.email === email && u.role !== 'admin');
    if (!user || !verifyPassword(password, user.salt, user.passwordHash)) {
      return sendJson(res, 401, { error: 'Invalid email or password.' });
    }

    const newToken = createSession(user);
    return sendJson(
      res,
      200,
      { token: newToken, user: sanitizeUser(user) },
      { 'Set-Cookie': setSessionCookie(newToken) }
    );
  }

  // Auth: Logout
  if (method === 'POST' && pathname === '/api/auth/logout') {
    deleteSession(token);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie() });
  }

  // Auth: Me
  if (method === 'GET' && pathname === '/api/auth/me') {
    if (!currentUser || currentUser.role === 'admin') {
      return sendJson(res, 200, { user: null, settings: getPublicSettings(db) });
    }
    refreshOrdersState(db, currentUser.id);
    return sendJson(res, 200, {
      user: sanitizeUser(currentUser),
      settings: getPublicSettings(db)
    });
  }

  // User Topups: Create (UPI min ₹500 OR Crypto USDT BEP20 min $10)
  if (method === 'POST' && pathname === '/api/topups') {
    if (!currentUser) return sendJson(res, 401, { error: 'Please log in to submit a top-up.' });
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { error: 'Invalid request body' });
    }

    const payMethod = String(body.method || 'upi').toLowerCase() === 'crypto' ? 'crypto' : 'upi';
    const usdtInrRate = Math.max(50, Number(db.settings.usdtInrRate || 85));
    const now = Date.now();
    const autoApprove = Boolean(db.settings.autoApproveTopup);
    let topup;

    if (payMethod === 'crypto') {
      const minCryptoUsd = Math.max(10, Number(db.settings.minCryptoUsd || 10));
      const amountUsd = Number(Number(body.amountUsd ?? body.amount).toFixed(2));
      const txHash = String(body.txHash || body.utr || '').trim();

      if (!Number.isFinite(amountUsd) || amountUsd < minCryptoUsd) {
        return sendJson(res, 400, { error: `Minimum crypto top-up is $${minCryptoUsd} USDT.` });
      }
      if (amountUsd > 5000) {
        return sendJson(res, 400, { error: 'Maximum single crypto top-up is $5,000 USDT.' });
      }
      if (!txHash || txHash.length < 10 || !/^[A-Za-z0-9_-]{10,120}$/.test(txHash)) {
        return sendJson(res, 400, { error: 'Please enter a valid BEP20 TxID / Transaction Hash (at least 10 characters).' });
      }
      if (db.topups.some((t) => String(t.utr || '').toLowerCase() === txHash.toLowerCase() && t.status !== 'rejected')) {
        return sendJson(res, 409, { error: 'This TxHash has already been submitted.' });
      }
      if (!db.settings.usdtBep20Address) {
        return sendJson(res, 400, { error: 'USDT BEP20 wallet address is not configured yet.' });
      }

      const creditInr = Math.round(amountUsd * usdtInrRate);
      topup = {
        id: 'top_' + crypto.randomBytes(6).toString('hex'),
        userId: currentUser.id,
        userName: currentUser.name,
        userEmail: currentUser.email,
        method: 'crypto',
        network: 'BEP20',
        amountUsd,
        amount: creditInr,
        utr: txHash,
        upiIdUsed: db.settings.usdtBep20Address,
        status: autoApprove ? 'approved' : 'pending',
        createdAt: now,
        reviewedAt: autoApprove ? now : null
      };
    } else {
      const minTopup = Math.max(500, Number(db.settings.minTopup || 500));
      const amount = Math.round(Number(body.amount));
      const utr = String(body.utr || '').trim().toUpperCase();

      if (!Number.isFinite(amount) || amount < minTopup) {
        return sendJson(res, 400, { error: `Minimum UPI top-up amount is ₹${minTopup}.` });
      }
      if (amount > 100000) {
        return sendJson(res, 400, { error: 'Maximum single UPI top-up is ₹1,00,000.' });
      }
      if (!utr || utr.length < 6 || !/^[A-Z0-9_-]{6,32}$/.test(utr)) {
        return sendJson(res, 400, { error: 'Please enter a valid 6–32 character UPI UTR / Reference ID.' });
      }
      if (db.topups.some((t) => t.utr === utr && t.status !== 'rejected')) {
        return sendJson(res, 409, { error: 'This UTR / Reference ID has already been submitted.' });
      }

      topup = {
        id: 'top_' + crypto.randomBytes(6).toString('hex'),
        userId: currentUser.id,
        userName: currentUser.name,
        userEmail: currentUser.email,
        method: 'upi',
        network: 'UPI',
        amountUsd: Number((amount / usdtInrRate).toFixed(2)),
        amount,
        utr,
        upiIdUsed: db.settings.upiId,
        status: autoApprove ? 'approved' : 'pending',
        createdAt: now,
        reviewedAt: autoApprove ? now : null
      };
    }

    db.topups.unshift(topup);
    if (autoApprove) {
      currentUser.balance = Number(currentUser.balance || 0) + topup.amount;
    }
    saveDb(db);

    return sendJson(res, 201, { topup, user: sanitizeUser(currentUser) });
  }

  // User Topups: List
  if (method === 'GET' && pathname === '/api/topups') {
    if (!currentUser) return sendJson(res, 401, { error: 'Authentication required' });
    const list = db.topups.filter((t) => t.userId === currentUser.id);
    return sendJson(res, 200, { topups: list });
  }

  // User Orders: Purchase WhatsApp or Telegram Number
  if (method === 'POST' && pathname === '/api/orders') {
    if (!currentUser) return sendJson(res, 401, { error: 'Please log in to purchase a number.' });
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { error: 'Invalid request body' });
    }

    const country = getCountry(body.countryIso);
    if (!country) {
      return sendJson(res, 404, { error: 'Selected country was not found.' });
    }

    const service = normalizeService(body.service);
    const servicePrice = getServicePrice(country, service);

    if (Number(currentUser.balance || 0) < servicePrice) {
      return sendJson(res, 402, {
        error: `Insufficient wallet balance. Need ₹${servicePrice}, available ₹${Number(currentUser.balance || 0)}.`,
        code: 'INSUFFICIENT_BALANCE',
        required: servicePrice
      });
    }

    const { rawNumber, formattedNumber } = generateCountryPhone(country);
    const now = Date.now();

    currentUser.balance = Number(currentUser.balance) - servicePrice;

    const order = {
      id: 'ord_' + crypto.randomBytes(6).toString('hex'),
      userId: currentUser.id,
      userName: currentUser.name,
      userEmail: currentUser.email,
      countryIso: country.iso,
      countryName: country.name,
      dialCode: country.dial,
      phoneNumber: rawNumber,
      formattedNumber,
      price: servicePrice,
      service,
      status: 'ready',
      otpCode: null,
      smsBody: null,
      otpDelayMs: null,
      createdAt: now,
      checkStartedAt: null,
      otpReadyAt: null,
      expiresAt: now + 20 * 60 * 1000,
      receivedAt: null
    };

    db.orders.unshift(order);
    saveDb(db);

    return sendJson(res, 201, {
      order: sanitizeOrder(order),
      user: sanitizeUser(currentUser)
    });
  }

  // User Orders: List
  if (method === 'GET' && pathname === '/api/orders') {
    if (!currentUser) return sendJson(res, 401, { error: 'Authentication required' });
    refreshOrdersState(db, currentUser.id);
    const list = db.orders
      .filter((o) => o.userId === currentUser.id)
      .map(sanitizeOrder);
    return sendJson(res, 200, { orders: list, balance: Number(currentUser.balance || 0) });
  }

  // User Orders: Check OTP (starts 3-5s OTP fetch) & Refresh OTP
  const checkOtpMatch = pathname.match(/^\/api\/orders\/([^/]+)\/(?:check-otp|resend|refresh-otp)$/);
  if (method === 'POST' && checkOtpMatch) {
    if (!currentUser) return sendJson(res, 401, { error: 'Authentication required' });
    const order = db.orders.find((o) => o.id === checkOtpMatch[1] && o.userId === currentUser.id);
    if (!order) return sendJson(res, 404, { error: 'Order not found' });
    if (Date.now() > order.expiresAt || order.status === 'cancelled' || order.status === 'expired') {
      return sendJson(res, 400, { error: 'This number session has expired.' });
    }
    const service = normalizeService(order.service);
    const otp = generateServiceOtp(service);
    const now = Date.now();
    const otpDelayMs = crypto.randomInt(3000, 4950); // 3 to 5 seconds
    order.status = 'waiting';
    order.otpCode = otp.code;
    order.smsBody = otp.smsBody;
    order.otpDelayMs = otpDelayMs;
    order.checkStartedAt = now;
    order.otpReadyAt = now + otpDelayMs;
    order.receivedAt = null;
    saveDb(db);
    return sendJson(res, 200, { order: sanitizeOrder(order) });
  }

  // User Orders: Refresh Number (allocate fresh random number from same country, ready for Check OTP)
  const refreshNumMatch = pathname.match(/^\/api\/orders\/([^/]+)\/refresh-number$/);
  if (method === 'POST' && refreshNumMatch) {
    if (!currentUser) return sendJson(res, 401, { error: 'Authentication required' });
    const order = db.orders.find((o) => o.id === refreshNumMatch[1] && o.userId === currentUser.id);
    if (!order) return sendJson(res, 404, { error: 'Order not found' });
    if (Date.now() > order.expiresAt || order.status === 'cancelled' || order.status === 'expired') {
      return sendJson(res, 400, { error: 'This number session has expired.' });
    }
    const country = getCountry(order.countryIso);
    if (!country) return sendJson(res, 404, { error: 'Country not found' });

    let nextPhone = generateCountryPhone(country);
    let tries = 0;
    while (nextPhone.rawNumber === order.phoneNumber && tries < 5) {
      nextPhone = generateCountryPhone(country);
      tries++;
    }

    const now = Date.now();
    order.phoneNumber = nextPhone.rawNumber;
    order.formattedNumber = nextPhone.formattedNumber;
    order.status = 'ready';
    order.otpCode = null;
    order.smsBody = null;
    order.otpDelayMs = null;
    order.createdAt = now;
    order.checkStartedAt = null;
    order.otpReadyAt = null;
    order.receivedAt = null;
    saveDb(db);
    return sendJson(res, 200, { order: sanitizeOrder(order) });
  }

  // User Orders: Cancel before OTP arrives (refund)
  const cancelMatch = pathname.match(/^\/api\/orders\/([^/]+)\/cancel$/);
  if (method === 'POST' && cancelMatch) {
    if (!currentUser) return sendJson(res, 401, { error: 'Authentication required' });
    refreshOrdersState(db, currentUser.id);
    const order = db.orders.find((o) => o.id === cancelMatch[1] && o.userId === currentUser.id);
    if (!order) return sendJson(res, 404, { error: 'Order not found' });
    if (order.status !== 'ready' && order.status !== 'waiting') {
      return sendJson(res, 400, { error: 'Cannot cancel after OTP has been delivered or session ended.' });
    }
    order.status = 'cancelled';
    currentUser.balance = Number(currentUser.balance || 0) + Number(order.price || 0);
    saveDb(db);
    return sendJson(res, 200, { order: sanitizeOrder(order), user: sanitizeUser(currentUser) });
  }

  // ================= ADMIN ROUTES =================

  if (method === 'POST' && pathname === '/api/admin/login') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { error: 'Invalid request body' });
    }
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const adminUser = db.users.find((u) => u.email === email && u.role === 'admin');
    if (!adminUser || !verifyPassword(password, adminUser.salt, adminUser.passwordHash)) {
      return sendJson(res, 401, { error: 'Invalid admin credentials.' });
    }
    const newToken = createSession(adminUser);
    return sendJson(
      res,
      200,
      { token: newToken, user: sanitizeUser(adminUser) }
    );
  }

  if (pathname.startsWith('/api/admin/')) {
    if (!currentUser || currentUser.role !== 'admin') {
      return sendJson(res, 403, { error: 'Admin access required.' });
    }

    if (method === 'GET' && pathname === '/api/admin/overview') {
      refreshOrdersState(db);
      const totalUsers = db.users.filter((u) => u.role !== 'admin').length;
      const pendingTopups = db.topups.filter((t) => t.status === 'pending').length;
      const approvedRevenue = db.topups
        .filter((t) => t.status === 'approved')
        .reduce((acc, t) => acc + Number(t.amount || 0), 0);
      const totalOrders = db.orders.length;

      return sendJson(res, 200, {
        admin: sanitizeUser(currentUser),
        storageMode: getStorageMode(),
        settings: getPublicSettings(db),
        stats: { totalUsers, pendingTopups, approvedRevenue, totalOrders },
        users: db.users.filter((u) => u.role !== 'admin').map(sanitizeUser),
        topups: db.topups,
        orders: db.orders.slice(0, 60).map(sanitizeOrder)
      });
    }

    if (method === 'PUT' && pathname === '/api/admin/settings') {
      let body;
      try {
        body = await readJsonBody(req, 5 * 1024 * 1024);
      } catch (e) {
        return sendJson(res, 400, { error: e.message === 'PAYLOAD_TOO_LARGE' ? 'QR image is too large (max 3MB).' : 'Invalid JSON' });
      }

      const upiId = String(body.upiId ?? db.settings.upiId ?? '').trim();
      const payeeName = String(body.payeeName ?? db.settings.payeeName ?? 'OTPValt Services').trim();
      const minTopup = Math.max(500, Math.round(Number(body.minTopup ?? db.settings.minTopup ?? 500)));
      const paymentNote = String(body.paymentNote ?? db.settings.paymentNote ?? '').trim();
      const usdtBep20Address = String(body.usdtBep20Address ?? db.settings.usdtBep20Address ?? '').trim();
      const minCryptoUsd = Math.max(10, Math.round(Number(body.minCryptoUsd ?? db.settings.minCryptoUsd ?? 10)));
      const usdtInrRate = Math.max(50, Math.round(Number(body.usdtInrRate ?? db.settings.usdtInrRate ?? 85)));
      const cryptoNote = String(body.cryptoNote ?? db.settings.cryptoNote ?? '').trim();
      const autoApproveTopup = Boolean(body.autoApproveTopup);
      let qrImageData = db.settings.qrImageData || '';
      let usdtQrImageData = db.settings.usdtQrImageData || '';

      if (typeof body.qrImageData === 'string') {
        if (body.qrImageData === '') {
          qrImageData = '';
        } else if (body.qrImageData.startsWith('data:image/')) {
          qrImageData = body.qrImageData;
        } else {
          return sendJson(res, 400, { error: 'Invalid UPI QR image format. Upload PNG, JPG, SVG, or WebP.' });
        }
      }

      if (typeof body.usdtQrImageData === 'string') {
        if (body.usdtQrImageData === '') {
          usdtQrImageData = '';
        } else if (body.usdtQrImageData.startsWith('data:image/')) {
          usdtQrImageData = body.usdtQrImageData;
        } else {
          return sendJson(res, 400, { error: 'Invalid BEP20 QR image format. Upload PNG, JPG, SVG, or WebP.' });
        }
      }

      if (!upiId || !upiId.includes('@')) {
        return sendJson(res, 400, { error: 'Please enter a valid UPI ID (e.g. merchant@okaxis).' });
      }
      if (usdtBep20Address && !/^0x[a-fA-F0-9]{40}$/.test(usdtBep20Address)) {
        return sendJson(res, 400, { error: 'Please enter a valid BEP20 address starting with 0x (42 characters).' });
      }

      db.settings = {
        ...db.settings,
        upiId,
        payeeName: payeeName || 'OTPValt Services',
        minTopup,
        qrImageData,
        usdtBep20Address,
        usdtQrImageData,
        minCryptoUsd,
        usdtInrRate,
        autoApproveTopup,
        paymentNote,
        cryptoNote,
        updatedAt: Date.now()
      };
      saveDb(db);

      return sendJson(res, 200, { settings: getPublicSettings(db) });
    }

    const topupActionMatch = pathname.match(/^\/api\/admin\/topups\/([^/]+)\/action$/);
    if (method === 'POST' && topupActionMatch) {
      let body;
      try {
        body = await readJsonBody(req);
      } catch {
        return sendJson(res, 400, { error: 'Invalid request body' });
      }
      const action = body.action;
      const topup = db.topups.find((t) => t.id === topupActionMatch[1]);
      if (!topup) return sendJson(res, 404, { error: 'Top-up request not found' });
      if (topup.status !== 'pending') {
        return sendJson(res, 400, { error: `Top-up is already ${topup.status}.` });
      }

      if (action === 'approve') {
        topup.status = 'approved';
        topup.reviewedAt = Date.now();
        const targetUser = db.users.find((u) => u.id === topup.userId);
        if (targetUser) {
          targetUser.balance = Number(targetUser.balance || 0) + Number(topup.amount || 0);
        }
      } else if (action === 'reject') {
        topup.status = 'rejected';
        topup.reviewedAt = Date.now();
      } else {
        return sendJson(res, 400, { error: 'Action must be approve or reject' });
      }

      saveDb(db);
      return sendJson(res, 200, { topup });
    }

    const userBalMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/balance$/);
    if (method === 'POST' && userBalMatch) {
      let body;
      try {
        body = await readJsonBody(req);
      } catch {
        return sendJson(res, 400, { error: 'Invalid request body' });
      }
      const targetUser = db.users.find((u) => u.id === userBalMatch[1] && u.role !== 'admin');
      if (!targetUser) return sendJson(res, 404, { error: 'User not found' });

      const amount = Math.round(Number(body.amount));
      const mode = body.mode === 'set' ? 'set' : 'add';
      if (!Number.isFinite(amount)) {
        return sendJson(res, 400, { error: 'Invalid amount' });
      }

      if (mode === 'set') {
        targetUser.balance = Math.max(0, amount);
      } else {
        targetUser.balance = Math.max(0, Number(targetUser.balance || 0) + amount);
      }
      saveDb(db);
      return sendJson(res, 200, { user: sanitizeUser(targetUser) });
    }
  }

  return sendJson(res, 404, { error: 'API route not found' });
}

async function handleApiOnly(req, res) {
  try {
    const rawHost = (req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || 'localhost';
    const host = Array.isArray(rawHost) ? rawHost[0] : String(rawHost).split(',')[0].trim();
    let rawUrl = req.url || '/api/health';
    if (!rawUrl.startsWith('/')) rawUrl = '/' + rawUrl;
    const urlObj = new URL(rawUrl, `http://${host}`);

    if (urlObj.searchParams.has('__api')) {
      const apiPath = urlObj.searchParams.get('__api') || '';
      urlObj.searchParams.delete('__api');
      urlObj.pathname = `/api/${apiPath.replace(/^\/+/, '')}`;
    } else if (!urlObj.pathname.startsWith('/api/') && req.query && req.query.slug) {
      const slug = Array.isArray(req.query.slug) ? req.query.slug.join('/') : String(req.query.slug);
      urlObj.pathname = `/api/${slug.replace(/^\/+/, '')}`;
    }

    await handleApi(req, res, urlObj);
  } catch (err) {
    console.error('API error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: 'Internal server error', detail: err && err.message ? err.message : 'Unknown error' });
    }
  }
}

async function handleRequest(req, res) {
  try {
    const rawHost = (req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || 'localhost';
    const host = Array.isArray(rawHost) ? rawHost[0] : String(rawHost).split(',')[0].trim();
    const urlObj = new URL(req.url || '/', `http://${host}`);
    if (urlObj.pathname.startsWith('/api/')) {
      await handleApi(req, res, urlObj);
      return;
    }
    await serveStaticFile(req, res, urlObj.pathname);
  } catch (err) {
    console.error('Server error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: 'Internal server error', detail: err && err.message ? err.message : 'Unknown error' });
    }
  }
}

handleRequest.handleRequest = handleRequest;
handleRequest.handleApiOnly = handleApiOnly;
handleRequest.handleApi = handleApi;

module.exports = handleRequest;
