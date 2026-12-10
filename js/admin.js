import { confirmDialog, escapeHtml, formatDateTime, formatINR, safeUrl, showToast } from './app.js';
import {
  adminUpdateBooking,
  bootstrapAdmin,
  checkAdminBookingAvailability,
  createAdminCategory,
  createAdminVehicle,
  deleteAdminVehicle,
  getAdminBookings,
  getAdminCustomers,
  getAdminStats,
  getAdminVehicles,
  getConfig,
  getCurrentUser,
  signIn,
  signOut,
  subscribeAdminBookings,
  updateAdminVehicle,
  updateBookingStatus,
  uploadVehicleImage,
} from './supabase.js';

const ADMIN_ADDON_RATES = {
  insurance: { label: 'Zero-Depreciation Damage Waiver', dailyRate: 350 },
  gps: { label: 'Offline Satellite GPS Unit', dailyRate: 150 },
  child_seat: { label: 'ISOFIX Child Safety Seat', dailyRate: 200 },
  chauffeur: { label: 'Dedicated Chauffeur Service', dailyRate: 1200 },
};

function toLocalDateInput(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function toLocalTimeInput(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '10:00';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function ensureAdminAccess() {
  const gate = document.getElementById('admin-auth-gate');
  const appShell = document.getElementById('admin-app-shell');
  if (!gate || !appShell) return null;

  const [user, config] = await Promise.all([
    getCurrentUser().catch(() => null),
    getConfig().catch(() => ({ hasAdmin: false, adminPasscodeConfigured: false })),
  ]);

  if (user && user.role === 'admin') {
    gate.style.display = 'none';
    appShell.style.display = 'grid';
    const nameEl = document.getElementById('admin-user-name');
    if (nameEl) nameEl.textContent = user.full_name;
    document.getElementById('admin-logout-btn')?.addEventListener('click', async () => {
      await signOut();
      window.location.href = '/index.html';
    });
    return user;
  }

  appShell.style.display = 'none';
  gate.style.display = 'flex';

  const setupMode = !config.hasAdmin || config.adminPasscodeConfigured;
  const canDirectClaim = Boolean(user && !config.hasAdmin);

  gate.innerHTML = `
    <div class="auth-card">
      <div style="font-size:12px;font-weight:700;color:var(--blue);margin-bottom:6px;">VELOCEDRIVE ADMIN PORTAL</div>
      <h1 style="font-size:24px;margin-bottom:8px;">${!config.hasAdmin ? 'Setup Administrator Access' : 'Administrator Sign In'}</h1>
      <p style="margin:0 0 20px;font-size:14px;color:var(--text-muted);">
        ${
          !config.hasAdmin
            ? 'No administrator account is registered in your Supabase database yet. Claim administrator access to manage reservations and fleet.'
            : 'Sign in with an authorized administrator account to view, edit, and manage Supabase reservations.'
        }
      </p>

      ${
        canDirectClaim
          ? `<div style="padding:14px;border-radius:var(--radius-sm);border:1px solid var(--border);background:var(--surface-muted);margin-bottom:16px;">
              <div style="font-size:13px;color:var(--navy);font-weight:600;margin-bottom:4px;">Signed in as ${escapeHtml(user.email)}</div>
              <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:12px;">Click below to promote this Supabase account to the project administrator.</div>
              <button type="button" id="admin-claim-direct-btn" class="btn btn-primary" style="width:100%;">Claim Administrator Access</button>
              <div id="admin-claim-direct-err" class="form-error" style="margin-top:8px;"></div>
            </div>`
          : ''
      }

      ${
        user && user.role !== 'admin' && config.hasAdmin
          ? `<div style="padding:14px;border-radius:var(--radius-sm);border:1px solid #fecaca;background:#fef2f2;margin-bottom:16px;font-size:13px;color:#991b1b;">
              Currently signed in as <strong>${escapeHtml(user.email)}</strong> (Customer role). Sign out or sign in with an Administrator account below.
              <div style="margin-top:10px;">
                <button type="button" id="admin-gate-signout-btn" class="btn btn-outline btn-sm">Sign Out Current Account</button>
              </div>
            </div>`
          : ''
      }

      ${
        config.hasAdmin
          ? `<form id="admin-login-form" style="display:flex;flex-direction:column;gap:14px;">
              <div class="form-group">
                <label class="form-label">Administrator Email</label>
                <input name="email" type="email" class="form-control" required />
              </div>
              <div class="form-group">
                <label class="form-label">Password</label>
                <input name="password" type="password" class="form-control" required />
              </div>
              <div id="admin-gate-error" class="form-error"></div>
              <button type="submit" class="btn btn-navy">Sign In to Admin Portal</button>
            </form>`
          : ''
      }

      ${
        setupMode && !canDirectClaim
          ? `<form id="admin-bootstrap-form" style="display:flex;flex-direction:column;gap:14px;${config.hasAdmin ? 'margin-top:20px;padding-top:18px;border-top:1px solid var(--border);' : ''}">
              ${config.hasAdmin ? '<div style="font-size:13px;font-weight:600;color:var(--navy);">Or claim access with Admin Passcode</div>' : ''}
              <div class="form-group">
                <label class="form-label">Full Name</label>
                <input name="full_name" type="text" class="form-control" value="${escapeHtml(user?.full_name || '')}" required />
              </div>
              <div class="form-group">
                <label class="form-label">Email Address</label>
                <input name="email" type="email" class="form-control" value="${escapeHtml(user?.email || '')}" required />
              </div>
              <div class="form-group">
                <label class="form-label">Password (min 8 chars)</label>
                <input name="password" type="password" class="form-control" minlength="8" required />
              </div>
              ${
                config.adminPasscodeConfigured
                  ? `<div class="form-group">
                      <label class="form-label">Admin Passcode</label>
                      <input name="passcode" type="password" class="form-control" required />
                    </div>`
                  : ''
              }
              <div id="admin-boot-error" class="form-error"></div>
              <button type="submit" class="btn btn-primary">${!config.hasAdmin ? 'Complete Admin Setup' : 'Verify &amp; Claim Admin'}</button>
            </form>`
          : ''
      }
      <div style="margin-top:18px;text-align:center;">
        <a href="/index.html" style="font-size:13px;color:var(--blue);font-weight:600;">&larr; Return to Customer Website</a>
      </div>
    </div>
  `;

  gate.querySelector('#admin-claim-direct-btn')?.addEventListener('click', async () => {
    const errEl = gate.querySelector('#admin-claim-direct-err');
    errEl.textContent = '';
    try {
      await bootstrapAdmin({});
      showToast('Administrator access claimed.', 'success');
      window.location.reload();
    } catch (err) {
      errEl.textContent = err.message;
    }
  });

  gate.querySelector('#admin-gate-signout-btn')?.addEventListener('click', async () => {
    await signOut();
    window.location.reload();
  });

  gate.querySelector('#admin-login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = gate.querySelector('#admin-gate-error');
    errEl.textContent = '';
    try {
      const res = await signIn({
        email: e.target.email.value.trim(),
        password: e.target.password.value,
      });
      if (res.user?.role !== 'admin') {
        errEl.textContent = 'This account does not have administrator privileges.';
        return;
      }
      window.location.reload();
    } catch (err) {
      errEl.textContent = err.message;
    }
  });

  gate.querySelector('#admin-bootstrap-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = gate.querySelector('#admin-boot-error');
    errEl.textContent = '';
    try {
      await bootstrapAdmin({
        full_name: e.target.full_name.value.trim(),
        email: e.target.email.value.trim(),
        password: e.target.password.value,
        passcode: e.target.passcode ? e.target.passcode.value : undefined,
      });
      showToast('Administrator access configured.', 'success');
      window.location.reload();
    } catch (err) {
      errEl.textContent = err.message;
    }
  });

  return null;
}

