import { attachImageFallbacks, escapeHtml, formatINR, safeUrl, showToast } from './app.js';
import { fetchSessionUser } from './auth.js';
import { getDefaultDateInputs, validateSearchDates } from './search.js';
import { getCategories, getVehicles, getWishlist, recommendAI, smartSearchAI, toggleWishlist } from './supabase.js';

let savedWishlistIds = new Set();

export async function loadWishlistIds() {
  const user = await fetchSessionUser();
  if (!user) {
    savedWishlistIds = new Set();
    return savedWishlistIds;
  }
  try {
    const res = await getWishlist();
    savedWishlistIds = new Set(res.vehicleIds || []);
  } catch {
    savedWishlistIds = new Set();
  }
  return savedWishlistIds;
}

export function createVehicleCardHtml(v, queryParams = '') {
  const isSaved = savedWishlistIds.has(v.id);
  const avail = v.is_available_for_dates !== false;
  const ratingMarkup =
    v.review_count > 0 && v.avg_rating !== null
      ? `<span>★ ${Number(v.avg_rating).toFixed(1)} (${v.review_count})</span>`
      : '';
  const detailHref = `/vehicle-details.html?id=${encodeURIComponent(v.id)}${queryParams ? `&${queryParams}` : ''}`;
  const bookHref = `${detailHref}#booking-panel`;

  return `
    <article class="vehicle-card" data-vehicle-id="${escapeHtml(v.id)}">
      <div class="vehicle-media">
        <img src="${escapeHtml(safeUrl(v.image_url))}" alt="${escapeHtml(v.name)}" referrerPolicy="no-referrer" data-fallback-title="${escapeHtml(v.name)}" loading="lazy" />
        <button type="button" class="wishlist-icon-btn ${isSaved ? 'saved' : ''}" data-wishlist-toggle="${escapeHtml(v.id)}" aria-label="${isSaved ? 'Remove from wishlist' : 'Save to wishlist'}">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="${isSaved ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2">
            <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>
          </svg>
        </button>
      </div>
      <div class="vehicle-body">
        <div class="vehicle-meta-line">
          <span>${escapeHtml(v.category)} ${ratingMarkup ? `· ${ratingMarkup}` : ''}</span>
          <span class="availability-text ${avail ? 'available' : 'unavailable'}">${avail ? 'Available' : 'Reserved'}</span>
        </div>
        <h3 class="vehicle-title">${escapeHtml(v.name)}</h3>
        <div class="vehicle-model">${escapeHtml(v.brand)} · ${escapeHtml(v.model)}</div>
        <div class="vehicle-specs-line">
          <span>${escapeHtml(v.transmission)}</span>
          <span class="spec-sep" aria-hidden="true">·</span>
          <span>${escapeHtml(v.fuel_type)}</span>
          <span class="spec-sep" aria-hidden="true">·</span>
          <span>${escapeHtml(v.seating_capacity)} Seats</span>
          ${v.mileage ? `<span class="spec-sep" aria-hidden="true">·</span><span>${escapeHtml(v.mileage)}</span>` : ''}
        </div>
        <div class="vehicle-footer">
          <div class="vehicle-price-wrap">
            <span class="vehicle-price tabular-nums">${formatINR(v.daily_price)}</span>
            <span class="vehicle-price-unit">per day</span>
          </div>
          <div class="vehicle-card-actions">
            <a href="${detailHref}" class="btn btn-outline btn-sm">Details</a>
            <a href="${bookHref}" class="btn btn-primary btn-sm">Book Now</a>
          </div>
        </div>
      </div>
    </article>
  `;
}

