import {
  attachImageFallbacks,
  confirmDialog,
  escapeHtml,
  formatDateTime,
  formatINR,
  safeUrl,
  showToast,
} from './app.js';
import { fetchSessionUser, requireAuthenticatedPage } from './auth.js';
import { getDefaultDateInputs, validateSearchDates } from './search.js';
import {
  cancelBooking,
  createBooking,
  getConfig,
  getMyBookings,
  getVehicleById,
  submitReview,
} from './supabase.js';

const DEFAULT_ADDONS = {
  insurance: { label: 'Zero-Depreciation Damage Waiver', dailyRate: 350 },
  gps: { label: 'Offline Satellite GPS Unit', dailyRate: 150 },
  child_seat: { label: 'ISOFIX Child Safety Seat', dailyRate: 200 },
  chauffeur: { label: 'Dedicated Chauffeur Service', dailyRate: 1200 },
};

async function initVehicleDetailsPage() {
  const root = document.getElementById('vehicle-details-root');
  if (!root) return;

  const params = new URLSearchParams(window.location.search);
  const id = params.get('id');
  if (!id) {
    root.innerHTML = `<div class="empty-state"><h2>Vehicle not specified</h2><a href="/vehicles.html" class="btn btn-primary">Explore Vehicles</a></div>`;
    return;
  }

  let data;
  try {
    const [vehRes, cfg] = await Promise.all([getVehicleById(id), getConfig().catch(() => ({}))]);
    data = vehRes;
    if (cfg?.addonRates) Object.assign(DEFAULT_ADDONS, cfg.addonRates);
  } catch (err) {
    root.innerHTML = `<div class="empty-state"><h2>Vehicle unavailable</h2><p>${escapeHtml(err.message)}</p><a href="/vehicles.html" class="btn btn-primary">Back to Fleet</a></div>`;
    return;
  }

  const { vehicle, reviews, reservedRanges } = data;
  const gallery = [vehicle.image_url, ...(vehicle.gallery_urls || [])].filter(
    (u, idx, arr) => u && arr.indexOf(u) === idx
  );
  const defaults = getDefaultDateInputs();
  const initPickupDate = params.get('pickupDate') || defaults.pickupDate;
  const initPickupTime = params.get('pickupTime') || '10:00';
  const initReturnDate = params.get('returnDate') || defaults.returnDate;
  const initReturnTime = params.get('returnTime') || '10:00';
  const initLocation = params.get('location') || 'Bengaluru — Kempegowda Airport Terminal';

  const user = await fetchSessionUser();

  root.innerHTML = `
    <div style="margin-bottom:20px;">
      <a href="/vehicles.html" style="font-size:13px;font-weight:600;color:var(--blue);">&larr; Back to All Vehicles</a>
    </div>
    <div class="details-layout">
      <div>
        <div class="gallery-main">
          <img id="main-gallery-img" src="${escapeHtml(safeUrl(gallery[0]))}" alt="${escapeHtml(vehicle.name)}" referrerPolicy="no-referrer" data-fallback-title="${escapeHtml(vehicle.name)}" />
        </div>
        ${
          gallery.length > 1
            ? `<div class="gallery-thumbs">
                ${gallery
                  .map(
                    (url, i) => `
                  <button type="button" class="gallery-thumb ${i === 0 ? 'active' : ''}" data-gallery-src="${escapeHtml(safeUrl(url))}">
                    <img src="${escapeHtml(safeUrl(url))}" alt="${escapeHtml(vehicle.name)} view ${i + 1}" referrerPolicy="no-referrer" />
                  </button>`
                  )
                  .join('')}
              </div>`
            : ''
        }

        <div class="panel-card" style="margin-top:24px;">
          <div style="font-size:13px;font-weight:600;color:var(--blue);margin-bottom:6px;">${escapeHtml(vehicle.category)}</div>
          <h1 style="font-size:28px;margin-bottom:6px;">${escapeHtml(vehicle.name)}</h1>
          <div style="font-size:14px;color:var(--text-muted);margin-bottom:14px;">
            ${escapeHtml(vehicle.brand)} · ${escapeHtml(vehicle.model)}
            ${vehicle.review_count > 0 ? ` · ★ ${Number(vehicle.avg_rating).toFixed(1)} (${vehicle.review_count} reviews)` : ''}
          </div>
          <p style="margin:0;color:var(--text);">${escapeHtml(vehicle.description)}</p>

          <div class="specs-table">
            <div><div class="spec-row-label">Transmission</div><div class="spec-row-val">${escapeHtml(vehicle.transmission)}</div></div>
            <div><div class="spec-row-label">Fuel Type</div><div class="spec-row-val">${escapeHtml(vehicle.fuel_type)}</div></div>
            <div><div class="spec-row-label">Seating Capacity</div><div class="spec-row-val">${escapeHtml(vehicle.seating_capacity)} Passengers</div></div>
            <div><div class="spec-row-label">Mileage / Range</div><div class="spec-row-val">${escapeHtml(vehicle.mileage || 'Standard')}</div></div>
            <div><div class="spec-row-label">Daily Rate</div><div class="spec-row-val tabular-nums">${formatINR(vehicle.daily_price)} / day</div></div>
            <div><div class="spec-row-label">Refundable Deposit</div><div class="spec-row-val tabular-nums">${formatINR(vehicle.security_deposit)}</div></div>
          </div>

          <h3 style="font-size:16px;margin-bottom:12px;">Included Features &amp; Facilities</h3>
          <ul style="margin:0 0 20px;padding-left:18px;display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;font-size:14px;">
            ${(vehicle.features || []).map((f) => `<li>${escapeHtml(f)}</li>`).join('')}
          </ul>

          <h3 style="font-size:16px;margin-bottom:10px;">Rental &amp; Cancellation Policies</h3>
          <div style="font-size:13.5px;color:var(--text-muted);display:flex;flex-direction:column;gap:6px;">
            <div>· Valid original Driving License and government photo ID mandatory at pickup.</div>
            <div>· Security deposit (${formatINR(vehicle.security_deposit)}) is collected separately and refunded within 3–5 business days after return inspection.</div>
            <div>· Pending bookings can be cancelled anytime; Confirmed bookings can be cancelled free of charge at least 24 hours before pickup.</div>
          </div>

          ${
            reservedRanges && reservedRanges.length > 0
              ? `<div style="margin-top:20px;padding-top:16px;border-top:1px solid var(--border);">
                  <h3 style="font-size:15px;margin-bottom:8px;">Upcoming Reserved Dates</h3>
                  <div style="display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--text-muted);">
                    ${reservedRanges
                      .map(
                        (r) =>
                          `<div>${formatDateTime(r.pickup_datetime)} &rarr; ${formatDateTime(r.return_datetime)} (${escapeHtml(r.status)})</div>`
                      )
                      .join('')}
                  </div>
                </div>`
              : ''
          }
        </div>

        <div class="panel-card" style="margin-top:24px;">
          <h3 style="font-size:18px;margin-bottom:14px;">Customer Reviews (${reviews.length})</h3>
          <div id="reviews-list" style="display:flex;flex-direction:column;gap:14px;">
            ${
              reviews.length === 0
                ? `<p style="margin:0;color:var(--text-muted);font-size:14px;">No verified customer reviews yet for this vehicle.</p>`
                : reviews
                    .map(
                      (r) => `
                  <div style="padding-bottom:14px;border-bottom:1px solid var(--border);">
                    <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px;">
                      <strong style="color:var(--navy);">${escapeHtml(r.user_name)}</strong>
                      <span class="tabular-nums" style="color:var(--warning);font-weight:700;">★ ${escapeHtml(r.rating)} / 5</span>
                    </div>
                    <p style="margin:0;font-size:14px;">${escapeHtml(r.review_text)}</p>
                  </div>`
                    )
                    .join('')
            }
          </div>

          ${
            user
              ? `<form id="review-form" style="margin-top:18px;padding-top:16px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:12px;">
                  <div style="font-weight:600;font-size:14px;">Leave a Review (for completed/confirmed rentals)</div>
                  <div style="display:flex;gap:12px;">
                    <select name="rating" class="form-control" style="max-width:160px;">
                      <option value="5">5 — Excellent</option>
                      <option value="4">4 — Very Good</option>
                      <option value="3">3 — Good</option>
                      <option value="2">2 — Fair</option>
                      <option value="1">1 — Poor</option>
                    </select>
                  </div>
                  <textarea name="review_text" class="form-control" placeholder="Share how the vehicle handled on your trip..." required></textarea>
                  <button type="submit" class="btn btn-outline btn-sm" style="align-self:flex-start;">Submit Review</button>
                </form>`
              : ''
          }
        </div>
      </div>

      <aside id="booking-panel" class="panel-card" style="position:sticky;top:92px;">
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:16px;">
          <div>
            <div style="font-size:12px;color:var(--text-muted);">Daily Rental Rate</div>
            <div style="font-size:26px;font-weight:800;color:var(--navy);" class="tabular-nums">${formatINR(vehicle.daily_price)} <span style="font-size:13px;font-weight:500;color:var(--text-muted);">/ day</span></div>
          </div>
          <span class="availability-text ${vehicle.is_active ? 'available' : 'unavailable'}">${vehicle.is_active ? 'Active Fleet' : 'Inactive'}</span>
        </div>

        <div class="stepper-tabs" id="booking-stepper">
          <div class="stepper-tab active" data-step-ind="2">1. Dates</div>
          <div class="stepper-tab" data-step-ind="3">2. Driver</div>
          <div class="stepper-tab" data-step-ind="4">3. Review</div>
          <div class="stepper-tab" data-step-ind="5">4. Confirm</div>
        </div>

        <form id="booking-workflow-form" style="display:flex;flex-direction:column;gap:14px;">
          <div id="step-2-fields" style="display:flex;flex-direction:column;gap:12px;">
            <div class="form-group">
              <label class="form-label" for="bk-pickup-loc">Pickup Location</label>
              <select id="bk-pickup-loc" name="pickup_location" class="form-control" required>
                <option value="Bengaluru — Kempegowda Airport Terminal">Bengaluru — Kempegowda Airport Terminal</option>
                <option value="Bengaluru — Indiranagar Hub">Bengaluru — Indiranagar Hub</option>
                <option value="Mumbai — Bandra Kurla Complex">Mumbai — Bandra Kurla Complex</option>
                <option value="Delhi NCR — Aerocity Terminal 3">Delhi NCR — Aerocity Terminal 3</option>
                <option value="Hyderabad — HITEC City Hub">Hyderabad — HITEC City Hub</option>
                <option value="Pune — Koregaon Park">Pune — Koregaon Park</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="bk-return-loc">Return Location</label>
              <input id="bk-return-loc" name="return_location" type="text" class="form-control" placeholder="Same as pickup location" />
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
              <div class="form-group">
                <label class="form-label" for="bk-pickup-date">Pickup Date</label>
                <input id="bk-pickup-date" name="pickup_date" type="date" class="form-control" min="${defaults.today}" value="${escapeHtml(initPickupDate)}" required />
              </div>
              <div class="form-group">
                <label class="form-label" for="bk-pickup-time">Pickup Time</label>
                <input id="bk-pickup-time" name="pickup_time" type="time" class="form-control" value="${escapeHtml(initPickupTime)}" required />
              </div>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
              <div class="form-group">
                <label class="form-label" for="bk-return-date">Return Date</label>
                <input id="bk-return-date" name="return_date" type="date" class="form-control" min="${defaults.today}" value="${escapeHtml(initReturnDate)}" required />
              </div>
              <div class="form-group">
                <label class="form-label" for="bk-return-time">Return Time</label>
                <input id="bk-return-time" name="return_time" type="time" class="form-control" value="${escapeHtml(initReturnTime)}" required />
              </div>
            </div>

            <div class="form-group">
              <span class="form-label">Optional Add-On Services</span>
              <div style="display:flex;flex-direction:column;gap:8px;font-size:13.5px;">
                ${Object.entries(DEFAULT_ADDONS)
                  .map(
                    ([key, info]) => `
                  <label style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;cursor:pointer;">
                    <span style="display:flex;align-items:center;gap:8px;">
                      <input type="checkbox" name="addons" value="${escapeHtml(key)}" />
                      <span>${escapeHtml(info.label)}</span>
                    </span>
                    <span class="tabular-nums" style="color:var(--text-muted);font-size:12px;">+${formatINR(info.dailyRate)}/day</span>
                  </label>
                `
                  )
                  .join('')}
              </div>
            </div>

            <div id="live-price-preview" class="breakdown-rows"></div>
            <button type="button" class="btn btn-primary" id="to-step-3-btn">Continue to Driver Details</button>
          </div>

          <div id="step-3-fields" style="display:none;flex-direction:column;gap:12px;">
            <div class="form-group">
              <label class="form-label" for="bk-cust-name">Driver Full Name</label>
              <input id="bk-cust-name" name="customer_name" type="text" class="form-control" value="${escapeHtml(user?.full_name || '')}" placeholder="As printed on Driving License" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="bk-cust-phone">Mobile Number</label>
              <input id="bk-cust-phone" name="customer_phone" type="tel" class="form-control" value="${escapeHtml(user?.phone || '')}" placeholder="+91 98765 43210" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="bk-cust-license">Driving License Number</label>
              <input id="bk-cust-license" name="customer_license" type="text" class="form-control" placeholder="KA01-20200012345" required />
            </div>
            <div style="display:flex;gap:10px;">
              <button type="button" class="btn btn-outline" id="back-to-step-2" style="flex:1;">Back</button>
              <button type="button" class="btn btn-primary" id="to-step-4-btn" style="flex:2;">Review Breakdown</button>
            </div>
          </div>

          <div id="step-4-fields" style="display:none;flex-direction:column;gap:12px;">
            <div id="final-breakdown-box"></div>
            <div id="booking-auth-warning" style="display:none;padding:12px;border:1px solid var(--warning);background:var(--warning-bg);border-radius:8px;font-size:13px;">
              You need to sign in before confirming your reservation. Your selections will be preserved.
            </div>
            <div id="booking-submit-error" class="form-error"></div>
            <div style="display:flex;gap:10px;">
              <button type="button" class="btn btn-outline" id="back-to-step-3" style="flex:1;">Back</button>
              <button type="submit" class="btn btn-primary" id="confirm-booking-btn" style="flex:2;">Confirm Reservation</button>
            </div>
          </div>

          <div id="step-5-confirmation" style="display:none;flex-direction:column;gap:14px;"></div>
        </form>
      </aside>
    </div>
  `;

  attachImageFallbacks(root);

  const pickupLocEl = document.getElementById('bk-pickup-loc');
  if (pickupLocEl && initLocation) {
    const matched = Array.from(pickupLocEl.options).find((o) => o.value === initLocation);
    if (matched) pickupLocEl.value = initLocation;
  }

  root.querySelectorAll('[data-gallery-src]').forEach((btn) => {
    btn.addEventListener('click', () => {
      root.querySelectorAll('.gallery-thumb').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('main-gallery-img').src = btn.getAttribute('data-gallery-src');
    });
  });

  const form = document.getElementById('booking-workflow-form');
  const step2 = document.getElementById('step-2-fields');
  const step3 = document.getElementById('step-3-fields');
  const step4 = document.getElementById('step-4-fields');
  const step5 = document.getElementById('step-5-confirmation');

  function setStep(num) {
    step2.style.display = num === 2 ? 'flex' : 'none';
    step3.style.display = num === 3 ? 'flex' : 'none';
    step4.style.display = num === 4 ? 'flex' : 'none';
    step5.style.display = num === 5 ? 'flex' : 'none';
    document.querySelectorAll('[data-step-ind]').forEach((el) => {
      const n = Number(el.getAttribute('data-step-ind'));
      el.classList.remove('active', 'done');
      if (n === num) el.classList.add('active');
      else if (n < num) el.classList.add('done');
    });
  }

  function computeEstimate() {
    const pd = form.pickup_date.value;
    const pt = form.pickup_time.value;
    const rd = form.return_date.value;
    const rt = form.return_time.value;
    const check = validateSearchDates(pd, pt, rd, rt);
    if (!check.valid) return { valid: false, error: check.error };

    const start = new Date(check.pickupIso).getTime();
    const end = new Date(check.returnIso).getTime();
    const days = Math.max(1, Math.ceil((end - start) / (1000 * 60 * 60 * 24)));
    const selectedAddons = Array.from(form.querySelectorAll('input[name="addons"]:checked')).map((i) => i.value);
    const base = vehicle.daily_price * days;
    const addonsCost = selectedAddons.reduce((s, k) => s + (DEFAULT_ADDONS[k]?.dailyRate || 0) * days, 0);
    const tax = Math.round((base + addonsCost) * 0.18 * 100) / 100;
    const deposit = Number(vehicle.security_deposit || 0);
    const total = base + addonsCost + tax + deposit;

    return {
      valid: true,
      pickupIso: check.pickupIso,
      returnIso: check.returnIso,
      days,
      selectedAddons,
      base,
      addonsCost,
      tax,
      deposit,
      total,
    };
  }

  function renderPricePreview() {
    const previewEl = document.getElementById('live-price-preview');
    const est = computeEstimate();
    if (!est.valid) {
      previewEl.innerHTML = `<div class="form-error">${escapeHtml(est.error)}</div>`;
      return;
    }
    previewEl.innerHTML = `
      <div class="breakdown-row"><span>${formatINR(vehicle.daily_price)} × ${est.days} day${est.days > 1 ? 's' : ''}</span><span class="tabular-nums">${formatINR(est.base)}</span></div>
      ${est.addonsCost > 0 ? `<div class="breakdown-row"><span>Additional Services</span><span class="tabular-nums">${formatINR(est.addonsCost)}</span></div>` : ''}
      <div class="breakdown-row"><span>Taxes &amp; GST (18%)</span><span class="tabular-nums">${formatINR(est.tax)}</span></div>
      <div class="breakdown-row"><span>Refundable Security Deposit</span><span class="tabular-nums">${formatINR(est.deposit)}</span></div>
      <div class="breakdown-total" style="padding-top:8px;border-top:1px solid var(--border);"><span>Estimated Total</span><span class="tabular-nums">${formatINR(est.total)}</span></div>
    `;
  }

  ['pickup_date', 'pickup_time', 'return_date', 'return_time'].forEach((n) => {
    form[n].addEventListener('change', renderPricePreview);
  });
  form.querySelectorAll('input[name="addons"]').forEach((cb) => {
    cb.addEventListener('change', renderPricePreview);
  });
  renderPricePreview();

  document.getElementById('to-step-3-btn').addEventListener('click', () => {
    const est = computeEstimate();
    if (!est.valid) {
      showToast(est.error, 'error');
      return;
    }
    setStep(3);
  });

  document.getElementById('back-to-step-2').addEventListener('click', () => setStep(2));

  document.getElementById('to-step-4-btn').addEventListener('click', async () => {
    const name = form.customer_name.value.trim();
    const phone = form.customer_phone.value.trim();
    const license = form.customer_license.value.trim();
    if (name.length < 2 || phone.length < 7 || license.length < 5) {
      showToast('Please enter valid driver name, phone, and driving license number.', 'warning');
      return;
    }
    const est = computeEstimate();
    if (!est.valid) {
      showToast(est.error, 'error');
      return;
    }
    const currentUser = await fetchSessionUser();
    document.getElementById('booking-auth-warning').style.display = currentUser ? 'none' : 'block';

    document.getElementById('final-breakdown-box').innerHTML = `
      <div style="font-size:13px;color:var(--text-muted);margin-bottom:10px;">
        <div><strong>Pickup:</strong> ${escapeHtml(form.pickup_location.value)} · ${formatDateTime(est.pickupIso)}</div>
        <div><strong>Return:</strong> ${escapeHtml(form.return_location.value.trim() || form.pickup_location.value)} · ${formatDateTime(est.returnIso)}</div>
        <div><strong>Driver:</strong> ${escapeHtml(name)} (${escapeHtml(phone)}) · DL: <span class="mono">${escapeHtml(license)}</span></div>
      </div>
      <div class="breakdown-rows">
        <div class="breakdown-row"><span>Rental (${est.days} day${est.days > 1 ? 's' : ''})</span><span class="tabular-nums">${formatINR(est.base)}</span></div>
        <div class="breakdown-row"><span>Additional Services</span><span class="tabular-nums">${formatINR(est.addonsCost)}</span></div>
        <div class="breakdown-row"><span>Taxes &amp; Fees (18% GST)</span><span class="tabular-nums">${formatINR(est.tax)}</span></div>
        <div class="breakdown-row"><span>Security Deposit (Refundable)</span><span class="tabular-nums">${formatINR(est.deposit)}</span></div>
      </div>
      <div class="breakdown-total"><span>Total Payable</span><span class="tabular-nums">${formatINR(est.total)}</span></div>
    `;
    setStep(4);
  });

  document.getElementById('back-to-step-3').addEventListener('click', () => setStep(3));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('booking-submit-error');
    errEl.textContent = '';

    const currentUser = await fetchSessionUser(true);
    if (!currentUser) {
      const nextUrl = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.href = `/login.html?redirect=${nextUrl}`;
      return;
    }

    const est = computeEstimate();
    if (!est.valid) {
      errEl.textContent = est.error;
      return;
    }

    const confirmBtn = document.getElementById('confirm-booking-btn');
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Confirming...';

    try {
      const res = await createBooking({
        vehicle_id: vehicle.id,
        pickup_location: form.pickup_location.value,
        return_location: form.return_location.value.trim() || form.pickup_location.value,
        pickup_datetime: est.pickupIso,
        return_datetime: est.returnIso,
        additional_services: est.selectedAddons,
        customer_name: form.customer_name.value.trim(),
        customer_phone: form.customer_phone.value.trim(),
        customer_license: form.customer_license.value.trim(),
      });

      const bk = res.booking;
      showToast(`Reservation ${bk.booking_reference} confirmed!`, 'success');
      step5.innerHTML = `
        <div style="padding:16px;background:var(--success-bg);border:1px solid var(--success);border-radius:10px;">
          <div style="font-size:12px;font-weight:700;color:var(--success);margin-bottom:4px;">RESERVATION RECORDED</div>
          <h3 style="font-size:20px;margin-bottom:6px;">Booking Confirmed</h3>
          <div style="font-size:13px;color:var(--text);">Reference: <strong class="mono">${escapeHtml(bk.booking_reference)}</strong></div>
          <div style="font-size:13px;color:var(--text);">Status: <strong>${escapeHtml(bk.booking_status)}</strong></div>
        </div>
        <div class="breakdown-rows">
          <div class="breakdown-row"><span>Vehicle</span><strong>${escapeHtml(vehicle.name)}</strong></div>
          <div class="breakdown-row"><span>Pickup</span><span>${formatDateTime(bk.pickup_datetime)}</span></div>
          <div class="breakdown-row"><span>Return</span><span>${formatDateTime(bk.return_datetime)}</span></div>
          <div class="breakdown-row"><span>Total Amount</span><strong class="tabular-nums">${formatINR(bk.total_amount)}</strong></div>
        </div>
        <a href="/my-bookings.html" class="btn btn-primary" style="width:100%;">View in My Bookings</a>
      `;
      setStep(5);
    } catch (err) {
      errEl.textContent = err.message || 'Unable to confirm booking.';
      showToast(errEl.textContent, 'error');
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Confirm Reservation';
    }
  });

  const reviewForm = document.getElementById('review-form');
  reviewForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await submitReview({
        vehicle_id: vehicle.id,
        rating: Number(reviewForm.rating.value),
        review_text: reviewForm.review_text.value.trim(),
      });
      showToast('Review submitted. Thank you!', 'success');
      window.location.reload();
    } catch (err) {
      showToast(err.message || 'Unable to post review.', 'error');
    }
  });
}