async function refreshDashboardAnalytics() {
  const kpiRoot = document.getElementById('admin-dashboard-kpis');
  if (!kpiRoot) return;
  try {
    const data = await getAdminStats();
    const s = data.stats;

    kpiRoot.innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Total Vehicles</div><div class="kpi-value tabular-nums">${s.totalVehicles}</div><div style="font-size:12px;color:var(--text-muted);">${s.activeVehicles} active in fleet</div></div>
      <div class="kpi-card"><div class="kpi-label">Total Bookings</div><div class="kpi-value tabular-nums">${s.totalBookings}</div><div style="font-size:12px;color:var(--text-muted);">${s.pendingBookings} pending · ${s.confirmedBookings} confirmed</div></div>
      <div class="kpi-card"><div class="kpi-label">Completed / Cancelled</div><div class="kpi-value tabular-nums">${s.completedBookings} / ${s.cancelledBookings}</div><div style="font-size:12px;color:var(--text-muted);">${s.totalCustomers} registered customers</div></div>
      <div class="kpi-card"><div class="kpi-label">Estimated Rental Revenue</div><div class="kpi-value tabular-nums">${formatINR(s.estimatedRevenue)}</div><div style="font-size:12px;color:var(--text-muted);">Confirmed &amp; completed rentals</div></div>
    `;

    const catChart = document.getElementById('category-distribution-chart');
    if (catChart) {
      const maxCount = Math.max(1, ...data.categoryDistribution.map((c) => c.count));
      catChart.innerHTML = data.categoryDistribution
        .map(
          (c) => `
        <div class="chart-bar-row">
          <span style="font-weight:500;color:var(--navy);">${escapeHtml(c.category)}</span>
          <div class="chart-bar-track"><div class="chart-bar-fill" style="width:${Math.round((c.count / maxCount) * 100)}%;"></div></div>
          <span class="tabular-nums" style="text-align:right;font-weight:600;">${c.count}</span>
        </div>`
        )
        .join('');
    }

    const topVehEl = document.getElementById('top-vehicles-list');
    if (topVehEl) {
      topVehEl.innerHTML =
        data.topVehicles.length === 0
          ? `<p style="color:var(--text-muted);font-size:14px;margin:0;">No non-cancelled rentals recorded yet.</p>`
          : data.topVehicles
              .map(
                (v) => `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-bottom:1px solid var(--border);">
              <div>
                <div style="font-weight:600;color:var(--navy);">${escapeHtml(v.name)}</div>
                <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(v.category)}</div>
              </div>
              <div style="text-align:right;">
                <div class="tabular-nums" style="font-weight:700;">${v.count} booking${v.count > 1 ? 's' : ''}</div>
                <div class="tabular-nums" style="font-size:12px;color:var(--text-muted);">${formatINR(v.revenue)}</div>
              </div>
            </div>`
              )
              .join('');
    }

    const trendsBody = document.getElementById('booking-trends-tbody');
    if (trendsBody) {
      trendsBody.innerHTML =
        data.trends.length === 0
          ? `<tr><td colspan="3" style="text-align:center;color:var(--text-muted);">No booking activity yet.</td></tr>`
          : data.trends
              .map(
                (t) => `
            <tr>
              <td class="mono">${escapeHtml(t.date)}</td>
              <td class="tabular-nums">${t.bookings}</td>
              <td class="tabular-nums">${formatINR(t.revenue)}</td>
            </tr>`
              )
              .join('');
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function initDashboardPage() {
  const kpiRoot = document.getElementById('admin-dashboard-kpis');
  if (!kpiRoot) return;
  const admin = await ensureAdminAccess();
  if (!admin) return;

  await Promise.all([
    refreshDashboardAnalytics(),
    initAdminBookingsManager({ onMutation: refreshDashboardAnalytics }),
  ]);
}

async function initAdminVehiclesPage() {
  const tbody = document.getElementById('admin-vehicles-tbody');
  if (!tbody) return;
  const admin = await ensureAdminAccess();
  if (!admin) return;

  const modal = document.getElementById('vehicle-modal');
  const form = document.getElementById('vehicle-form');
  const catModal = document.getElementById('category-modal');
  const catForm = document.getElementById('category-form');
  const catSelect = form.querySelector('[name="category"]');
  const imageFileInput = document.getElementById('vehicle-image-file');

  let vehiclesList = [];

  async function loadAll() {
    const res = await getAdminVehicles();
    vehiclesList = res.vehicles || [];
    catSelect.innerHTML = (res.categories || [])
      .map((c) => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`)
      .join('');

    tbody.innerHTML = vehiclesList
      .map(
        (v) => `
      <tr>
        <td>
          <div style="display:flex;align-items:center;gap:12px;">
            <img src="${escapeHtml(safeUrl(v.image_url))}" alt="${escapeHtml(v.name)}" style="width:60px;height:44px;object-fit:cover;border-radius:6px;" referrerPolicy="no-referrer" />
            <div>
              <div style="font-weight:700;color:var(--navy);">${escapeHtml(v.name)}</div>
              <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(v.brand)} · ${escapeHtml(v.model)}</div>
            </div>
          </div>
        </td>
        <td>${escapeHtml(v.category)}</td>
        <td>${escapeHtml(v.transmission)} · ${escapeHtml(v.fuel_type)} · ${v.seating_capacity}s</td>
        <td class="tabular-nums" style="font-weight:600;">${formatINR(v.daily_price)}</td>
        <td><span class="status-label ${v.is_active ? 'Completed' : 'Cancelled'}">${v.is_active ? 'Active' : 'Inactive'}</span></td>
        <td>
          <div style="display:flex;gap:8px;">
            <button type="button" class="btn btn-outline btn-sm" data-edit-veh="${escapeHtml(v.id)}">Edit</button>
            <button type="button" class="btn btn-ghost btn-sm" data-toggle-veh="${escapeHtml(v.id)}">${v.is_active ? 'Deactivate' : 'Activate'}</button>
            <button type="button" class="btn btn-danger btn-sm" data-del-veh="${escapeHtml(v.id)}">Delete</button>
          </div>
        </td>
      </tr>`
      )
      .join('');

    tbody.querySelectorAll('[data-edit-veh]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const v = vehiclesList.find((x) => x.id === btn.getAttribute('data-edit-veh'));
        if (!v) return;
        document.getElementById('vehicle-modal-title').textContent = 'Edit Vehicle';
        form.vehicle_id.value = v.id;
        form.name.value = v.name;
        form.brand.value = v.brand;
        form.model.value = v.model;
        form.category.value = v.category;
        form.daily_price.value = v.daily_price;
        form.security_deposit.value = v.security_deposit;
        form.fuel_type.value = v.fuel_type;
        form.transmission.value = v.transmission;
        form.seating_capacity.value = v.seating_capacity;
        form.mileage.value = v.mileage;
        form.image_url.value = v.image_url;
        form.features.value = (v.features || []).join(', ');
        form.description.value = v.description;
        modal.classList.add('open');
      });
    });

    tbody.querySelectorAll('[data-toggle-veh]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const v = vehiclesList.find((x) => x.id === btn.getAttribute('data-toggle-veh'));
        if (!v) return;
        await updateAdminVehicle(v.id, { is_active: !v.is_active });
        showToast(`Vehicle ${!v.is_active ? 'activated' : 'deactivated'}.`, 'success');
        loadAll();
      });
    });

    tbody.querySelectorAll('[data-del-veh]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Remove Vehicle',
          message: 'Vehicles with historical bookings will be deactivated; otherwise permanently deleted.',
          confirmLabel: 'Proceed',
          danger: true,
        });
        if (!ok) return;
        await deleteAdminVehicle(btn.getAttribute('data-del-veh'));
        showToast('Fleet updated.', 'success');
        loadAll();
      });
    });
  }

  document.getElementById('open-add-vehicle')?.addEventListener('click', () => {
    document.getElementById('vehicle-modal-title').textContent = 'Add New Vehicle';
    form.reset();
    form.vehicle_id.value = '';
    modal.classList.add('open');
  });
  document.getElementById('close-vehicle-modal')?.addEventListener('click', () => modal.classList.remove('open'));
  document.getElementById('open-add-category')?.addEventListener('click', () => catModal.classList.add('open'));
  document.getElementById('close-category-modal')?.addEventListener('click', () => catModal.classList.remove('open'));

  imageFileInput?.addEventListener('change', async () => {
    const file = imageFileInput.files?.[0];
    if (!file) return;
    try {
      showToast('Uploading vehicle image...', 'info');
      const res = await uploadVehicleImage(file);
      form.image_url.value = res.url;
      showToast('Image uploaded successfully.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      name: form.name.value.trim(),
      brand: form.brand.value.trim(),
      model: form.model.value.trim(),
      category: form.category.value,
      daily_price: Number(form.daily_price.value),
      security_deposit: Number(form.security_deposit.value || 0),
      fuel_type: form.fuel_type.value,
      transmission: form.transmission.value,
      seating_capacity: Number(form.seating_capacity.value),
      mileage: form.mileage.value.trim(),
      image_url: form.image_url.value.trim(),
      features: form.features.value.split(',').map((s) => s.trim()).filter(Boolean),
      description: form.description.value.trim(),
    };
    try {
      if (form.vehicle_id.value) {
        await updateAdminVehicle(form.vehicle_id.value, payload);
        showToast('Vehicle updated.', 'success');
      } else {
        await createAdminVehicle(payload);
        showToast('New vehicle added to fleet.', 'success');
      }
      modal.classList.remove('open');
      loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  catForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await createAdminCategory({
        name: catForm.name.value.trim(),
        description: catForm.description.value.trim(),
      });
      showToast('New category added.', 'success');
      catForm.reset();
      catModal.classList.remove('open');
      loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  loadAll();
}

async function initAdminBookingsManager({ onMutation } = {}) {
  const tbody = document.getElementById('admin-bookings-tbody');
  if (!tbody) return;

  const refInput = document.getElementById('admin-booking-search');
  const statusFilter = document.getElementById('admin-booking-status');
  const filterBtn = document.getElementById('admin-booking-filter-btn');
  const refreshBtn = document.getElementById('admin-booking-refresh-btn');

  const viewModal = document.getElementById('admin-booking-view-modal');
  const viewRefEl = document.getElementById('view-booking-ref');
  const viewBodyEl = document.getElementById('view-booking-body');
  document.getElementById('close-booking-view-modal')?.addEventListener('click', () => viewModal?.classList.remove('open'));

  const editModal = document.getElementById('admin-booking-edit-modal');
  const editRefEl = document.getElementById('edit-booking-ref');
  const editForm = document.getElementById('admin-booking-edit-form');
  const editAvailEl = document.getElementById('edit-availability-status');
  const editPreviewEl = document.getElementById('edit-price-preview');
  const editErrEl = document.getElementById('edit-booking-error');
  const saveEditBtn = document.getElementById('save-booking-edit-btn');

  document.getElementById('close-booking-edit-modal')?.addEventListener('click', () => editModal?.classList.remove('open'));
  document.getElementById('cancel-booking-edit-btn')?.addEventListener('click', () => editModal?.classList.remove('open'));

  let bookingsList = [];
  let vehiclesList = [];
  let activeEditingBooking = null;
  let availabilityCheckSeq = 0;
  let lastAvailabilityOk = true;

  async function ensureVehiclesLoaded() {
    if (vehiclesList.length > 0) return vehiclesList;
    const res = await getAdminVehicles();
    vehiclesList = res.vehicles || [];
    if (editForm?.vehicle_id) {
      editForm.vehicle_id.innerHTML = vehiclesList
        .map(
          (v) =>
            `<option value="${escapeHtml(v.id)}">${escapeHtml(v.name)} (${escapeHtml(v.category)} · ${formatINR(v.daily_price)}/day${v.is_active ? '' : ' · Inactive'})</option>`
        )
        .join('');
    }
    return vehiclesList;
  }

  function updateEditPreviewAndAvailability() {
    if (!editForm || !activeEditingBooking) return;
    const vehicleId = editForm.vehicle_id.value;
    const status = editForm.booking_status.value;
    const pDate = editForm.pickup_date.value;
    const pTime = editForm.pickup_time.value || '10:00';
    const rDate = editForm.return_date.value;
    const rTime = editForm.return_time.value || '10:00';

    if (!pDate || !rDate) return;
    const pickupDt = new Date(`${pDate}T${pTime}:00`);
    const returnDt = new Date(`${rDate}T${rTime}:00`);
    const vehicle = vehiclesList.find((v) => v.id === vehicleId) || activeEditingBooking.vehicle;

    if (Number.isNaN(pickupDt.getTime()) || Number.isNaN(returnDt.getTime()) || returnDt <= pickupDt) {
      lastAvailabilityOk = false;
      if (saveEditBtn) saveEditBtn.disabled = true;
      if (editAvailEl) {
        editAvailEl.style.background = '#fef2f2';
        editAvailEl.style.borderColor = '#fecaca';
        editAvailEl.style.color = '#991b1b';
        editAvailEl.textContent = 'Return date and time must be strictly after pickup date and time.';
      }
      if (editPreviewEl) editPreviewEl.innerHTML = '';
      return;
    }

    if (vehicle && editPreviewEl) {
      const days = Math.max(1, Math.ceil((returnDt.getTime() - pickupDt.getTime()) / 86400000));
      const base = Math.round(Number(vehicle.daily_price || 0) * days);
      const addons = (activeEditingBooking.additional_services || []).reduce(
        (sum, key) => sum + (ADMIN_ADDON_RATES[key]?.dailyRate || 0) * days,
        0
      );
      const tax = Math.round((base + addons) * 0.18);
      const deposit = Number(vehicle.security_deposit || 0);
      const total = base + addons + tax + deposit;
      editPreviewEl.innerHTML = `
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;align-items:center;">
          <div>
            <div style="font-weight:600;color:var(--navy);">Recalculated Rental Estimate (${days} day${days > 1 ? 's' : ''})</div>
            <div class="tabular-nums" style="font-size:12px;color:var(--text-muted);">
              Base ${formatINR(base)} + Add-ons ${formatINR(addons)} + GST ${formatINR(tax)} + Deposit ${formatINR(deposit)}
            </div>
          </div>
          <div class="tabular-nums" style="font-size:17px;font-weight:700;color:var(--navy);">${formatINR(total)}</div>
        </div>
      `;
    }

    if (status === 'Cancelled' || status === 'Completed') {
      lastAvailabilityOk = true;
      if (saveEditBtn) saveEditBtn.disabled = false;
      if (editAvailEl) {
        editAvailEl.style.background = 'var(--surface-muted)';
        editAvailEl.style.borderColor = 'var(--border)';
        editAvailEl.style.color = 'var(--text-muted)';
        editAvailEl.textContent = `Status "${status}" releases the vehicle slot — no overlap restriction applies.`;
      }
      return;
    }

    const seq = ++availabilityCheckSeq;
    if (editAvailEl) {
      editAvailEl.style.background = 'var(--surface-muted)';
      editAvailEl.style.borderColor = 'var(--border)';
      editAvailEl.style.color = 'var(--text-muted)';
      editAvailEl.textContent = 'Checking live vehicle availability in Supabase...';
    }

    checkAdminBookingAvailability({
      vehicle_id: vehicleId,
      pickup_datetime: pickupDt.toISOString(),
      return_datetime: returnDt.toISOString(),
      exclude_booking_id: activeEditingBooking.id,
    })
      .then((res) => {
        if (seq !== availabilityCheckSeq) return;
        if (res.available) {
          lastAvailabilityOk = true;
          if (saveEditBtn) saveEditBtn.disabled = false;
          if (editAvailEl) {
            editAvailEl.style.background = '#ecfdf5';
            editAvailEl.style.borderColor = '#a7f3d0';
            editAvailEl.style.color = '#065f46';
            editAvailEl.textContent = 'Vehicle is available for the selected pickup and return window.';
          }
        } else {
          lastAvailabilityOk = false;
          if (saveEditBtn) saveEditBtn.disabled = true;
          const ref = res.conflict?.booking_reference ? ` (${res.conflict.booking_reference})` : '';
          const win = res.conflict
            ? ` from ${formatDateTime(res.conflict.pickup_datetime)} to ${formatDateTime(res.conflict.return_datetime)}`
            : '';
          if (editAvailEl) {
            editAvailEl.style.background = '#fef2f2';
            editAvailEl.style.borderColor = '#fecaca';
            editAvailEl.style.color = '#991b1b';
            editAvailEl.textContent = `Availability conflict: overlaps with reservation${ref}${win}. Choose another date range or vehicle.`;
          }
        }
      })
      .catch((err) => {
        if (seq !== availabilityCheckSeq) return;
        lastAvailabilityOk = true;
        if (saveEditBtn) saveEditBtn.disabled = false;
        if (editAvailEl) {
          editAvailEl.style.background = '#fffbeb';
          editAvailEl.style.borderColor = '#fde68a';
          editAvailEl.style.color = '#92400e';
          editAvailEl.textContent = err.message;
        }
      });
  }

  function openViewModal(booking) {
    if (!viewModal || !viewBodyEl) return;
    if (viewRefEl) viewRefEl.textContent = booking.booking_reference;

    const services = (booking.additional_services || [])
      .map((s) => ADMIN_ADDON_RATES[s]?.label || s)
      .filter(Boolean);

    viewBodyEl.innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;font-size:13.5px;">
        <div>
          <div style="font-size:12px;color:var(--text-muted);">Status</div>
          <div style="margin-top:2px;"><span class="status-label ${escapeHtml(booking.booking_status)}">${escapeHtml(booking.booking_status)}</span></div>
        </div>
        <div>
          <div style="font-size:12px;color:var(--text-muted);">Assigned Vehicle</div>
          <div style="font-weight:600;color:var(--navy);">${escapeHtml(booking.vehicle?.name || 'Vehicle')}</div>
        </div>
        <div>
          <div style="font-size:12px;color:var(--text-muted);">Customer</div>
          <div style="font-weight:600;color:var(--navy);">${escapeHtml(booking.customer_name || booking.customer?.full_name || 'Customer')}</div>
          <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(booking.customer?.email || '—')}</div>
        </div>
        <div>
          <div style="font-size:12px;color:var(--text-muted);">Contact &amp; License</div>
          <div class="tabular-nums">${escapeHtml(booking.customer_phone || '—')}</div>
          <div class="mono" style="font-size:12px;color:var(--text-muted);">DL: ${escapeHtml(booking.customer_license || '—')}</div>
        </div>
        <div>
          <div style="font-size:12px;color:var(--text-muted);">Pickup</div>
          <div style="font-weight:600;color:var(--navy);">${escapeHtml(booking.pickup_location)}</div>
          <div class="tabular-nums" style="font-size:12.5px;color:var(--text-muted);">${formatDateTime(booking.pickup_datetime)}</div>
        </div>
        <div>
          <div style="font-size:12px;color:var(--text-muted);">Return</div>
          <div style="font-weight:600;color:var(--navy);">${escapeHtml(booking.return_location)}</div>
          <div class="tabular-nums" style="font-size:12.5px;color:var(--text-muted);">${formatDateTime(booking.return_datetime)}</div>
        </div>
      </div>

      <div class="breakdown-rows" style="margin-top:18px;">
        <div class="breakdown-row"><span>Rental Duration (${booking.rental_days} day${booking.rental_days > 1 ? 's' : ''})</span><span class="tabular-nums">${formatINR(booking.base_amount)}</span></div>
        <div class="breakdown-row"><span>Add-ons (${services.length > 0 ? escapeHtml(services.join(', ')) : 'None'})</span><span class="tabular-nums">${formatINR(booking.additional_charges || 0)}</span></div>
        <div class="breakdown-row"><span>GST (18%)</span><span class="tabular-nums">${formatINR(booking.tax_amount)}</span></div>
        <div class="breakdown-row"><span>Refundable Security Deposit</span><span class="tabular-nums">${formatINR(booking.security_deposit)}</span></div>
      </div>
      <div class="breakdown-total" style="margin-bottom:18px;">
        <span>Total Payable</span>
        <span class="tabular-nums">${formatINR(booking.total_amount)}</span>
      </div>

      <div style="display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-outline btn-sm" id="view-modal-edit-btn">Edit Reservation</button>
        ${
          booking.booking_status === 'Pending' || booking.booking_status === 'Confirmed'
            ? `<button type="button" class="btn btn-danger btn-sm" id="view-modal-cancel-btn">Cancel Booking</button>`
            : ''
        }
      </div>
    `;

    viewBodyEl.querySelector('#view-modal-edit-btn')?.addEventListener('click', () => {
      viewModal.classList.remove('open');
      openEditModal(booking);
    });

    viewBodyEl.querySelector('#view-modal-cancel-btn')?.addEventListener('click', async () => {
      viewModal.classList.remove('open');
      await handleStatusAction(booking, 'Cancelled');
    });

    viewModal.classList.add('open');
  }

  async function openEditModal(booking) {
    if (!editModal || !editForm) return;
    await ensureVehiclesLoaded();
    activeEditingBooking = booking;
    if (editRefEl) editRefEl.textContent = booking.booking_reference;
    if (editErrEl) editErrEl.textContent = '';

    editForm.booking_id.value = booking.id;
    editForm.vehicle_id.value = booking.vehicle_id;
    editForm.pickup_location.value = booking.pickup_location || '';
    editForm.return_location.value = booking.return_location || booking.pickup_location || '';
    editForm.pickup_date.value = toLocalDateInput(booking.pickup_datetime);
    editForm.pickup_time.value = toLocalTimeInput(booking.pickup_datetime);
    editForm.return_date.value = toLocalDateInput(booking.return_datetime);
    editForm.return_time.value = toLocalTimeInput(booking.return_datetime);
    editForm.customer_name.value = booking.customer_name || booking.customer?.full_name || '';
    editForm.customer_phone.value = booking.customer_phone || booking.customer?.phone || '';
    editForm.customer_license.value = booking.customer_license || '';
    editForm.booking_status.value = booking.booking_status || 'Pending';

    editModal.classList.add('open');
    updateEditPreviewAndAvailability();
  }

  async function handleStatusAction(booking, nextStatus) {
    if (nextStatus === 'Cancelled') {
      const ok = await confirmDialog({
        title: `Cancel ${booking.booking_reference}?`,
        message: `This will cancel ${booking.customer_name || 'the customer'}'s reservation and immediately release the vehicle dates for new bookings.`,
        confirmLabel: 'Cancel Reservation',
        danger: true,
      });
      if (!ok) return;
    }

    try {
      await updateBookingStatus(booking.id, nextStatus);
      showToast(`Booking ${booking.booking_reference} marked ${nextStatus}.`, 'success');
      await loadBookings();
      onMutation?.();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  if (editForm) {
    ['vehicle_id', 'pickup_date', 'pickup_time', 'return_date', 'return_time', 'booking_status'].forEach((name) => {
      editForm[name]?.addEventListener('change', updateEditPreviewAndAvailability);
    });

    editForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (editErrEl) editErrEl.textContent = '';
      if (!activeEditingBooking) return;
      if (!lastAvailabilityOk) {
        if (editErrEl) editErrEl.textContent = 'Resolve the vehicle availability conflict before saving.';
        return;
      }

      const pickupDt = new Date(`${editForm.pickup_date.value}T${editForm.pickup_time.value || '10:00'}:00`);
      const returnDt = new Date(`${editForm.return_date.value}T${editForm.return_time.value || '10:00'}:00`);
      if (Number.isNaN(pickupDt.getTime()) || Number.isNaN(returnDt.getTime()) || returnDt <= pickupDt) {
        if (editErrEl) editErrEl.textContent = 'Return date and time must be after pickup date and time.';
        return;
      }

      if (saveEditBtn) saveEditBtn.disabled = true;
      try {
        await adminUpdateBooking(activeEditingBooking.id, {
          vehicle_id: editForm.vehicle_id.value,
          pickup_location: editForm.pickup_location.value.trim(),
          return_location: editForm.return_location.value.trim(),
          pickup_datetime: pickupDt.toISOString(),
          return_datetime: returnDt.toISOString(),
          booking_status: editForm.booking_status.value,
          customer_name: editForm.customer_name.value.trim(),
          customer_phone: editForm.customer_phone.value.trim(),
          customer_license: editForm.customer_license.value.trim(),
        });
        showToast(`Reservation ${activeEditingBooking.booking_reference} updated.`, 'success');
        editModal.classList.remove('open');
        await loadBookings();
        onMutation?.();
      } catch (err) {
        if (editErrEl) editErrEl.textContent = err.message;
        showToast(err.message, 'error');
      } finally {
        if (saveEditBtn) saveEditBtn.disabled = false;
      }
    });
  }

  async function loadBookings() {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:24px;">Loading bookings from database...</td></tr>`;
    try {
      bookingsList = await getAdminBookings({
        status: statusFilter?.value || 'All',
        ref: refInput?.value.trim() || '',
      });
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--error);padding:24px;">${escapeHtml(err.message)}</td></tr>`;
      return;
    }

    if (bookingsList.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:32px;">No reservations found.</td></tr>`;
      return;
    }

    tbody.innerHTML = bookingsList
      .map(
        (b) => `
      <tr>
        <td class="mono" style="font-weight:600;">${escapeHtml(b.booking_reference)}</td>
        <td>
          <div style="font-weight:600;color:var(--navy);">${escapeHtml(b.customer_name || b.customer?.full_name || 'Customer')}</div>
          <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(b.customer?.email || b.customer_phone || '')}</div>
        </td>
        <td>
          <div style="font-weight:600;color:var(--navy);">${escapeHtml(b.vehicle?.name || 'Vehicle')}</div>
          <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(b.pickup_location)} &rarr; ${escapeHtml(b.return_location)}</div>
        </td>
        <td class="tabular-nums" style="font-size:12.5px;">${formatDateTime(b.pickup_datetime)}<br/>&rarr; ${formatDateTime(b.return_datetime)}</td>
        <td class="tabular-nums" style="font-weight:600;">${formatINR(b.total_amount)}</td>
        <td><span class="status-label ${escapeHtml(b.booking_status)}">${escapeHtml(b.booking_status)}</span></td>
        <td>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-ghost btn-sm" data-view-booking="${escapeHtml(b.id)}">View</button>
            <button type="button" class="btn btn-outline btn-sm" data-edit-booking="${escapeHtml(b.id)}">Edit</button>
            ${b.booking_status === 'Pending' ? `<button type="button" class="btn btn-primary btn-sm" data-status-id="${escapeHtml(b.id)}" data-new-status="Confirmed">Confirm</button>` : ''}
            ${b.booking_status === 'Confirmed' ? `<button type="button" class="btn btn-outline btn-sm" data-status-id="${escapeHtml(b.id)}" data-new-status="Completed">Complete</button>` : ''}
            ${b.booking_status === 'Pending' || b.booking_status === 'Confirmed' ? `<button type="button" class="btn btn-danger btn-sm" data-status-id="${escapeHtml(b.id)}" data-new-status="Cancelled">Cancel</button>` : ''}
          </div>
        </td>
      </tr>`
      )
      .join('');

    tbody.querySelectorAll('[data-view-booking]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const booking = bookingsList.find((x) => x.id === btn.getAttribute('data-view-booking'));
        if (booking) openViewModal(booking);
      });
    });

    tbody.querySelectorAll('[data-edit-booking]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const booking = bookingsList.find((x) => x.id === btn.getAttribute('data-edit-booking'));
        if (booking) openEditModal(booking);
      });
    });

    tbody.querySelectorAll('[data-status-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const booking = bookingsList.find((x) => x.id === btn.getAttribute('data-status-id'));
        const nextStatus = btn.getAttribute('data-new-status');
        if (booking && nextStatus) handleStatusAction(booking, nextStatus);
      });
    });
  }

  filterBtn?.addEventListener('click', loadBookings);
  refreshBtn?.addEventListener('click', () => {
    loadBookings();
    onMutation?.();
  });
  statusFilter?.addEventListener('change', loadBookings);
  refInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      loadBookings();
    }
  });

  const unsubscribe = subscribeAdminBookings(() => {
    loadBookings();
    onMutation?.();
  });
  window.addEventListener('beforeunload', unsubscribe, { once: true });

  await loadBookings();
}