export function bindWishlistButtons(container = document, onToggleCallback = null) {
  container.querySelectorAll('[data-wishlist-toggle]').forEach((btn) => {
    if (btn.dataset.bound) return;
    btn.dataset.bound = '1';
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      const user = await fetchSessionUser();
      if (!user) {
        showToast('Please sign in to save vehicles to your wishlist.', 'warning');
        window.location.href = `/login.html?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;
        return;
      }
      const vehicleId = btn.getAttribute('data-wishlist-toggle');
      try {
        const res = await toggleWishlist(vehicleId);
        const svg = btn.querySelector('svg');
        if (res.saved) {
          savedWishlistIds.add(vehicleId);
          btn.classList.add('saved');
          svg?.setAttribute('fill', 'currentColor');
          showToast('Added to your wishlist.', 'success');
        } else {
          savedWishlistIds.delete(vehicleId);
          btn.classList.remove('saved');
          svg?.setAttribute('fill', 'none');
          showToast('Removed from your wishlist.', 'info');
        }
        if (onToggleCallback) onToggleCallback(vehicleId, res.saved);
      } catch (err) {
        showToast(err.message || 'Unable to update wishlist.', 'error');
      }
    });
  });
}

async function initHomeSections() {
  const featuredEl = document.getElementById('featured-vehicles-grid');
  const categoriesEl = document.getElementById('home-categories-grid');
  if (!featuredEl && !categoriesEl) return;

  await loadWishlistIds();

  if (categoriesEl) {
    try {
      const categories = await getCategories();
      categoriesEl.innerHTML = categories
        .map(
          (c) => `
          <a href="/vehicles.html?category=${encodeURIComponent(c.name)}" class="category-card">
            <div class="category-card-head">
              <span class="category-title">${escapeHtml(c.name)}</span>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--blue)" stroke-width="2"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
            </div>
            <p class="category-desc">${escapeHtml(c.description || 'Explore available models in this class.')}</p>
          </a>
        `
        )
        .join('');
    } catch {
      categoriesEl.innerHTML = '';
    }
  }

  if (featuredEl) {
    try {
      const vehicles = await getVehicles({ sort: 'popular' });
      const top6 = vehicles.slice(0, 6);
      featuredEl.innerHTML = top6.map((v) => createVehicleCardHtml(v)).join('');
      attachImageFallbacks(featuredEl);
      bindWishlistButtons(featuredEl);
    } catch (err) {
      featuredEl.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><p>${escapeHtml(err.message)}</p></div>`;
    }
  }
}

