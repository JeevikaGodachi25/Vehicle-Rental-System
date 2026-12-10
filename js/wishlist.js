import { attachImageFallbacks, escapeHtml } from './app.js';
import { requireAuthenticatedPage } from './auth.js';
import { getWishlist } from './supabase.js';
import { bindWishlistButtons, createVehicleCardHtml, loadWishlistIds } from './vehicles.js';

async function initWishlistPage() {
  const grid = document.getElementById('wishlist-grid');
  if (!grid) return;

  const user = await requireAuthenticatedPage();
  if (!user) return;

  async function render() {
    grid.innerHTML = '<div class="skeleton" style="height:260px;"></div>';
    try {
      await loadWishlistIds();
      const { vehicles } = await getWishlist();
      if (!vehicles || vehicles.length === 0) {
        grid.innerHTML = `
          <div class="empty-state" style="grid-column:1/-1;">
            <h3 style="font-size:18px;">Your wishlist is empty</h3>
            <p style="margin:0;color:var(--text-muted);">Save vehicles while browsing to compare specs and book later.</p>
            <a href="/vehicles.html" class="btn btn-primary btn-sm">Browse Vehicles</a>
          </div>
        `;
        return;
      }
      grid.innerHTML = vehicles.map((v) => createVehicleCardHtml(v)).join('');
      attachImageFallbacks(grid);
      bindWishlistButtons(grid, (_id, saved) => {
        if (!saved) render();
      });
    } catch (err) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  render();
}

document.addEventListener('DOMContentLoaded', () => {
  initWishlistPage();
});