async function initAdminBookingsPage() {
  if (document.getElementById('admin-dashboard-kpis')) return;
  const tbody = document.getElementById('admin-bookings-tbody');
  if (!tbody) return;
  const admin = await ensureAdminAccess();
  if (!admin) return;
  await initAdminBookingsManager();
}

async function initAdminCustomersPage() {
  const tbody = document.getElementById('admin-customers-tbody');
  if (!tbody) return;
  const admin = await ensureAdminAccess();
  if (!admin) return;

  const customers = await getAdminCustomers();
  if (customers.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:32px;">No customers registered yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = customers
    .map(
      (c) => `
    <tr>
      <td style="font-weight:600;color:var(--navy);">${escapeHtml(c.full_name)}</td>
      <td>${escapeHtml(c.email)}</td>
      <td class="tabular-nums">${escapeHtml(c.phone || '—')}</td>
      <td class="tabular-nums">${c.booking_count}</td>
      <td class="tabular-nums" style="font-weight:600;">${formatINR(c.total_spent)}</td>
      <td><button type="button" class="btn btn-outline btn-sm" data-cust-history="${escapeHtml(c.id)}">View History</button></td>
    </tr>`
    )
    .join('');

  const modal = document.getElementById('customer-history-modal');
  const body = document.getElementById('customer-history-body');
  document.getElementById('close-customer-history')?.addEventListener('click', () => modal.classList.remove('open'));

  tbody.querySelectorAll('[data-cust-history]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cust = customers.find((x) => x.id === btn.getAttribute('data-cust-history'));
      if (!cust) return;
      body.innerHTML =
        cust.bookings.length === 0
          ? `<p style="color:var(--text-muted);margin:0;">${escapeHtml(cust.full_name)} has not made any reservations yet.</p>`
          : cust.bookings
              .map(
                (b) => `
            <div style="padding:10px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;gap:12px;">
              <div>
                <div class="mono" style="font-weight:600;font-size:13px;">${escapeHtml(b.booking_reference)}</div>
                <div style="font-size:14px;font-weight:600;">${escapeHtml(b.vehicle_name)}</div>
                <div style="font-size:12px;color:var(--text-muted);">${formatDateTime(b.pickup_datetime)}</div>
              </div>
              <div style="text-align:right;">
                <span class="status-label ${escapeHtml(b.booking_status)}">${escapeHtml(b.booking_status)}</span>
                <div class="tabular-nums" style="font-weight:700;margin-top:4px;">${formatINR(b.total_amount)}</div>
              </div>
            </div>`
              )
              .join('');
      modal.classList.add('open');
    });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initDashboardPage();
  initAdminVehiclesPage();
  initAdminBookingsPage();
  initAdminCustomersPage();
});