async function initMyBookingsPage() {
  const listEl = document.getElementById('my-bookings-list');
  if (!listEl) return;

  const user = await requireAuthenticatedPage();
  if (!user) return;

  let allBookings = [];
  let activeFilter = 'All';

  const tabs = document.querySelectorAll('[data-booking-tab]');
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      tabs.forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      activeFilter = tab.getAttribute('data-booking-tab');
      renderList();
    });
  });

  function canCancelBooking(b) {
    if (b.booking_status === 'Cancelled' || b.booking_status === 'Completed') return false;
    if (b.booking_status === 'Pending') return true;
    return new Date(b.pickup_datetime).getTime() > Date.now() + 24 * 60 * 60 * 1000;
  }

  function renderList() {
    let filtered = allBookings;
    if (activeFilter === 'Upcoming') {
      filtered = allBookings.filter((b) => b.booking_status === 'Pending' || b.booking_status === 'Confirmed');
    } else if (activeFilter !== 'All') {
      filtered = allBookings.filter((b) => b.booking_status === activeFilter);
    }

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state">
          <h3 style="font-size:18px;">No ${activeFilter === 'All' ? '' : escapeHtml(activeFilter.toLowerCase()) + ' '}bookings found</h3>
          <p style="margin:0;color:var(--text-muted);">Ready to hit the road? Browse our live fleet and reserve your ride in minutes.</p>
          <a href="/vehicles.html" class="btn btn-primary btn-sm">Explore Vehicles</a>
        </div>
      `;
      return;
    }

    listEl.innerHTML = filtered
      .map((b) => {
        const vName = b.vehicle?.name || 'Vehicle';
        const vImg = safeUrl(b.vehicle?.image_url);
        const cancellable = canCancelBooking(b);
        return `
        <article class="panel-card" style="display:grid;grid-template-columns:160px minmax(0,1fr) auto;gap:20px;align-items:center;">
          <img src="${escapeHtml(vImg)}" alt="${escapeHtml(vName)}" style="width:160px;height:112px;object-fit:cover;border-radius:10px;" referrerPolicy="no-referrer" />
          <div style="min-width:0;">
            <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:6px;">
              <span class="mono" style="font-size:13px;font-weight:600;color:var(--navy);">${escapeHtml(b.booking_reference)}</span>
              <span aria-hidden="true">·</span>
              <span class="status-label ${escapeHtml(b.booking_status)}">${escapeHtml(b.booking_status)}</span>
            </div>
            <h3 style="font-size:18px;margin-bottom:4px;">${escapeHtml(vName)}</h3>
            <div style="font-size:13.5px;color:var(--text-muted);margin-bottom:6px;">
              ${escapeHtml(b.pickup_location)} · ${formatDateTime(b.pickup_datetime)} &rarr; ${formatDateTime(b.return_datetime)} (${b.rental_days} day${b.rental_days > 1 ? 's' : ''})
            </div>
            <div style="font-size:14px;font-weight:700;color:var(--navy);" class="tabular-nums">
              Total: ${formatINR(b.total_amount)} <span style="font-weight:400;color:var(--text-muted);font-size:12px;">(includes ${formatINR(b.security_deposit)} refundable deposit)</span>
            </div>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            <button type="button" class="btn btn-outline btn-sm" data-view-breakdown="${escapeHtml(b.id)}">Price Breakdown</button>
            ${
              cancellable
                ? `<button type="button" class="btn btn-danger btn-sm" data-cancel-booking="${escapeHtml(b.id)}">Cancel Booking</button>`
                : ''
            }
          </div>
        </article>
      `;
      })
      .join('');

    listEl.querySelectorAll('[data-view-breakdown]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const booking = allBookings.find((x) => x.id === btn.getAttribute('data-view-breakdown'));
        if (!booking) return;
        const modal = document.getElementById('booking-detail-modal');
        const body = document.getElementById('booking-detail-modal-body');
        body.innerHTML = `
          <div style="margin-bottom:12px;">
            <div class="mono" style="font-weight:700;font-size:15px;">${escapeHtml(booking.booking_reference)}</div>
            <div style="color:var(--text-muted);font-size:13px;">Status: ${escapeHtml(booking.booking_status)}</div>
          </div>
          <div class="breakdown-rows">
            <div class="breakdown-row"><span>Base Rental (${booking.rental_days} days @ ${formatINR(booking.daily_price_snapshot)}/day)</span><span class="tabular-nums">${formatINR(booking.base_amount)}</span></div>
            <div class="breakdown-row"><span>Additional Services</span><span class="tabular-nums">${formatINR(booking.additional_charges)}</span></div>
            <div class="breakdown-row"><span>Taxes &amp; GST (18%)</span><span class="tabular-nums">${formatINR(booking.tax_amount)}</span></div>
            <div class="breakdown-row"><span>Refundable Security Deposit</span><span class="tabular-nums">${formatINR(booking.security_deposit)}</span></div>
          </div>
          <div class="breakdown-total"><span>Total Payable</span><span class="tabular-nums">${formatINR(booking.total_amount)}</span></div>
        `;
        modal.classList.add('open');
      });
    });

    listEl.querySelectorAll('[data-cancel-booking]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Cancel Reservation',
          message: 'Are you sure you want to cancel this reservation? The vehicle will be released immediately.',
          confirmLabel: 'Yes, Cancel Booking',
          danger: true,
        });
        if (!ok) return;
        try {
          await cancelBooking(btn.getAttribute('data-cancel-booking'));
          showToast('Reservation cancelled.', 'success');
          await loadBookings();
        } catch (err) {
          showToast(err.message || 'Unable to cancel reservation.', 'error');
        }
      });
    });
  }

  async function loadBookings() {
    listEl.innerHTML = '<div class="skeleton" style="height:130px;"></div>';
    try {
      allBookings = await getMyBookings();
      renderList();
    } catch (err) {
      listEl.innerHTML = `<div class="empty-state"><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  document.getElementById('close-booking-detail-modal')?.addEventListener('click', () => {
    document.getElementById('booking-detail-modal').classList.remove('open');
  });

  loadBookings();
}

document.addEventListener('DOMContentLoaded', () => {
  initVehicleDetailsPage();
  initMyBookingsPage();
});