async function initVehiclesCatalogPage() {
  const grid = document.getElementById('catalog-vehicles-grid');
  if (!grid) return;

  const filterForm = document.getElementById('catalog-filters-form');
  const sortSelect = document.getElementById('catalog-sort');
  const countEl = document.getElementById('catalog-count');
  const loadMoreBtn = document.getElementById('load-more-btn');
  const smartForm = document.getElementById('smart-search-form');
  const smartInput = document.getElementById('smart-search-input');
  const smartFeedback = document.getElementById('smart-search-feedback');
  const categorySelect = document.getElementById('filter-category');

  const urlParams = new URLSearchParams(window.location.search);
  const defaults = getDefaultDateInputs();

  const pickupDateEl = document.getElementById('filter-pickup-date');
  const returnDateEl = document.getElementById('filter-return-date');
  if (pickupDateEl) {
    pickupDateEl.min = defaults.today;
    if (urlParams.get('pickupDate')) pickupDateEl.value = urlParams.get('pickupDate');
  }
  if (returnDateEl) {
    returnDateEl.min = defaults.today;
    if (urlParams.get('returnDate')) returnDateEl.value = urlParams.get('returnDate');
  }

  try {
    const categories = await getCategories();
    if (categorySelect) {
      categories.forEach((c) => {
        const opt = document.createElement('option');
        opt.value = c.name;
        opt.textContent = c.name;
        categorySelect.appendChild(opt);
      });
      if (urlParams.get('category')) categorySelect.value = urlParams.get('category');
    }
    const aiCatSelect = document.getElementById('ai-rec-category');
    if (aiCatSelect) {
      categories.forEach((c) => {
        const opt = document.createElement('option');
        opt.value = c.name;
        opt.textContent = c.name;
        aiCatSelect.appendChild(opt);
      });
    }
  } catch {
    // ignore
  }

  if (urlParams.get('q') && document.getElementById('filter-q')) {
    document.getElementById('filter-q').value = urlParams.get('q');
  }

  let allVehicles = [];
  let visibleCount = 6;

  function getActiveDateQueryString() {
    const pd = pickupDateEl?.value;
    const rd = returnDateEl?.value;
    const loc = urlParams.get('location') || '';
    const qs = new URLSearchParams();
    if (loc) qs.set('location', loc);
    if (pd && rd) {
      qs.set('pickupDate', pd);
      qs.set('returnDate', rd);
    }
    return qs.toString();
  }

  function renderSlice() {
    const slice = allVehicles.slice(0, visibleCount);
    if (countEl) {
      countEl.textContent = `${allVehicles.length} vehicle${allVehicles.length === 1 ? '' : 's'} found`;
    }
    if (allVehicles.length === 0) {
      grid.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1;">
          <h3 style="font-size:18px;">No vehicles match your current filters</h3>
          <p style="margin:0;color:var(--text-muted);max-width:44ch;">Try adjusting your price ceiling, switching transmission/fuel filters, or selecting different rental dates.</p>
          <button type="button" class="btn btn-outline btn-sm" id="empty-reset-btn">Reset All Filters</button>
        </div>
      `;
      grid.querySelector('#empty-reset-btn')?.addEventListener('click', () => resetAllFilters());
      if (loadMoreBtn) loadMoreBtn.style.display = 'none';
      return;
    }

    const qs = getActiveDateQueryString();
    grid.innerHTML = slice.map((v) => createVehicleCardHtml(v, qs)).join('');
    attachImageFallbacks(grid);
    bindWishlistButtons(grid);
    if (loadMoreBtn) {
      loadMoreBtn.style.display = visibleCount < allVehicles.length ? 'inline-flex' : 'none';
    }
  }

  function renderSkeletons() {
    grid.innerHTML = Array.from({ length: 4 })
      .map(
        () => `
        <div class="vehicle-card">
          <div class="skeleton" style="aspect-ratio:4/3;border-radius:0;"></div>
          <div class="vehicle-body" style="gap:10px;">
            <div class="skeleton" style="height:14px;width:45%;"></div>
            <div class="skeleton" style="height:22px;width:75%;"></div>
            <div class="skeleton" style="height:16px;width:90%;"></div>
          </div>
        </div>
      `
      )
      .join('');
  }

  async function fetchAndRender() {
    renderSkeletons();
    const params = {
      q: document.getElementById('filter-q')?.value.trim() || '',
      category: categorySelect?.value || 'All',
      minPrice: document.getElementById('filter-min-price')?.value || '',
      maxPrice: document.getElementById('filter-max-price')?.value || '',
      fuel: document.getElementById('filter-fuel')?.value || 'All',
      transmission: document.getElementById('filter-transmission')?.value || 'All',
      seats: document.getElementById('filter-seats')?.value || '',
      availableOnly: document.getElementById('filter-available')?.checked ? 'true' : '',
      sort: sortSelect?.value || 'popular',
    };

    const pd = pickupDateEl?.value;
    const rd = returnDateEl?.value;
    if (pd && rd) {
      const check = validateSearchDates(pd, urlParams.get('pickupTime') || '10:00', rd, urlParams.get('returnTime') || '10:00');
      if (!check.valid) {
        showToast(check.error, 'error');
      } else {
        params.pickup = check.pickupIso;
        params.return = check.returnIso;
      }
    }

    try {
      await loadWishlistIds();
      allVehicles = await getVehicles(params);
      visibleCount = 6;
      renderSlice();
    } catch (err) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  function resetAllFilters() {
    filterForm?.reset();
    if (smartInput) smartInput.value = '';
    if (smartFeedback) smartFeedback.textContent = '';
    if (categorySelect) categorySelect.value = 'All';
    fetchAndRender();
  }

  filterForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    fetchAndRender();
  });
  filterForm?.querySelectorAll('select, input[type="checkbox"]').forEach((el) => {
    el.addEventListener('change', () => fetchAndRender());
  });
  document.getElementById('reset-filters-btn')?.addEventListener('click', resetAllFilters);
  sortSelect?.addEventListener('change', () => fetchAndRender());
  loadMoreBtn?.addEventListener('click', () => {
    visibleCount += 6;
    renderSlice();
  });

  // Smart Search Natural Language Assistant
  smartForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const query = smartInput.value.trim();
    if (!query) return;
    const btn = smartForm.querySelector('button[type="submit"]');
    btn.disabled = true;
    btn.textContent = 'Analyzing...';
    try {
      const res = await smartSearchAI(query);
      const f = res.filters || {};
      if (categorySelect) categorySelect.value = f.category || 'All';
      if (document.getElementById('filter-max-price')) document.getElementById('filter-max-price').value = f.maxPrice || '';
      if (document.getElementById('filter-min-price')) document.getElementById('filter-min-price').value = f.minPrice || '';
      if (document.getElementById('filter-transmission')) document.getElementById('filter-transmission').value = f.transmission || 'All';
      if (document.getElementById('filter-fuel')) document.getElementById('filter-fuel').value = f.fuelType || 'All';
      if (document.getElementById('filter-seats')) document.getElementById('filter-seats').value = f.seats || '';
      if (document.getElementById('filter-q')) document.getElementById('filter-q').value = f.keywords || '';

      if (smartFeedback) {
        smartFeedback.textContent = `${res.summary} (${res.mode === 'gemini' ? 'AI parsed' : 'Rule-based filter'})`;
      }
      allVehicles = res.vehicles || [];
      visibleCount = 6;
      renderSlice();
    } catch (err) {
      showToast(err.message || 'Smart search failed.', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Smart Search';
    }
  });

  // AI Vehicle Recommendation Assistant Modal
  const aiOpenBtn = document.getElementById('open-ai-recommender');
  const aiModal = document.getElementById('ai-recommender-modal');
  const aiCloseBtn = document.getElementById('close-ai-recommender');
  const aiForm = document.getElementById('ai-recommender-form');
  const aiResultsEl = document.getElementById('ai-recommender-results');

  aiOpenBtn?.addEventListener('click', () => aiModal?.classList.add('open'));
  aiCloseBtn?.addEventListener('click', () => aiModal?.classList.remove('open'));
  aiModal?.addEventListener('click', (e) => {
    if (e.target === aiModal) aiModal.classList.remove('open');
  });

  aiForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = aiForm.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Finding best rides...';
    aiResultsEl.innerHTML = '<div class="skeleton" style="height:88px;"></div>';

    const pd = pickupDateEl?.value;
    const rd = returnDateEl?.value;
    let pickupIso = '';
    let returnIso = '';
    if (pd && rd) {
      const check = validateSearchDates(pd, '10:00', rd, '10:00');
      if (check.valid) {
        pickupIso = check.pickupIso;
        returnIso = check.returnIso;
      }
    }

    try {
      const res = await recommendAI({
        budget: Number(aiForm.budget.value),
        passengers: Number(aiForm.passengers.value),
        category: aiForm.category.value,
        purpose: aiForm.purpose.value,
        fuelType: aiForm.fuelType.value,
        pickupDatetime: pickupIso,
        returnDatetime: returnIso,
      });

      if (!res.recommendations || res.recommendations.length === 0) {
        aiResultsEl.innerHTML = `<div class="empty-state" style="padding:24px;"><p style="margin:0;">${escapeHtml(res.summary)}</p></div>`;
      } else {
        const qs = getActiveDateQueryString();
        aiResultsEl.innerHTML = `
          <p style="font-size:13px;color:var(--text-muted);margin:0 0 12px;">${escapeHtml(res.summary)}</p>
          <div style="display:flex;flex-direction:column;gap:12px;">
            ${res.recommendations
              .map(
                (item) => `
              <div style="display:flex;gap:14px;align-items:center;border:1px solid var(--border);border-radius:10px;padding:12px;background:var(--bg);">
                <img src="${escapeHtml(safeUrl(item.vehicle.image_url))}" alt="${escapeHtml(item.vehicle.name)}" style="width:92px;height:68px;object-fit:cover;border-radius:8px;flex-shrink:0;" referrerPolicy="no-referrer" />
                <div style="flex:1;min-width:0;">
                  <div style="font-weight:700;color:var(--navy);font-size:15px;">${escapeHtml(item.vehicle.name)}</div>
                  <div style="font-size:12px;color:var(--text-muted);margin-bottom:4px;">${formatINR(item.vehicle.daily_price)}/day · ${escapeHtml(item.vehicle.seating_capacity)} Seats · ${escapeHtml(item.vehicle.fuel_type)}</div>
                  <div style="font-size:13px;color:var(--text);">${escapeHtml(item.reason)}</div>
                </div>
                <a href="/vehicle-details.html?id=${encodeURIComponent(item.vehicle.id)}${qs ? `&${qs}` : ''}#booking-panel" class="btn btn-primary btn-sm">Book</a>
              </div>
            `
              )
              .join('')}
          </div>
        `;
      }
    } catch (err) {
      aiResultsEl.innerHTML = `<p class="form-error">${escapeHtml(err.message)}</p>`;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Get Recommendations';
    }
  });

  fetchAndRender();
}

document.addEventListener('DOMContentLoaded', () => {
  initHomeSections();
  initVehiclesCatalogPage();
});
