import { showToast } from './app.js';
import { getCategories } from './supabase.js';

export function getDefaultDateInputs() {
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const plus3 = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
  const toDateStr = (d) => d.toISOString().slice(0, 10);
  return {
    today: toDateStr(now),
    pickupDate: toDateStr(tomorrow),
    returnDate: toDateStr(plus3),
  };
}

export function validateSearchDates(pickupDate, pickupTime, returnDate, returnTime) {
  if (!pickupDate || !returnDate) {
    return { valid: false, error: 'Please select both pickup and return dates.' };
  }
  const pIso = new Date(`${pickupDate}T${pickupTime || '10:00'}:00`);
  const rIso = new Date(`${returnDate}T${returnTime || '10:00'}:00`);
  if (Number.isNaN(pIso.getTime()) || Number.isNaN(rIso.getTime())) {
    return { valid: false, error: 'Invalid date or time selected.' };
  }
  if (pIso.getTime() < Date.now() - 15 * 60 * 1000) {
    return { valid: false, error: 'Pickup date and time cannot be in the past.' };
  }
  if (rIso.getTime() <= pIso.getTime()) {
    return { valid: false, error: 'Return date and time must be after pickup date and time.' };
  }
  return {
    valid: true,
    pickupIso: pIso.toISOString(),
    returnIso: rIso.toISOString(),
  };
}

export async function initHomeSearchForm() {
  const form = document.getElementById('home-search-form');
  if (!form) return;

  const defaults = getDefaultDateInputs();
  const pickupDateEl = form.querySelector('[name="pickup_date"]');
  const returnDateEl = form.querySelector('[name="return_date"]');
  const categorySelect = form.querySelector('[name="category"]');

  if (pickupDateEl) {
    pickupDateEl.min = defaults.today;
    pickupDateEl.value = defaults.pickupDate;
  }
  if (returnDateEl) {
    returnDateEl.min = defaults.today;
    returnDateEl.value = defaults.returnDate;
  }

  pickupDateEl?.addEventListener('change', () => {
    if (returnDateEl) {
      returnDateEl.min = pickupDateEl.value || defaults.today;
      if (returnDateEl.value <= pickupDateEl.value) {
        const next = new Date(new Date(pickupDateEl.value).getTime() + 24 * 60 * 60 * 1000);
        returnDateEl.value = next.toISOString().slice(0, 10);
      }
    }
  });

  if (categorySelect) {
    try {
      const cats = await getCategories();
      cats.forEach((c) => {
        const opt = document.createElement('option');
        opt.value = c.name;
        opt.textContent = c.name;
        categorySelect.appendChild(opt);
      });
    } catch {
      // Fallback options already in HTML
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const location = form.pickup_location.value.trim();
    const pickupDate = form.pickup_date.value;
    const pickupTime = form.pickup_time.value;
    const returnDate = form.return_date.value;
    const returnTime = form.return_time.value;
    const category = form.category.value;

    if (!location) {
      showToast('Please select a pickup location.', 'warning');
      return;
    }

    const check = validateSearchDates(pickupDate, pickupTime, returnDate, returnTime);
    if (!check.valid) {
      showToast(check.error, 'error');
      return;
    }

    const params = new URLSearchParams({
      location,
      pickupDate,
      pickupTime,
      returnDate,
      returnTime,
      pickup: check.pickupIso,
      return: check.returnIso,
      availableOnly: 'true',
    });
    if (category && category !== 'All') {
      params.set('category', category);
    }

    window.location.href = `/vehicles.html?${params.toString()}`;
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initHomeSearchForm();
});
