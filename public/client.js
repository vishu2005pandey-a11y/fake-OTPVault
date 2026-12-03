(function () {
  'use strict';

  const REGIONS = ['All', 'Asia', 'Europe', 'Americas', 'Middle East', 'Africa', 'Oceania'];

  const state = {
    user: null,
    token: localStorage.getItem('otpvalt_token') || '',
    settings: null,
    countries: [],
    orders: [],
    topups: [],
    activeView: 'landing', // 'landing' | 'dashboard'
    activeTab: 'numbers',  // 'numbers' | 'topup' | 'history'
    topupMethod: 'upi',    // 'upi' | 'crypto'
    authMode: 'login',     // 'login' | 'register'
    landingFilter: { q: '', region: 'All', service: 'WhatsApp' },
    dashFilter: { q: '', region: 'All', service: 'WhatsApp' },
    pollTimer: null,
    tickTimer: null,
    buyingIso: null
  };

  // ---------- Helpers ----------
  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatINR(val) {
    const n = Number(val || 0);
    return '₹' + n.toLocaleString('en-IN');
  }

  function getUsdtRate() {
    return Math.max(50, Number(state.settings?.usdtInrRate || 85));
  }

  function inrToUsdt(inrVal) {
    return (Number(inrVal || 0) / getUsdtRate()).toFixed(2);
  }

  function formatTime(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function showToast(msg, type = 'success') {
    const stack = $('toastStack');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3400);
  }

  async function copyText(text, label = 'Copied') {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label}: ${text}`);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast(`${label}: ${text}`);
    }
  }

  function playOtpChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(880, now + 0.08);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.29);
    } catch {
      // Ignore audio errors if blocked by browser autoplay policy
    }
  }

  async function api(url, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (state.token && !options.skipAuth) {
      headers['Authorization'] = `Bearer ${state.token}`;
    }
    const res = await fetch(url, {
      ...options,
      headers,
      credentials: 'same-origin'
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || 'Request failed');
      err.status = res.status;
      err.code = data.code;
      throw err;
    }
    return data;
  }

  function flagHtml(iso) {
    const code = String(iso || '').toLowerCase();
    const upper = String(iso || '').toUpperCase();
    return `<span class="flag-badge"><img class="flag-img" src="https://flagcdn.com/w40/${code}.png" alt="${upper}" loading="lazy" onerror="this.remove();this.parentNode.textContent='${upper}';" /></span>`;
  }

  function serviceIconSvg(service, size = 13) {
    if (service === 'Telegram') {
      return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm4.93 6.84-1.66 7.82c-.12.56-.45.7-.91.43l-2.52-1.86-1.22 1.17c-.13.13-.25.25-.51.25l.18-2.58 4.7-4.24c.2-.18-.05-.28-.31-.1l-5.8 3.65-2.5-.78c-.54-.17-.55-.54.11-.8l9.77-3.77c.45-.16.85.11.67.81Z"/></svg>`;
    }
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.04 2a10 10 0 0 0-8.56 15.16L2 22l4.98-1.44A10 10 0 1 0 12.04 2Zm5.84 14.12c-.25.7-1.45 1.34-2.01 1.42-.52.08-1.18.11-1.91-.12-.44-.14-1-.33-1.72-.64-3.03-1.31-5.01-4.38-5.16-4.58-.15-.2-1.23-1.64-1.23-3.13 0-1.49.78-2.22 1.06-2.52.28-.3.6-.38.8-.38h.58c.19 0 .44-.07.69.53.25.61.85 2.08.93 2.23.08.15.13.33.03.53-.1.2-.15.33-.3.5-.15.18-.32.4-.45.54-.15.15-.31.32-.13.62.18.3.8 1.32 1.72 2.14 1.18 1.05 2.17 1.38 2.48 1.53.3.15.48.13.66-.08.18-.2.76-.88.96-1.18.2-.3.4-.25.68-.15.28.1 1.77.84 2.07.99.3.15.5.22.58.35.08.13.08.73-.17 1.43Z"/></svg>`;
  }

  // ---------- Landing Live Simulation ----------
  const SIM_PRESETS = [
    { country: 'United Kingdom', service: 'WhatsApp', phone: '+44 7712 839401', otp: '482915', delay: 3200 },
    { country: 'India', service: 'Telegram', phone: '+91 98204 71639', otp: '58392', delay: 2600 },
    { country: 'United States', service: 'WhatsApp', phone: '+1 (415) 839-2041', otp: '618290', delay: 3400 },
    { country: 'UAE', service: 'Telegram', phone: '+971 50 482 1930', otp: '94107', delay: 2900 }
  ];
  let simIdx = 0;
  let simRunning = false;

  function runLandingSim() {
    if (simRunning) return;
    simRunning = true;
    simIdx = (simIdx + 1) % SIM_PRESETS.length;
    const item = SIM_PRESETS[simIdx];
    const btn = $('replaySimBtn');
    btn.disabled = true;

    $('simCycleLabel').textContent = `Session #OV-${Math.floor(1000 + Math.random() * 9000)}`;
    $('simCountryName').textContent = item.country;
    $('simServiceName').textContent = item.service;
    $('simPhoneDisplay').textContent = item.phone;
    $('simStatusBadge').className = 'status-badge status-waiting';
    $('simStatusBadge').textContent = 'Waiting for SMS...';
    $('simSenderLabel').textContent = `SMS from ${item.service}`;
    $('simTimerText').textContent = 'Routing...';
    $('simOtpDisplay').textContent = item.service === 'Telegram' ? '•••••' : '••• •••';
    $('simSmsBody').textContent = `Listening for incoming ${item.service} verification SMS...`;

    setTimeout(() => {
      $('simStatusBadge').className = 'status-badge status-received';
      $('simStatusBadge').textContent = `Delivered • ${(item.delay / 1000).toFixed(1)}s`;
      $('simTimerText').textContent = 'Just now';
      if (item.service === 'Telegram') {
        $('simOtpDisplay').textContent = item.otp;
        $('simSmsBody').textContent = `Login code: ${item.otp}. Do not give this code to anyone, even if they say they are from Telegram!`;
      } else {
        const hyph = `${item.otp.slice(0, 3)}-${item.otp.slice(3)}`;
        $('simOtpDisplay').textContent = `${item.otp.slice(0, 3)} ${item.otp.slice(3)}`;
        $('simSmsBody').textContent = `<#> Your WhatsApp code: ${hyph}. Don't share this code with others.`;
      }
      btn.disabled = false;
      simRunning = false;
    }, item.delay);
  }

  // ---------- Country Filtering & Rendering ----------
  function filterCountries(q, region) {
    const query = (q || '').trim().toLowerCase();
    const reg = (region || 'All').toLowerCase();
    return state.countries.filter((c) => {
      if (reg !== 'all' && c.region.toLowerCase() !== reg) return false;
      if (!query) return true;
      return (
        c.name.toLowerCase().includes(query) ||
        c.iso.toLowerCase().includes(query) ||
        c.dial.toLowerCase().includes(query)
      );
    });
  }

  function renderRegionPills(containerId, activeRegion, onSelect) {
    const el = $(containerId);
    el.innerHTML = REGIONS.map(
      (r) => `<button type="button" class="pill-btn ${r === activeRegion ? 'active' : ''}" data-region="${r}">${r}</button>`
    ).join('');
    el.querySelectorAll('.pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => onSelect(btn.dataset.region));
    });
  }

  function getPriceForService(c, service) {
    if (service === 'Telegram') return c.telegramPrice || Math.max(35, Math.round(c.price * 0.78));
    return c.whatsappPrice || c.price;
  }

  function renderCountryList(containerId, filterObj, mode) {
    const list = filterCountries(filterObj.q, filterObj.region);
    const svc = filterObj.service || 'WhatsApp';
    const el = $(containerId);
    if (mode === 'landing') {
      $('landingCoverageCount').textContent = `Showing ${list.length} of ${state.countries.length} countries (${svc})`;
    } else {
      $('dashCountryCount').textContent = `${list.length} countries • ${svc}`;
    }

    if (!list.length) {
      el.innerHTML = `<div style="padding:28px;text-align:center;color:var(--ink-muted);">No matching countries found. Try another name or dial code.</div>`;
      return;
    }

    const dashBtnClass = svc === 'Telegram' ? 'btn-telegram' : 'btn-emerald';

    el.innerHTML = list
      .map((c) => {
        const price = getPriceForService(c, svc);
        const usdt = inrToUsdt(price);
        return `
      <div class="country-row">
        <div class="country-main">
          ${flagHtml(c.iso)}
          <div style="min-width:0;">
            <div class="country-name">${escapeHtml(c.name)}</div>
            <div class="country-meta">
              <span class="mono">${escapeHtml(c.dial)}</span>
              <span>•</span>
              <span>${escapeHtml(svc)}</span>
              <span>•</span>
              <span>${c.stock} available</span>
            </div>
          </div>
        </div>
        <div class="country-price">
          <div>${formatINR(price)}</div>
          <div class="usdt-sub">${usdt} USDT</div>
        </div>
        <div>
          <button class="btn ${mode === 'dash' ? dashBtnClass : 'btn-outline'} btn-sm buy-country-btn" data-iso="${c.iso}" data-service="${svc}" ${state.buyingIso === c.iso ? 'disabled' : ''}>
            ${state.buyingIso === c.iso ? 'Allocating...' : mode === 'dash' ? 'Buy Number' : 'Get Number'}
          </button>
        </div>
      </div>`;
      })
      .join('');

    el.querySelectorAll('.buy-country-btn').forEach((btn) => {
      btn.addEventListener('click', () => handleCountryAction(btn.dataset.iso, btn.dataset.service));
    });
  }

  // ---------- Auth Modal & Session ----------
  function openAuthModal(mode = 'login') {
    state.authMode = mode;
    updateAuthModalUi();
    $('authError').classList.add('hidden');
    $('authModal').classList.remove('hidden');
  }

  function closeAuthModal() {
    $('authModal').classList.add('hidden');
  }

  function updateAuthModalUi() {
    const isReg = state.authMode === 'register';
    $('authTabLogin').classList.toggle('active', !isReg);
    $('authTabRegister').classList.toggle('active', isReg);
    $('authNameGroup').classList.toggle('hidden', !isReg);
    $('authNameInput').required = isReg;
    $('authSubmitBtn').textContent = isReg ? 'Create Account' : 'Log in';
    $('authModalTitle').textContent = isReg ? 'Create your OTPValt account' : 'Log in to OTPValt';
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    const errBox = $('authError');
    errBox.classList.add('hidden');

    const name = $('authNameInput').value.trim();
    const email = $('authEmailInput').value.trim();
    const password = $('authPasswordInput').value;

    const btn = $('authSubmitBtn');
    btn.disabled = true;

    try {
      const endpoint = state.authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload = state.authMode === 'register' ? { name, email, password } : { email, password };
      const data = await api(endpoint, { method: 'POST', body: JSON.stringify(payload), skipAuth: true });

      state.token = data.token;
      localStorage.setItem('otpvalt_token', data.token);
      state.user = data.user;

      closeAuthModal();
      showToast(state.authMode === 'register' ? 'Account created. Welcome to OTPValt!' : 'Logged in successfully');
      await loadUserWorkspace();
      switchView('dashboard');
    } catch (err) {
      errBox.textContent = err.message || 'Authentication failed';
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  }

  async function logout() {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    state.user = null;
    state.token = '';
    state.orders = [];
    state.topups = [];
    localStorage.removeItem('otpvalt_token');
    stopOrderPolling();
    syncHeaderUi();
    switchView('landing');
    showToast('Logged out');
  }

  // ---------- Views & Navigation ----------
  function syncHeaderUi() {
    const loggedIn = Boolean(state.user);
    $('navGuestActions').classList.toggle('hidden', loggedIn);
    $('navUserActions').classList.toggle('hidden', !loggedIn);
    $('landingNavLinks').classList.toggle('hidden', state.activeView === 'dashboard');

    if (loggedIn) {
      $('navBalanceVal').textContent = formatINR(state.user.balance);
      $('dashWalletBalance').textContent = formatINR(state.user.balance);
      if ($('dashWalletUsdt')) {
        $('dashWalletUsdt').textContent = `≈ ${inrToUsdt(state.user.balance)} USDT`;
      }
      $('navUserName').textContent = state.user.name.split(' ')[0];
      $('dashUserEmail').textContent = state.user.email;
    }
  }

  function switchView(view) {
    if (view === 'dashboard' && !state.user) {
      openAuthModal('login');
      return;
    }
    state.activeView = view;
    $('landingView').classList.toggle('hidden', view !== 'landing');
    $('dashboardView').classList.toggle('hidden', view !== 'dashboard');
    syncHeaderUi();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    $('tabNumbers').classList.toggle('hidden', tab !== 'numbers');
    $('tabTopup').classList.toggle('hidden', tab !== 'topup');
    $('tabHistory').classList.toggle('hidden', tab !== 'history');

    if (tab === 'topup') {
      loadPaymentConfig().then(() => renderPaymentBox());
      loadTopups();
    } else if (tab === 'history') {
      loadOrders();
    }
  }

  // ---------- Orders & Live 2-5s OTP Flow ----------
  async function handleCountryAction(iso, serviceOverride) {
    if (!state.user) {
      openAuthModal('register');
      showToast('Create an account or log in to purchase numbers', 'error');
      return;
    }
    const country = state.countries.find((c) => c.iso === iso);
    if (!country) return;

    const service = serviceOverride || state.dashFilter.service || 'WhatsApp';
    const price = getPriceForService(country, service);

    if (Number(state.user.balance || 0) < price) {
      showToast(`Balance ₹${state.user.balance} is below ₹${price}. Please top up (min ₹500).`, 'error');
      switchView('dashboard');
      switchTab('topup');
      return;
    }

    state.buyingIso = iso;
    renderCountryList('dashCountryList', state.dashFilter, 'dash');

    try {
      const data = await api('/api/orders', {
        method: 'POST',
        body: JSON.stringify({ countryIso: iso, service })
      });
      state.user = data.user;
      state.orders = [data.order, ...state.orders];
      syncHeaderUi();
      renderActiveOrders();
      renderOrderHistory();
      showToast(`${country.name} ${service} number ready! Enter it in ${service} and click Check OTP.`);
      if (window.innerWidth <= 900) {
        $('activeOrdersContainer').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    } catch (err) {
      if (err.code === 'INSUFFICIENT_BALANCE') {
        showToast(err.message, 'error');
        switchTab('topup');
      } else {
        showToast(err.message || 'Could not purchase number', 'error');
      }
    } finally {
      state.buyingIso = null;
      renderCountryList('dashCountryList', state.dashFilter, 'dash');
    }
  }

  async function loadOrders() {
    if (!state.user) return;
    try {
      const prevWaitingIds = new Set(state.orders.filter((o) => o.status === 'waiting').map((o) => o.id));
      const data = await api('/api/orders');
      state.orders = data.orders || [];
      if (typeof data.balance === 'number') {
        state.user.balance = data.balance;
        syncHeaderUi();
      }

      // Check if any waiting order just received its OTP
      const arrivedOrder = state.orders.find((o) => prevWaitingIds.has(o.id) && o.status === 'received');
      if (arrivedOrder) {
        playOtpChime();
        showToast(`${arrivedOrder.service || 'WhatsApp'} OTP received!`);
      }

      renderActiveOrders();
      renderOrderHistory();

      const hasWaiting = state.orders.some((o) => o.status === 'waiting');
      if (hasWaiting) {
        startOrderPolling();
      } else {
        stopOrderPolling();
      }
    } catch {
      // silent
    }
  }

  function startOrderPolling() {
    if (!state.pollTimer) {
      state.pollTimer = setInterval(loadOrders, 650);
    }
    if (!state.tickTimer) {
      state.tickTimer = setInterval(updateWaitingProgressBars, 120);
    }
  }

  function stopOrderPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
    if (state.tickTimer) {
      clearInterval(state.tickTimer);
      state.tickTimer = null;
    }
  }

  function updateWaitingProgressBars() {
    const now = Date.now();
    document.querySelectorAll('[data-order-progress]').forEach((el) => {
      const start = Number(el.dataset.start);
      const ready = Number(el.dataset.ready);
      const total = Math.max(1000, ready - start);
      const pct = Math.min(96, Math.max(8, ((now - start) / total) * 100));
      el.style.width = `${pct.toFixed(1)}%`;
    });
  }

  async function checkOtp(orderId) {
    try {
      await api(`/api/orders/${orderId}/check-otp`, { method: 'POST' });
      await loadOrders();
      startOrderPolling();
      showToast('Checking SMS gateway — OTP arriving in 3–5s...');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function refreshOtp(orderId) {
    try {
      await api(`/api/orders/${orderId}/refresh-otp`, { method: 'POST' });
      await loadOrders();
      startOrderPolling();
      showToast('Refreshing OTP (new code arriving in 3–5s)...');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function refreshNumber(orderId) {
    try {
      const data = await api(`/api/orders/${orderId}/refresh-number`, { method: 'POST' });
      await loadOrders();
      showToast(`New number ready: ${data.order.formattedNumber} — click Check OTP when ready`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function cancelOrder(orderId) {
    try {
      const data = await api(`/api/orders/${orderId}/cancel`, { method: 'POST' });
      if (data.user) state.user = data.user;
      await loadOrders();
      syncHeaderUi();
      showToast('Order cancelled and refunded to wallet');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderActiveOrders() {
    const container = $('activeOrdersContainer');
    const active = state.orders.filter((o) => o.status !== 'cancelled').slice(0, 5);
    const readyCount = active.filter((o) => o.status === 'ready').length;
    const waitingCount = active.filter((o) => o.status === 'waiting').length;
    const receivedCount = active.filter((o) => o.status === 'received').length;

    $('inboxActiveCount').textContent =
      waitingCount > 0
        ? `${waitingCount} checking`
        : readyCount > 0
        ? `${readyCount} ready`
        : `${receivedCount} delivered`;

    if (!active.length) {
      container.innerHTML = `
        <div style="text-align:center;padding:28px 12px;color:var(--ink-muted);">
          <div style="font-weight:600;color:var(--ink);margin-bottom:4px;">No active number</div>
          <div style="font-size:13px;">Select WhatsApp or Telegram, pick any country on the left, and click <strong>Buy Number</strong>.</div>
        </div>`;
      return;
    }

    container.innerHTML = active
      .map((o) => {
        const isReady = o.status === 'ready';
        const isWaiting = o.status === 'waiting';
        const isReceived = o.status === 'received';
        const svc = o.service === 'Telegram' ? 'Telegram' : 'WhatsApp';
        const svcClass = svc === 'Telegram' ? 'telegram' : 'whatsapp';
        const checkBtnClass = svc === 'Telegram' ? 'btn-telegram' : 'btn-emerald';
        const otpFormatted = o.otpCode
          ? svc === 'WhatsApp' && o.otpCode.length === 6
            ? `${o.otpCode.slice(0, 3)} ${o.otpCode.slice(3)}`
            : o.otpCode
          : '';

        return `
        <div class="active-order-card ${escapeHtml(o.status)}">
          <div class="order-top">
            <div>
              <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
                ${flagHtml(o.countryIso)}
                <strong style="font-size:13.5px;">${escapeHtml(o.countryName)}</strong>
                <span class="svc-badge svc-badge-${svcClass}">${serviceIconSvg(svc, 12)} ${svc}</span>
              </div>
              <div class="phone-display">
                <span class="phone-num">${escapeHtml(o.formattedNumber)}</span>
                <div class="action-row-inline">
                  <button class="btn btn-outline btn-sm copy-phone-btn" data-val="${escapeHtml(o.phoneNumber)}">Copy</button>
                  <button class="btn btn-outline btn-sm refresh-num-btn" data-id="${o.id}" title="Get a fresh random number from ${escapeHtml(o.countryName)}">↻ Refresh Number</button>
                </div>
              </div>
            </div>
            <span class="status-badge status-${escapeHtml(o.status)}">
              ${isReady ? 'Ready • Trigger Check' : isWaiting ? 'Checking OTP (3–5s)...' : isReceived ? `Delivered • ${o.latencySec}s` : escapeHtml(o.status)}
            </span>
          </div>

          ${
            isReady
              ? `
            <div class="ready-check-box">
              <div style="font-size:12.5px;color:var(--ink-secondary);margin-bottom:10px;">
                Copy this number into <strong>${svc}</strong> to request verification SMS, then click <strong>Check OTP</strong> below.
              </div>
              <div class="action-row-inline">
                <button class="btn ${checkBtnClass} check-otp-btn" data-id="${o.id}">Check OTP</button>
                <button class="btn btn-danger-outline btn-sm cancel-order-btn" data-id="${o.id}">Cancel &amp; Refund</button>
              </div>
            </div>`
              : ''
          }

          ${
            isWaiting
              ? `
            <div class="progress-track">
              <div class="progress-bar" data-order-progress="1" data-start="${o.checkStartedAt || o.createdAt}" data-ready="${o.otpReadyAt}" style="width:18%;"></div>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12px;color:var(--ink-muted);flex-wrap:wrap;">
              <span>Checking ${svc} SMS gateway (3–5s)...</span>
              <div class="action-row-inline">
                <button class="btn btn-danger-outline btn-sm cancel-order-btn" data-id="${o.id}">Cancel &amp; Refund</button>
              </div>
            </div>`
              : ''
          }

          ${
            isReceived && o.otpCode
              ? `
            <div class="otp-reveal-box">
              <div class="otp-code-row">
                <div>
                  <div style="font-size:11.5px;font-weight:600;color:var(--emerald);text-transform:uppercase;letter-spacing:0.04em;">${svc} Verification Code (click to copy)</div>
                  <div class="otp-digits clickable-otp" data-val="${escapeHtml(o.otpCode)}" title="Click to copy OTP">${escapeHtml(otpFormatted)}</div>
                </div>
                <div class="action-row-inline">
                  <button class="btn btn-emerald btn-sm copy-otp-btn" data-val="${escapeHtml(o.otpCode)}">Copy OTP</button>
                  <button class="btn btn-outline btn-sm refresh-otp-btn" data-id="${o.id}">↻ Refresh OTP</button>
                </div>
              </div>
              <div class="sms-preview">${escapeHtml(o.smsBody)}</div>
            </div>`
              : ''
          }
        </div>`;
      })
      .join('');

    container.querySelectorAll('.copy-phone-btn').forEach((b) => {
      b.addEventListener('click', () => copyText(b.dataset.val, 'Number copied'));
    });
    container.querySelectorAll('.check-otp-btn').forEach((b) => {
      b.addEventListener('click', () => checkOtp(b.dataset.id));
    });
    container.querySelectorAll('.copy-otp-btn, .clickable-otp').forEach((b) => {
      b.addEventListener('click', () => copyText(b.dataset.val, 'OTP copied'));
    });
    container.querySelectorAll('.refresh-otp-btn').forEach((b) => {
      b.addEventListener('click', () => refreshOtp(b.dataset.id));
    });
    container.querySelectorAll('.refresh-num-btn').forEach((b) => {
      b.addEventListener('click', () => refreshNumber(b.dataset.id));
    });
    container.querySelectorAll('.cancel-order-btn').forEach((b) => {
      b.addEventListener('click', () => cancelOrder(b.dataset.id));
    });
  }

  function renderOrderHistory() {
    const tbody = $('orderHistoryBody');
    if (!state.orders.length) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--ink-muted);">No numbers purchased yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = state.orders
      .map((o) => {
        const svc = o.service === 'Telegram' ? 'Telegram' : 'WhatsApp';
        const svcClass = svc === 'Telegram' ? 'telegram' : 'whatsapp';
        return `
      <tr>
        <td><span class="svc-badge svc-badge-${svcClass}">${serviceIconSvg(svc, 12)} ${svc}</span></td>
        <td>
          <div style="display:flex;align-items:center;gap:8px;">
            ${flagHtml(o.countryIso)}
            <span>${escapeHtml(o.countryName)}</span>
          </div>
        </td>
        <td class="mono" style="font-weight:600;">${escapeHtml(o.formattedNumber)}</td>
        <td class="mono" style="font-weight:700;color:var(--ink);">${o.otpCode ? escapeHtml(o.otpCode) : '—'}</td>
        <td class="mono">${o.latencySec ? `${o.latencySec}s` : '—'}</td>
        <td class="mono">
          <div>${formatINR(o.price)}</div>
          <div class="usdt-sub">${inrToUsdt(o.price)} USDT</div>
        </td>
        <td><span class="status-badge status-${escapeHtml(o.status)}">${escapeHtml(o.status)}</span></td>
        <td style="color:var(--ink-muted);">${formatTime(o.createdAt)}</td>
      </tr>`;
      })
      .join('');
  }

  // ---------- Payment Config & Top-Ups (UPI + Crypto USDT BEP20) ----------
  async function loadPaymentConfig() {
    try {
      const data = await api('/api/payment-config');
      state.settings = data.settings;
      const minUpi = Math.max(500, Number(state.settings.minTopup || 500));
      const minCrypto = Math.max(10, Number(state.settings.minCryptoUsd || 10));
      $('dashMinTopupHint').textContent = formatINR(minUpi);
      if ($('dashMinCryptoHint')) {
        $('dashMinCryptoHint').textContent = `$${minCrypto} USDT`;
      }
      if (state.activeTab === 'topup') {
        updateTopupAmountHint();
        renderAmountChips();
        renderPaymentBox();
      }
      syncHeaderUi();
      renderCountryList('landingCountryList', state.landingFilter, 'landing');
      if (state.user) renderCountryList('dashCountryList', state.dashFilter, 'dash');
    } catch {
      // ignore
    }
  }

  function renderAmountChips() {
    const wrap = $('amountChips');
    const isCrypto = state.topupMethod === 'crypto';
    const minVal = isCrypto
      ? Math.max(10, Number(state.settings?.minCryptoUsd || 10))
      : Math.max(500, Number(state.settings?.minTopup || 500));
    const chips = isCrypto ? [minVal, 25, 50, 100] : [minVal, 1000, 2500, 5000];
    const current = $('topupAmountInput').value;

    wrap.innerHTML = chips
      .map(
        (v) =>
          `<button type="button" class="chip-btn ${String(v) === String(current) ? 'active' : ''}" data-amt="${v}">${
            isCrypto ? `$${v}` : formatINR(v)
          }</button>`
      )
      .join('');

    wrap.querySelectorAll('.chip-btn').forEach((chip) => {
      chip.addEventListener('click', () => {
        wrap.querySelectorAll('.chip-btn').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        $('topupAmountInput').value = chip.dataset.amt;
        updateTopupAmountHint();
        renderPaymentBox();
      });
    });
  }

  function updateTopupAmountHint() {
    const isCrypto = state.topupMethod === 'crypto';
    if (isCrypto) {
      const minUsd = Math.max(10, Number(state.settings?.minCryptoUsd || 10));
      const usd = Number($('topupAmountInput').value || 0);
      const inrEq = Math.round(Math.max(0, usd) * getUsdtRate());
      $('topupMinHint').textContent = `Minimum $${minUsd} USDT. Wallet credit: ${formatINR(inrEq)} (1 USDT = ₹${getUsdtRate()}).`;
    } else {
      const minUpi = Math.max(500, Number(state.settings?.minTopup || 500));
      const inr = Number($('topupAmountInput').value || 0);
      $('topupMinHint').textContent = `Minimum deposit is ${formatINR(minUpi)} (≈ ${inrToUsdt(inr)} USDT).`;
    }
  }

  function switchTopupMethod(method) {
    state.topupMethod = method === 'crypto' ? 'crypto' : 'upi';
    const isCrypto = state.topupMethod === 'crypto';

    if ($('topupMethodSwitch')) {
      $('topupMethodSwitch').querySelectorAll('.service-btn').forEach((btn) => {
        btn.classList.remove('active-whatsapp', 'active-telegram');
        if (btn.dataset.method === state.topupMethod) {
          btn.classList.add(isCrypto ? 'active-telegram' : 'active-whatsapp');
        }
      });
    }

    $('topupAlert').classList.add('hidden');
    if (isCrypto) {
      const minUsd = Math.max(10, Number(state.settings?.minCryptoUsd || 10));
      $('payBoxTitle').textContent = 'Pay via USDT (BEP20)';
      $('payBoxBadge').textContent = 'BNB Smart Chain • BEP20';
      $('payBoxBadge').className = 'svc-badge svc-badge-telegram';
      $('topupFormTitle').textContent = 'Submit Crypto Top-Up';
      $('topupMinLabel').textContent = `Min $${minUsd} USDT`;
      $('topupAmountLabel').textContent = 'Select or Enter Amount (USDT)';
      $('topupAmountInput').min = String(minUsd);
      $('topupAmountInput').step = '1';
      $('topupAmountInput').value = String(minUsd);
      $('topupRefLabel').textContent = 'BEP20 Transaction Hash (TxID / TxHash)';
      $('topupUtrInput').placeholder = 'e.g. 0x9f2a8c4e...';
      $('topupUtrInput').minLength = 10;
      $('topupRefHint').textContent = 'Paste the BSC / BEP20 TxHash after sending USDT to the address.';
      $('copyUpiBtn').textContent = 'Copy Address';
    } else {
      const minUpi = Math.max(500, Number(state.settings?.minTopup || 500));
      $('payBoxTitle').textContent = 'Pay via UPI QR Code';
      $('payBoxBadge').textContent = 'Verified Merchant';
      $('payBoxBadge').className = 'status-badge status-received';
      $('topupFormTitle').textContent = 'Submit UPI Top-Up';
      $('topupMinLabel').textContent = `Min ${formatINR(minUpi)}`;
      $('topupAmountLabel').textContent = 'Select or Enter Amount (INR)';
      $('topupAmountInput').min = String(minUpi);
      $('topupAmountInput').step = '1';
      $('topupAmountInput').value = String(minUpi);
      $('topupRefLabel').textContent = 'UPI UTR / Transaction Reference ID';
      $('topupUtrInput').placeholder = 'e.g. 432918472615';
      $('topupUtrInput').minLength = 6;
      $('topupRefHint').textContent = 'Enter the 12-digit UTR number from your GPay, PhonePe, Paytm or UPI app.';
      $('copyUpiBtn').textContent = 'Copy UPI';
    }

    renderAmountChips();
    updateTopupAmountHint();
    renderPaymentBox();
  }

  function renderPaymentBox() {
    const s = state.settings;
    if (!s) return;
    const isCrypto = state.topupMethod === 'crypto';
    const qrFrame = $('userQrFrame');

    if (isCrypto) {
      $('userPayeeName').textContent = 'Network: BNB Smart Chain (BEP20)';
      $('userUpiIdText').textContent = s.usdtBep20Address || 'Not configured yet';
      $('userPaymentNote').textContent = s.cryptoNote || '';
      if (s.usdtQrImageData) {
        qrFrame.innerHTML = `<img src="${s.usdtQrImageData}" alt="USDT BEP20 QR Code" />`;
      } else if (s.usdtBep20Address && window.OTPValtQR) {
        qrFrame.innerHTML = window.OTPValtQR.renderQrSvg(s.usdtBep20Address, 200);
      } else {
        qrFrame.innerHTML = `<span style="color:var(--ink-muted);font-size:12px;">BEP20 address not configured</span>`;
      }
      return;
    }

    $('userPayeeName').textContent = s.payeeName || 'OTPValt Services';
    $('userUpiIdText').textContent = s.upiId || 'Not configured yet';
    $('userPaymentNote').textContent = s.paymentNote || '';

    if (s.qrImageData) {
      qrFrame.innerHTML = `<img src="${s.qrImageData}" alt="Admin UPI QR Code" />`;
    } else if (s.upiId && window.OTPValtQR) {
      const amt = Math.max(s.minTopup || 500, Number($('topupAmountInput').value || 500));
      const upiUri = `upi://pay?pa=${encodeURIComponent(s.upiId)}&pn=${encodeURIComponent(s.payeeName || 'OTPValt')}&am=${amt}&cu=INR`;
      qrFrame.innerHTML = window.OTPValtQR.renderQrSvg(upiUri, 200);
    } else {
      qrFrame.innerHTML = `<span style="color:var(--ink-muted);font-size:12px;">UPI QR not configured</span>`;
    }
  }

  async function loadTopups() {
    if (!state.user) return;
    try {
      const data = await api('/api/topups');
      state.topups = data.topups || [];
      renderTopups();
    } catch {
      // ignore
    }
  }

  function renderTopups() {
    const tbody = $('topupHistoryBody');
    if (!state.topups.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--ink-muted);">No top-up transactions yet.</td></tr>`;
      return;
    }
    tbody.innerHTML = state.topups
      .map((t) => {
        const isCrypto = t.method === 'crypto';
        const amtDisplay = isCrypto
          ? `$${t.amountUsd} USDT (${formatINR(t.amount)})`
          : `${formatINR(t.amount)}${t.amountUsd ? ` (${t.amountUsd} USDT)` : ''}`;
        const dest = String(t.upiIdUsed || '—');
        const shortDest = dest.length > 22 ? `${dest.slice(0, 10)}...${dest.slice(-6)}` : dest;
        return `
      <tr>
        <td style="color:var(--ink-muted);">${formatTime(t.createdAt)}</td>
        <td><span class="svc-badge ${isCrypto ? 'svc-badge-telegram' : 'svc-badge-whatsapp'}">${isCrypto ? 'USDT BEP20' : 'UPI'}</span></td>
        <td class="mono" style="font-weight:600;">${escapeHtml(amtDisplay)}</td>
        <td class="mono">${escapeHtml(t.utr)}</td>
        <td class="mono" style="color:var(--ink-secondary);" title="${escapeHtml(dest)}">${escapeHtml(shortDest)}</td>
        <td><span class="status-badge status-${escapeHtml(t.status)}">${escapeHtml(t.status)}</span></td>
      </tr>`;
      })
      .join('');
  }

  async function handleTopupSubmit(e) {
    e.preventDefault();
    const alertBox = $('topupAlert');
    alertBox.classList.add('hidden');

    const isCrypto = state.topupMethod === 'crypto';
    const val = Number($('topupAmountInput').value);
    const ref = $('topupUtrInput').value.trim();

    if (isCrypto) {
      const minUsd = Math.max(10, Number(state.settings?.minCryptoUsd || 10));
      if (!Number.isFinite(val) || val < minUsd) {
        alertBox.className = 'alert alert-error';
        alertBox.textContent = `Minimum crypto top-up is $${minUsd} USDT.`;
        alertBox.classList.remove('hidden');
        return;
      }
    } else {
      const minUpi = Math.max(500, Number(state.settings?.minTopup || 500));
      if (!Number.isFinite(val) || val < minUpi) {
        alertBox.className = 'alert alert-error';
        alertBox.textContent = `Minimum UPI top-up amount is ${formatINR(minUpi)}.`;
        alertBox.classList.remove('hidden');
        return;
      }
    }

    const btn = $('submitTopupBtn');
    btn.disabled = true;

    try {
      const payload = isCrypto
        ? { method: 'crypto', amountUsd: val, txHash: ref }
        : { method: 'upi', amount: val, utr: ref };

      const data = await api('/api/topups', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      state.user = data.user;
      syncHeaderUi();
      $('topupUtrInput').value = '';
      await loadTopups();

      alertBox.className = 'alert alert-success';
      alertBox.textContent =
        data.topup.status === 'approved'
          ? `Top-up of ${formatINR(data.topup.amount)} approved and credited to your wallet!`
          : `Top-up of ${isCrypto ? `$${data.topup.amountUsd} USDT (${formatINR(data.topup.amount)})` : formatINR(data.topup.amount)} submitted. Pending Admin verification.`;
      alertBox.classList.remove('hidden');
      showToast(data.topup.status === 'approved' ? 'Wallet credited!' : 'Top-up submitted for verification');
    } catch (err) {
      alertBox.className = 'alert alert-error';
      alertBox.textContent = err.message || 'Top-up submission failed';
      alertBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- Workspace Loader ----------
  async function loadUserWorkspace() {
    await Promise.all([loadPaymentConfig(), loadOrders(), loadTopups()]);
    renderCountryList('dashCountryList', state.dashFilter, 'dash');
    renderPaymentBox();
  }

  async function init() {
    // Load countries
    try {
      const cData = await api('/api/countries');
      state.countries = cData.countries || [];
    } catch (err) {
      console.error('Failed to load countries:', err);
      state.countries = [];
    }

    function onLandingRegion(r) {
      state.landingFilter.region = r;
      renderRegionPills('landingRegionPills', r, onLandingRegion);
      renderCountryList('landingCountryList', state.landingFilter, 'landing');
    }

    function onDashRegion(r) {
      state.dashFilter.region = r;
      renderRegionPills('dashRegionPills', r, onDashRegion);
      renderCountryList('dashCountryList', state.dashFilter, 'dash');
    }

    renderRegionPills('landingRegionPills', state.landingFilter.region, onLandingRegion);
    renderRegionPills('dashRegionPills', state.dashFilter.region, onDashRegion);

    renderCountryList('landingCountryList', state.landingFilter, 'landing');

    // Check existing session
    try {
      const me = await api('/api/auth/me');
      state.settings = me.settings;
      if (me.user && me.user.role !== 'admin') {
        state.user = me.user;
        await loadUserWorkspace();
        switchView('dashboard');
      } else {
        state.user = null;
        if (state.token) {
          state.token = '';
          localStorage.removeItem('otpvalt_token');
        }
      }
    } catch {
      // guest
    }
    syncHeaderUi();

    // Wire events
    $('openLoginBtn').addEventListener('click', () => openAuthModal('login'));
    $('openRegisterBtn').addEventListener('click', () => openAuthModal('register'));
    $('heroStartBtn').addEventListener('click', () => {
      if (state.user) switchView('dashboard');
      else openAuthModal('register');
    });
    $('bottomCtaBtn').addEventListener('click', () => {
      if (state.user) switchView('dashboard');
      else openAuthModal('register');
    });
    $('brandHomeBtn').addEventListener('click', () => switchView('landing'));
    $('navOverviewBtn').addEventListener('click', () => switchView('landing'));
    $('navDashboardBtn').addEventListener('click', () => switchView('dashboard'));
    $('navWalletBtn').addEventListener('click', () => {
      switchView('dashboard');
      switchTab('topup');
    });
    $('quickTopupBtn').addEventListener('click', () => switchTab('topup'));
    $('logoutBtn').addEventListener('click', logout);

    $('closeAuthModalBtn').addEventListener('click', closeAuthModal);
    $('authModal').addEventListener('click', (e) => {
      if (e.target === $('authModal')) closeAuthModal();
    });
    $('authTabLogin').addEventListener('click', () => {
      state.authMode = 'login';
      updateAuthModalUi();
    });
    $('authTabRegister').addEventListener('click', () => {
      state.authMode = 'register';
      updateAuthModalUi();
    });
    $('authForm').addEventListener('submit', handleAuthSubmit);

    function wireServiceSwitch(containerId, filterObj, listId, mode) {
      const wrap = $(containerId);
      if (!wrap) return;
      wrap.querySelectorAll('.service-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const svc = btn.dataset.service;
          filterObj.service = svc;
          wrap.querySelectorAll('.service-btn').forEach((b) => {
            b.classList.remove('active-whatsapp', 'active-telegram');
            if (b.dataset.service === svc) {
              b.classList.add(svc === 'Telegram' ? 'active-telegram' : 'active-whatsapp');
            }
          });
          renderCountryList(listId, filterObj, mode);
        });
      });
    }

    wireServiceSwitch('landingServiceSwitch', state.landingFilter, 'landingCountryList', 'landing');
    wireServiceSwitch('dashServiceSwitch', state.dashFilter, 'dashCountryList', 'dash');

    $('landingSearchInput').addEventListener('input', (e) => {
      state.landingFilter.q = e.target.value;
      renderCountryList('landingCountryList', state.landingFilter, 'landing');
    });

    $('dashSearchInput').addEventListener('input', (e) => {
      state.dashFilter.q = e.target.value;
      renderCountryList('dashCountryList', state.dashFilter, 'dash');
    });

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    if ($('topupMethodSwitch')) {
      $('topupMethodSwitch').querySelectorAll('.service-btn').forEach((btn) => {
        btn.addEventListener('click', () => switchTopupMethod(btn.dataset.method));
      });
    }

    $('topupAmountInput').addEventListener('input', () => {
      $('amountChips').querySelectorAll('.chip-btn').forEach((c) => {
        c.classList.toggle('active', c.dataset.amt === $('topupAmountInput').value);
      });
      updateTopupAmountHint();
      renderPaymentBox();
    });

    $('copyUpiBtn').addEventListener('click', () => {
      if (state.topupMethod === 'crypto') {
        if (state.settings?.usdtBep20Address) copyText(state.settings.usdtBep20Address, 'BEP20 Address copied');
      } else {
        if (state.settings?.upiId) copyText(state.settings.upiId, 'UPI ID copied');
      }
    });

    switchTopupMethod('upi');

    $('topupForm').addEventListener('submit', handleTopupSubmit);
    $('refreshTopupsBtn').addEventListener('click', loadTopups);
    $('refreshHistoryBtn').addEventListener('click', loadOrders);
    $('replaySimBtn').addEventListener('click', runLandingSim);
  }

  init();
})();
