import { escapeHtml, showToast } from './app.js';
import { getCurrentUser, resetPassword, signIn, signOut, signUp } from './supabase.js';

let cachedUserPromise = null;

export async function fetchSessionUser(force = false) {
  if (!cachedUserPromise || force) {
    cachedUserPromise = getCurrentUser().catch(() => null);
  }
  return cachedUserPromise;
}

export async function renderHeaderAuth() {
  const desktopZone = document.getElementById('header-auth-zone');
  const mobileZone = document.getElementById('mobile-auth-zone');
  if (!desktopZone && !mobileZone) return null;

  const user = await fetchSessionUser();

  if (desktopZone) {
    if (!user) {
      desktopZone.innerHTML = `
        <a href="/login.html" class="btn btn-ghost btn-sm desktop-auth">Sign In</a>
        <a href="/signup.html" class="btn btn-primary btn-sm desktop-auth">Sign Up</a>
      `;
    } else {
      const adminLink =
        user.role === 'admin'
          ? `<a href="/admin/dashboard.html" class="dropdown-item">Admin Dashboard</a>`
          : '';
      desktopZone.innerHTML = `
        <div class="user-menu-wrap desktop-auth">
          <button type="button" class="user-menu-trigger" id="user-menu-btn" aria-expanded="false">
            <span>${escapeHtml(user.full_name.split(' ')[0])}</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
          </button>
          <div class="user-dropdown" id="user-dropdown">
            <div class="user-dropdown-header">
              <div class="user-dropdown-name">${escapeHtml(user.full_name)}</div>
              <div class="user-dropdown-email">${escapeHtml(user.email)}</div>
            </div>
            <a href="/my-bookings.html" class="dropdown-item">My Bookings</a>
            <a href="/wishlist.html" class="dropdown-item">Saved Wishlist</a>
            ${adminLink}
            <button type="button" class="dropdown-item danger" id="logout-btn">Sign Out</button>
          </div>
        </div>
      `;

      const menuBtn = desktopZone.querySelector('#user-menu-btn');
      const dropdown = desktopZone.querySelector('#user-dropdown');
      const logoutBtn = desktopZone.querySelector('#logout-btn');

      menuBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = dropdown.classList.toggle('open');
        menuBtn.setAttribute('aria-expanded', String(isOpen));
      });
      document.addEventListener('click', () => dropdown?.classList.remove('open'));
      logoutBtn?.addEventListener('click', async () => {
        await signOut();
        showToast('Signed out successfully.', 'success');
        window.location.href = '/index.html';
      });
    }
  }

  if (mobileZone) {
    if (!user) {
      mobileZone.innerHTML = `
        <a href="/login.html" class="btn btn-outline" style="width:100%;">Sign In</a>
        <a href="/signup.html" class="btn btn-primary" style="width:100%;">Create Account</a>
      `;
    } else {
      mobileZone.innerHTML = `
        <div style="padding:10px 0;border-top:1px solid var(--border);">
          <div style="font-weight:700;color:var(--navy);">${escapeHtml(user.full_name)}</div>
          <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;">${escapeHtml(user.email)}</div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            <a href="/my-bookings.html" class="btn btn-outline btn-sm">My Bookings</a>
            <a href="/wishlist.html" class="btn btn-outline btn-sm">Wishlist</a>
            ${user.role === 'admin' ? '<a href="/admin/dashboard.html" class="btn btn-navy btn-sm">Admin Portal</a>' : ''}
            <button type="button" class="btn btn-danger btn-sm" id="mobile-logout-btn">Sign Out</button>
          </div>
        </div>
      `;
      mobileZone.querySelector('#mobile-logout-btn')?.addEventListener('click', async () => {
        await signOut();
        window.location.href = '/index.html';
      });
    }
  }

  return user;
}

export async function requireAuthenticatedPage() {
  const user = await fetchSessionUser(true);
  if (!user) {
    const redirect = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.href = `/login.html?redirect=${redirect}`;
    return null;
  }
  return user;
}

function initLoginPage() {
  const form = document.getElementById('login-form');
  if (!form) return;

  const resetToggle = document.getElementById('toggle-reset-btn');
  const resetForm = document.getElementById('reset-form');
  const errorEl = document.getElementById('login-error');

  resetToggle?.addEventListener('click', () => {
    const showingReset = resetForm.style.display === 'block';
    resetForm.style.display = showingReset ? 'none' : 'block';
    form.style.display = showingReset ? 'flex' : 'none';
    resetToggle.textContent = showingReset ? 'Forgot password?' : 'Back to sign in';
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorEl.textContent = '';
    const email = form.email.value.trim();
    const password = form.password.value;
    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Signing in...';

    try {
      const { user } = await signIn({ email, password });
      showToast(`Welcome back, ${user?.full_name || 'driver'}.`, 'success');
      const params = new URLSearchParams(window.location.search);
      const next = params.get('redirect');
      if (next && next.startsWith('/')) {
        window.location.href = next;
      } else if (user?.role === 'admin') {
        window.location.href = '/admin/dashboard.html';
      } else {
        window.location.href = '/vehicles.html';
      }
    } catch (err) {
      errorEl.textContent = err.message || 'Sign in failed.';
      submitBtn.disabled = false;
      submitBtn.textContent = 'Sign In';
    }
  });

  resetForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const statusEl = document.getElementById('reset-status');
    statusEl.textContent = '';
    try {
      const res = await resetPassword({
        email: resetForm.email.value.trim(),
        new_password: resetForm.new_password.value,
      });
      statusEl.style.color = 'var(--success)';
      statusEl.textContent = res.message;
      showToast(res.message, 'success');
    } catch (err) {
      statusEl.style.color = 'var(--error)';
      statusEl.textContent = err.message;
    }
  });
}

function initSignupPage() {
  const form = document.getElementById('signup-form');
  if (!form) return;
  const errorEl = document.getElementById('signup-error');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorEl.textContent = '';
    const full_name = form.full_name.value.trim();
    const email = form.email.value.trim();
    const phone = form.phone.value.trim();
    const password = form.password.value;
    const confirm = form.confirm_password.value;

    if (password !== confirm) {
      errorEl.textContent = 'Passwords do not match.';
      return;
    }

    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Creating account...';

    try {
      const res = await signUp({ full_name, email, phone, password });
      showToast(res.message || 'Account created successfully.', 'success');
      if (res.needsEmailVerification) {
        errorEl.style.color = 'var(--success)';
        errorEl.textContent = res.message;
        submitBtn.disabled = false;
        submitBtn.textContent = 'Create Account';
      } else {
        const params = new URLSearchParams(window.location.search);
        const next = params.get('redirect');
        window.location.href = next && next.startsWith('/') ? next : '/vehicles.html';
      }
    } catch (err) {
      errorEl.style.color = 'var(--error)';
      errorEl.textContent = err.message || 'Registration failed.';
      submitBtn.disabled = false;
      submitBtn.textContent = 'Create Account';
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  renderHeaderAuth();
  initLoginPage();
  initSignupPage();
});
