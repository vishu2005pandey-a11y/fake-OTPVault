(function () {
  'use strict';

  const state = {
    token: localStorage.getItem('otpvalt_admin_token') || '',
    settings: null,
    pendingQrImageData: '',
    pendingUsdtQrImageData: '',
    previewMode: 'upi'
  };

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
    return '₹' + Number(val || 0).toLocaleString('en-IN');
  }

  function formatTime(ts) {
    if (!ts) return '—';
    return new Date(ts).toLocaleString('en-IN', {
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
    setTimeout(() => el.remove(), 3400);
  }

  async function api(url, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (state.token) {
      headers['Authorization'] = `Bearer ${state.token}`;
    }
    const res = await fetch(url, { ...options, headers, credentials: 'same-origin' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || 'Request failed');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function showAdminWorkspace(show) {
    $('adminLoginView').classList.toggle('hidden', show);
    $('adminWorkspace').classList.toggle('hidden', !show);
    $('adminLogoutBtn').classList.toggle('hidden', !show);
  }

  function renderPreview() {
    const frame = $('adminPreviewQrFrame');
    if (state.previewMode === 'crypto') {
      const addr = $('setBep20Address').value.trim();
      const minUsd = Math.max(10, Number($('setMinCryptoUsd').value || 10));
      const note = $('setCryptoNote').value.trim();
      const qrData = state.pendingUsdtQrImageData;

      $('adminPreviewPayee').textContent = 'BNB Smart Chain (BEP20)';
      $('adminPreviewUpi').textContent = addr || '—';
      $('adminPreviewMin').textContent = `Min $${minUsd}`;
      $('adminPreviewNote').textContent = note;

      if (qrData) {
        frame.innerHTML = `<img src="${qrData}" alt="BEP20 QR Preview" />`;
      } else if (addr && window.OTPValtQR) {
        frame.innerHTML = window.OTPValtQR.renderQrSvg(addr, 200);
      } else {
        frame.innerHTML = `<span style="color:var(--ink-muted);font-size:12px;">Enter BEP20 address or upload QR</span>`;
      }
      return;
    }

    const upiId = $('setUpiId').value.trim();
    const payeeName = $('setPayeeName').value.trim() || 'OTPValt Services';
    const minTopup = Math.max(500, Number($('setMinTopup').value || 500));
    const note = $('setPaymentNote').value.trim();
    const qrData = state.pendingQrImageData;

    $('adminPreviewPayee').textContent = payeeName;
    $('adminPreviewUpi').textContent = upiId || '—';
    $('adminPreviewMin').textContent = `Min ${formatINR(minTopup)}`;
    $('adminPreviewNote').textContent = note;

    if (qrData) {
      frame.innerHTML = `<img src="${qrData}" alt="Custom QR Preview" />`;
    } else if (upiId && window.OTPValtQR) {
      const uri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(payeeName)}&am=${minTopup}&cu=INR`;
      frame.innerHTML = window.OTPValtQR.renderQrSvg(uri, 200);
    } else {
      frame.innerHTML = `<span style="color:var(--ink-muted);font-size:12px;">Enter UPI ID or upload QR</span>`;
    }
  }

  async function loadOverview() {
    const data = await api('/api/admin/overview');
    state.settings = data.settings;
    state.pendingQrImageData = data.settings.qrImageData || '';
    state.pendingUsdtQrImageData = data.settings.usdtQrImageData || '';

    if ($('storageModeNotice')) {
      $('storageModeNotice').classList.toggle('hidden', data.storageMode !== 'ephemeral');
    }

    // KPIs
    $('kpiUsers').textContent = String(data.stats.totalUsers);
    $('kpiPending').textContent = String(data.stats.pendingTopups);
    $('kpiRevenue').textContent = formatINR(data.stats.approvedRevenue);
    $('kpiOrders').textContent = String(data.stats.totalOrders);

    // Settings Form
    $('setUpiId').value = data.settings.upiId || '';
    $('setPayeeName').value = data.settings.payeeName || '';
    $('setMinTopup').value = String(data.settings.minTopup || 500);
    $('setPaymentNote').value = data.settings.paymentNote || '';
    $('setBep20Address').value = data.settings.usdtBep20Address || '';
    $('setMinCryptoUsd').value = String(data.settings.minCryptoUsd || 10);
    $('setUsdtInrRate').value = String(data.settings.usdtInrRate || 85);
    $('setCryptoNote').value = data.settings.cryptoNote || '';
    $('setAutoApprove').checked = Boolean(data.settings.autoApproveTopup);
    renderPreview();

    // Topups Table
    const tBody = $('adminTopupsBody');
    if (!data.topups.length) {
      tBody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--ink-muted);">No top-up requests yet.</td></tr>`;
    } else {
      tBody.innerHTML = data.topups
        .map((t) => {
          const isCrypto = t.method === 'crypto';
          const amtText = isCrypto
            ? `$${t.amountUsd} USDT (${formatINR(t.amount)})`
            : `${formatINR(t.amount)}${t.amountUsd ? ` (${t.amountUsd} USDT)` : ''}`;
          return `
        <tr>
          <td style="color:var(--ink-muted);">${formatTime(t.createdAt)}</td>
          <td>
            <div style="font-weight:600;">${escapeHtml(t.userName)}</div>
            <div style="font-size:12px;color:var(--ink-muted);">${escapeHtml(t.userEmail)}</div>
          </td>
          <td><span class="svc-badge ${isCrypto ? 'svc-badge-telegram' : 'svc-badge-whatsapp'}">${isCrypto ? 'USDT BEP20' : 'UPI'}</span></td>
          <td class="mono" style="font-weight:700;">${escapeHtml(amtText)}</td>
          <td class="mono">${escapeHtml(t.utr)}</td>
          <td><span class="status-badge status-${escapeHtml(t.status)}">${escapeHtml(t.status)}</span></td>
          <td>
            ${
              t.status === 'pending'
                ? `<div style="display:flex;gap:6px;">
                    <button class="btn btn-emerald btn-sm topup-act-btn" data-id="${t.id}" data-action="approve">Approve</button>
                    <button class="btn btn-danger-outline btn-sm topup-act-btn" data-id="${t.id}" data-action="reject">Reject</button>
                  </div>`
                : `<span style="font-size:12px;color:var(--ink-muted);">Processed</span>`
            }
          </td>
        </tr>`;
        })
        .join('');

      tBody.querySelectorAll('.topup-act-btn').forEach((btn) => {
        btn.addEventListener('click', () => handleTopupAction(btn.dataset.id, btn.dataset.action));
      });
    }

    // Users Table
    const uBody = $('adminUsersBody');
    if (!data.users.length) {
      uBody.innerHTML = `<tr><td colspan="3" style="text-align:center;color:var(--ink-muted);">No registered users yet.</td></tr>`;
    } else {
      uBody.innerHTML = data.users
        .map(
          (u) => `
        <tr>
          <td>
            <div style="font-weight:600;">${escapeHtml(u.name)}</div>
            <div style="font-size:12px;color:var(--ink-muted);">${escapeHtml(u.email)}</div>
          </td>
          <td class="mono" style="font-weight:700;">${formatINR(u.balance)}</td>
          <td>
            <button class="btn btn-outline btn-sm credit-user-btn" data-id="${u.id}">+₹500</button>
          </td>
        </tr>`
        )
        .join('');

      uBody.querySelectorAll('.credit-user-btn').forEach((btn) => {
        btn.addEventListener('click', () => creditUser(btn.dataset.id, 500));
      });
    }

    // Orders Table
    const oBody = $('adminOrdersBody');
    if (!data.orders.length) {
      oBody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--ink-muted);">No numbers generated yet.</td></tr>`;
    } else {
      oBody.innerHTML = data.orders
        .slice(0, 15)
        .map((o) => {
          const svc = o.service === 'Telegram' ? 'Telegram' : 'WhatsApp';
          const svcClass = svc === 'Telegram' ? 'telegram' : 'whatsapp';
          return `
        <tr>
          <td><span class="svc-badge svc-badge-${svcClass}">${svc}</span></td>
          <td>${escapeHtml(o.countryName)}</td>
          <td class="mono" style="font-size:12px;">${escapeHtml(o.formattedNumber)}</td>
          <td class="mono" style="font-weight:700;">${o.otpCode ? escapeHtml(o.otpCode) : '—'}</td>
          <td><span class="status-badge status-${escapeHtml(o.status)}">${escapeHtml(o.status)}</span></td>
        </tr>`;
        })
        .join('');
    }
  }

  async function handleTopupAction(id, action) {
    try {
      await api(`/api/admin/topups/${id}/action`, {
        method: 'POST',
        body: JSON.stringify({ action })
      });
      showToast(action === 'approve' ? 'Top-up approved & wallet credited' : 'Top-up rejected');
      await loadOverview();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function creditUser(userId, amount) {
    try {
      await api(`/api/admin/users/${userId}/balance`, {
        method: 'POST',
        body: JSON.stringify({ amount, mode: 'add' })
      });
      showToast(`Credited ${formatINR(amount)} to user wallet`);
      await loadOverview();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleSaveSettings(e) {
    e.preventDefault();
    const alertBox = $('settingsAlert');
    alertBox.classList.add('hidden');
    const btn = $('saveSettingsBtn');
    btn.disabled = true;

    try {
      const payload = {
        upiId: $('setUpiId').value.trim(),
        payeeName: $('setPayeeName').value.trim(),
        minTopup: Math.max(500, Number($('setMinTopup').value || 500)),
        paymentNote: $('setPaymentNote').value.trim(),
        usdtBep20Address: $('setBep20Address').value.trim(),
        minCryptoUsd: Math.max(10, Number($('setMinCryptoUsd').value || 10)),
        usdtInrRate: Math.max(50, Number($('setUsdtInrRate').value || 85)),
        cryptoNote: $('setCryptoNote').value.trim(),
        autoApproveTopup: $('setAutoApprove').checked,
        qrImageData: state.pendingQrImageData,
        usdtQrImageData: state.pendingUsdtQrImageData
      };
      await api('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      alertBox.className = 'alert alert-success';
      alertBox.textContent = 'Saved! UPI & USDT BEP20 settings are now live on the User Dashboard.';
      alertBox.classList.remove('hidden');
      showToast('Payment settings published');
      await loadOverview();
    } catch (err) {
      alertBox.className = 'alert alert-error';
      alertBox.textContent = err.message || 'Could not save settings';
      alertBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  }

  async function handleAdminLogin(e) {
    e.preventDefault();
    const errBox = $('adminLoginError');
    errBox.classList.add('hidden');
    const btn = $('adminLoginSubmit');
    btn.disabled = true;

    try {
      const data = await api('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({
          email: $('adminEmail').value.trim(),
          password: $('adminPassword').value
        })
      });
      state.token = data.token;
      localStorage.setItem('otpvalt_admin_token', data.token);
      showAdminWorkspace(true);
      await loadOverview();
      showToast('Signed in to Admin Console');
    } catch (err) {
      errBox.textContent = err.message || 'Login failed';
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  }

  async function init() {
    if (state.token) {
      try {
        await loadOverview();
        showAdminWorkspace(true);
      } catch {
        state.token = '';
        localStorage.removeItem('otpvalt_admin_token');
        showAdminWorkspace(false);
      }
    }

    $('adminLoginForm').addEventListener('submit', handleAdminLogin);

    $('adminLogoutBtn').addEventListener('click', () => {
      state.token = '';
      localStorage.removeItem('otpvalt_admin_token');
      showAdminWorkspace(false);
    });

    $('settingsForm').addEventListener('submit', handleSaveSettings);
    $('refreshAdminBtn').addEventListener('click', () => loadOverview().then(() => showToast('Refreshed')));

    ['setUpiId', 'setPayeeName', 'setMinTopup', 'setPaymentNote', 'setBep20Address', 'setMinCryptoUsd', 'setUsdtInrRate', 'setCryptoNote'].forEach((id) => {
      $(id).addEventListener('input', renderPreview);
    });

    $('adminPreviewSwitch').querySelectorAll('.service-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.previewMode = btn.dataset.mode === 'crypto' ? 'crypto' : 'upi';
        $('adminPreviewSwitch').querySelectorAll('.service-btn').forEach((b) => {
          b.classList.remove('active-whatsapp', 'active-telegram');
          if (b.dataset.mode === state.previewMode) {
            b.classList.add(state.previewMode === 'crypto' ? 'active-telegram' : 'active-whatsapp');
          }
        });
        renderPreview();
      });
    });

    $('setQrFile').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 2.5 * 1024 * 1024) {
        showToast('QR image must be under 2.5 MB', 'error');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        state.pendingQrImageData = String(reader.result || '');
        renderPreview();
        showToast('UPI QR image loaded — click Save to publish');
      };
      reader.readAsDataURL(file);
    });

    $('clearQrBtn').addEventListener('click', () => {
      state.pendingQrImageData = '';
      $('setQrFile').value = '';
      renderPreview();
      showToast('Switched to Auto-Generated UPI QR — click Save to publish');
    });

    $('setUsdtQrFile').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 2.5 * 1024 * 1024) {
        showToast('QR image must be under 2.5 MB', 'error');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        state.pendingUsdtQrImageData = String(reader.result || '');
        renderPreview();
        showToast('BEP20 QR image loaded — click Save to publish');
      };
      reader.readAsDataURL(file);
    });

    $('clearUsdtQrBtn').addEventListener('click', () => {
      state.pendingUsdtQrImageData = '';
      $('setUsdtQrFile').value = '';
      renderPreview();
      showToast('Switched to Auto-Generated BEP20 QR — click Save to publish');
    });
  }

  init();
})();
