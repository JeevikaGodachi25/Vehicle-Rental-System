export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeUrl(url, fallback = '/src/assets/images/vehicle_executive_sedan_1796876462104.jpg') {
  if (typeof url !== 'string') return fallback;
  const trimmed = url.trim();
  if (trimmed.startsWith('/') || trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  return fallback;
}

export function formatINR(amount) {
  const num = Number(amount || 0);
  return '₹' + num.toLocaleString('en-IN', { maximumFractionDigits: 0 });
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function showToast(message, type = 'info') {
  let stack = document.getElementById('vd-toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'vd-toast-stack';
    stack.className = 'toast-stack';
    stack.setAttribute('aria-live', 'polite');
    document.body.appendChild(stack);
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 4200);
}

export function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    let backdrop = document.getElementById('vd-confirm-modal');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'vd-confirm-modal';
      backdrop.className = 'modal-backdrop';
      backdrop.innerHTML = `
        <div class="modal-box" role="dialog" aria-modal="true" style="max-width:440px;">
          <div class="modal-head">
            <h3 id="vd-confirm-title" style="font-size:18px;"></h3>
          </div>
          <p id="vd-confirm-msg" style="margin:0 0 22px;color:var(--text-muted);font-size:14px;"></p>
          <div style="display:flex;justify-content:flex-end;gap:10px;">
            <button type="button" class="btn btn-outline btn-sm" id="vd-confirm-cancel">Cancel</button>
            <button type="button" class="btn btn-sm" id="vd-confirm-ok"></button>
          </div>
        </div>
      `;
      document.body.appendChild(backdrop);
    }

    backdrop.querySelector('#vd-confirm-title').textContent = title;
    backdrop.querySelector('#vd-confirm-msg').textContent = message;
    const okBtn = backdrop.querySelector('#vd-confirm-ok');
    const cancelBtn = backdrop.querySelector('#vd-confirm-cancel');
    okBtn.textContent = confirmLabel;
    okBtn.className = `btn btn-sm ${danger ? 'btn-danger' : 'btn-primary'}`;

    const cleanup = (val) => {
      backdrop.classList.remove('open');
      okBtn.onclick = null;
      cancelBtn.onclick = null;
      resolve(val);
    };

    okBtn.onclick = () => cleanup(true);
    cancelBtn.onclick = () => cleanup(false);
    backdrop.classList.add('open');
  });
}

export function attachImageFallbacks(root = document) {
  root.querySelectorAll('img[data-fallback-title]').forEach((img) => {
    if (img.dataset.fallbackWired) return;
    img.dataset.fallbackWired = '1';
    img.addEventListener('error', () => {
      const title = img.getAttribute('data-fallback-title') || 'VeloceDrive Fleet';
      const wrapper = img.parentElement;
      if (!wrapper) return;
      img.style.display = 'none';
      if (!wrapper.querySelector('.vehicle-fallback')) {
        const fb = document.createElement('div');
        fb.className = 'vehicle-fallback';
        fb.innerHTML = `
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
            <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/>
            <circle cx="7" cy="17" r="2"/>
            <path d="M9 17h6"/>
            <circle cx="17" cy="17" r="2"/>
          </svg>
          <span>${escapeHtml(title)}</span>
        `;
        wrapper.appendChild(fb);
      }
    });
  });
}

export function initFaqAccordions() {
  document.querySelectorAll('.faq-item').forEach((item) => {
    const btn = item.querySelector('.faq-trigger');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const isOpen = item.classList.contains('open');
      document.querySelectorAll('.faq-item.open').forEach((other) => other.classList.remove('open'));
      if (!isOpen) item.classList.add('open');
    });
  });
}

export function initMobileDrawer() {
  const openBtn = document.getElementById('mobile-menu-open');
  const drawer = document.getElementById('mobile-drawer');
  const closeBtn = document.getElementById('mobile-menu-close');
  if (!openBtn || !drawer) return;

  openBtn.addEventListener('click', () => drawer.classList.add('open'));
  if (closeBtn) closeBtn.addEventListener('click', () => drawer.classList.remove('open'));
  drawer.addEventListener('click', (e) => {
    if (e.target === drawer) drawer.classList.remove('open');
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initFaqAccordions();
  initMobileDrawer();
  attachImageFallbacks();
});
