import { createClient } from '@supabase/supabase-js';

const DEFAULT_SUPABASE_URL = 'https://sktlfvlpyhddwynestws.supabase.co';
const DEFAULT_SUPABASE_KEY = 'sb_publishable_vtgWcnnhsxdCzh5Ml85r_A__bJlvSE6';

const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env?.VITE_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_KEY;

export const isSupabaseMode = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const supabase = isSupabaseMode
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;

const ADDON_RATES = {
  insurance: { label: 'Zero-Depreciation Damage Waiver', dailyRate: 350 },
  gps: { label: 'Offline Satellite GPS Unit', dailyRate: 150 },
  child_seat: { label: 'ISOFIX Child Safety Seat', dailyRate: 200 },
  chauffeur: { label: 'Dedicated Chauffeur Service', dailyRate: 1200 },
};

async function apiFetch(url, options = {}) {
  const headers = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };

  if (isSupabaseMode && supabase) {
    const { data: sess } = await supabase.auth.getSession();
    if (sess?.session?.access_token) {
      headers.Authorization = `Bearer ${sess.session.access_token}`;
    }
  }

  const res = await fetch(url, {
    credentials: 'include',
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export async function getConfig() {
  if (isSupabaseMode && supabase) {
    const { data: hasAdmin, error } = await supabase.rpc('has_any_admin');
    return {
      supabaseConfigured: true,
      hasAdmin: error ? true : Boolean(hasAdmin),
      adminPasscodeConfigured: false,
      addonRates: ADDON_RATES,
    };
  }
  return apiFetch('/api/config');
}

export async function getCurrentUser() {
  if (isSupabaseMode && supabase) {
    const { data: authData } = await supabase.auth.getUser();
    if (!authData?.user) return null;
    const { data: profile } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', authData.user.id)
      .maybeSingle();
    if (profile) return profile;
    return {
      id: authData.user.id,
      full_name: authData.user.user_metadata?.full_name || authData.user.email.split('@')[0],
      email: authData.user.email,
      phone: authData.user.user_metadata?.phone || '',
      role: 'customer',
      created_at: authData.user.created_at,
    };
  }
  const data = await apiFetch('/api/auth/me');
  return data.user || null;
}

export async function signUp({ full_name, email, phone, password }) {
  if (isSupabaseMode && supabase) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name, phone },
      },
    });
    if (error) throw new Error(error.message);
    return {
      user: data.user,
      needsEmailVerification: !data.session,
      message: data.session
        ? 'Account created successfully.'
        : 'Account created. Please check your inbox to verify your email address before signing in.',
    };
  }
  return apiFetch('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ full_name, email, phone, password }),
  });
}

export async function signIn({ email, password }) {
  if (isSupabaseMode && supabase) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
    const { data: profile } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', data.user.id)
      .maybeSingle();
    return {
      user: profile || {
        id: data.user.id,
        full_name: data.user.user_metadata?.full_name || data.user.email.split('@')[0],
        email: data.user.email,
        role: 'customer',
      },
    };
  }
  return apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export async function signOut() {
  if (isSupabaseMode && supabase) {
    await supabase.auth.signOut();
    return { ok: true };
  }
  return apiFetch('/api/auth/logout', { method: 'POST' });
}

export async function resetPassword({ email, new_password }) {
  if (isSupabaseMode && supabase) {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/login.html`,
    });
    if (error) throw new Error(error.message);
    return { ok: true, message: 'Password reset link sent to your email address.' };
  }
  return apiFetch('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ email, new_password }),
  });
}

export async function bootstrapAdmin(payload) {
  if (isSupabaseMode && supabase) {
    const { data: authCheck } = await supabase.auth.getUser();
    if (!authCheck?.user) {
      // Try signing in first; if user doesn't exist, sign up
      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email: payload.email,
        password: payload.password,
      });
      if (signInErr) {
        const { data: suData, error: suErr } = await supabase.auth.signUp({
          email: payload.email,
          password: payload.password,
          options: { data: { full_name: payload.full_name, phone: '' } },
        });
        if (suErr) throw new Error(suErr.message);
        if (!suData.session) {
          throw new Error(
            'Account created. Verify your email in Supabase or disable email confirmation, then sign in to claim admin.'
          );
        }
      }
    }
    const { data: adminProfile, error: rpcErr } = await supabase.rpc('bootstrap_first_admin');
    if (rpcErr) throw new Error(rpcErr.message);
    return { user: adminProfile };
  }
  return apiFetch('/api/admin/bootstrap', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

function formatSbError(error) {
  const msg = error?.message || String(error);
  if (msg.includes('Could not find the table') || error?.code === 'PGRST205') {
    return 'Supabase is connected, but the database tables have not been created yet. Run supabase/schema.sql in your Supabase SQL Editor.';
  }
  return msg;
}

export async function getCategories() {
  if (isSupabaseMode && supabase) {
    const { data, error } = await supabase
      .from('categories')
      .select('*')
      .eq('is_active', true)
      .order('created_at', { ascending: true });
    if (error) throw new Error(formatSbError(error));
    return data || [];
  }
  const data = await apiFetch('/api/categories');
  return data.categories || [];
}

export async function getVehicles(params = {}) {
  if (isSupabaseMode && supabase) {
    let query = supabase.from('vehicles').select('*').eq('is_active', true);
    if (params.category && params.category !== 'All') query = query.eq('category', params.category);
    if (params.minPrice) query = query.gte('daily_price', Number(params.minPrice));
    if (params.maxPrice) query = query.lte('daily_price', Number(params.maxPrice));
    if (params.fuel && params.fuel !== 'All') query = query.eq('fuel_type', params.fuel);
    if (params.transmission && params.transmission !== 'All') query = query.eq('transmission', params.transmission);
    if (params.seats) query = query.gte('seating_capacity', Number(params.seats));

    const [{ data, error }, { data: reviewsData }] = await Promise.all([
      query,
      supabase.from('reviews').select('vehicle_id, rating'),
    ]);
    if (error) throw new Error(formatSbError(error));

    const ratingMap = {};
    for (const r of reviewsData || []) {
      if (!ratingMap[r.vehicle_id]) ratingMap[r.vehicle_id] = { sum: 0, count: 0 };
      ratingMap[r.vehicle_id].sum += Number(r.rating);
      ratingMap[r.vehicle_id].count += 1;
    }

    let vehicles = (data || []).map((v) => {
      const rInfo = ratingMap[v.id];
      return {
        ...v,
        avg_rating: rInfo ? Math.round((rInfo.sum / rInfo.count) * 10) / 10 : null,
        review_count: rInfo ? rInfo.count : 0,
      };
    });

    if (params.pickup && params.return) {
      const { data: unavail } = await supabase.rpc('get_unavailable_vehicle_ids', {
        p_pickup: params.pickup,
        p_return: params.return,
      });
      const unavailSet = new Set((unavail || []).map((u) => u.vehicle_id));
      vehicles = vehicles
        .map((v) => ({ ...v, is_available_for_dates: !unavailSet.has(v.id) }))
        .filter((v) => (params.availableOnly === 'true' || params.pickup ? v.is_available_for_dates : true));
    } else {
      vehicles = vehicles.map((v) => ({ ...v, is_available_for_dates: true }));
    }

    if (params.q) {
      const kw = params.q.toLowerCase();
      vehicles = vehicles.filter(
        (v) =>
          v.name.toLowerCase().includes(kw) ||
          v.brand.toLowerCase().includes(kw) ||
          v.model.toLowerCase().includes(kw) ||
          v.category.toLowerCase().includes(kw)
      );
    }

    if (params.sort === 'price_asc') vehicles.sort((a, b) => a.daily_price - b.daily_price);
    else if (params.sort === 'price_desc') vehicles.sort((a, b) => b.daily_price - a.daily_price);
    else if (params.sort === 'newest') vehicles.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    else vehicles.sort((a, b) => (b.review_count || 0) - (a.review_count || 0) || a.daily_price - b.daily_price);

    return vehicles;
  }

  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      qs.set(k, String(v));
    }
  }
  const data = await apiFetch(`/api/vehicles?${qs.toString()}`);
  return data.vehicles || [];
}

export async function getVehicleById(id) {
  if (isSupabaseMode && supabase) {
    const [{ data: vehicle, error }, { data: reviews }, { data: ranges }] = await Promise.all([
      supabase.from('vehicles').select('*').eq('id', id).single(),
      supabase
        .from('reviews')
        .select('*, profiles(full_name)')
        .eq('vehicle_id', id)
        .order('created_at', { ascending: false }),
      supabase.rpc('get_vehicle_reserved_ranges', { p_vehicle_id: id }),
    ]);
    if (error) throw new Error(error.message);

    const formattedReviews = (reviews || []).map((r) => ({
      ...r,
      user_name: r.profiles?.full_name || 'Verified Customer',
    }));
    const avgRating =
      formattedReviews.length > 0
        ? Math.round((formattedReviews.reduce((s, r) => s + r.rating, 0) / formattedReviews.length) * 10) / 10
        : null;
    return {
      vehicle: { ...vehicle, avg_rating: avgRating, review_count: formattedReviews.length },
      reviews: formattedReviews,
      reservedRanges: ranges || [],
    };
  }
  return apiFetch(`/api/vehicles/${encodeURIComponent(id)}`);
}

export async function createBooking(payload) {
  if (isSupabaseMode && supabase) {
    const { data, error } = await supabase.rpc('create_booking_safe', {
      p_vehicle_id: payload.vehicle_id,
      p_pickup_location: payload.pickup_location,
      p_return_location: payload.return_location,
      p_pickup_datetime: payload.pickup_datetime,
      p_return_datetime: payload.return_datetime,
      p_additional_services: payload.additional_services || [],
      p_customer_name: payload.customer_name || '',
      p_customer_phone: payload.customer_phone || '',
      p_customer_license: payload.customer_license || '',
    });
    if (error) throw new Error(error.message);
    return { booking: data };
  }
  return apiFetch('/api/bookings', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getMyBookings() {
  if (isSupabaseMode && supabase) {
    const { data, error } = await supabase
      .from('bookings')
      .select('*, vehicle:vehicles(*)')
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return data || [];
  }
  const data = await apiFetch('/api/bookings/my');
  return data.bookings || [];
}

export async function cancelBooking(id) {
  if (isSupabaseMode && supabase) {
    const { data, error } = await supabase.rpc('cancel_booking_safe', { p_booking_id: id });
    if (error) throw new Error(error.message);
    return { booking: data };
  }
  return apiFetch(`/api/bookings/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
}

export async function getWishlist() {
  if (isSupabaseMode && supabase) {
    const { data, error } = await supabase.from('wishlist').select('vehicle_id, vehicles(*)');
    if (error) throw new Error(error.message);
    return {
      vehicleIds: (data || []).map((w) => w.vehicle_id),
      vehicles: (data || []).map((w) => w.vehicles).filter(Boolean),
    };
  }
  return apiFetch('/api/wishlist');
}

export async function toggleWishlist(vehicleId) {
  if (isSupabaseMode && supabase) {
    const user = await getCurrentUser();
    if (!user) throw new Error('Please sign in to save vehicles to your wishlist.');
    const { data: existing } = await supabase
      .from('wishlist')
      .select('id')
      .eq('user_id', user.id)
      .eq('vehicle_id', vehicleId)
      .maybeSingle();
    if (existing) {
      const { error } = await supabase.from('wishlist').delete().eq('id', existing.id);
      if (error) throw new Error(error.message);
      return { saved: false };
    }
    const { error } = await supabase.from('wishlist').insert({ user_id: user.id, vehicle_id: vehicleId });
    if (error) throw new Error(error.message);
    return { saved: true };
  }
  return apiFetch('/api/wishlist/toggle', {
    method: 'POST',
    body: JSON.stringify({ vehicle_id: vehicleId }),
  });
}

export async function submitReview(payload) {
  if (isSupabaseMode && supabase) {
    const user = await getCurrentUser();
    if (!user) throw new Error('Sign in required.');
    const { data, error } = await supabase
      .from('reviews')
      .insert({ ...payload, user_id: user.id })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { review: data };
  }
  return apiFetch('/api/reviews', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function submitContact(payload) {
  if (isSupabaseMode && supabase) {
    const { error } = await supabase.from('contact_messages').insert(payload);
    if (error) throw new Error(error.message);
    return { ok: true, message: 'Thank you. Our fleet concierge team will respond shortly.' };
  }
  return apiFetch('/api/contact', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// AI endpoints always run through server-side proxy so Gemini keys stay private
export async function smartSearchAI(query) {
  return apiFetch('/api/ai/smart-search', {
    method: 'POST',
    body: JSON.stringify({ query }),
  });
}

export async function recommendAI(payload) {
  return apiFetch('/api/ai/recommend', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function chatAI(message, history = []) {
  return apiFetch('/api/ai/chat', {
    method: 'POST',
    body: JSON.stringify({ message, history }),
  });
}

// Admin APIs
export async function getAdminStats() {
  if (isSupabaseMode && supabase) {
    const [{ data: vehicles, error: vErr }, { data: bookings, error: bErr }, { data: customers, error: cErr }] =
      await Promise.all([
        supabase.from('vehicles').select('*'),
        supabase.from('bookings').select('*'),
        supabase.from('profiles').select('id').eq('role', 'customer'),
      ]);
    if (vErr) throw new Error(vErr.message);
    if (bErr) throw new Error(bErr.message);
    if (cErr) throw new Error(cErr.message);

    const vehList = vehicles || [];
    const bkList = bookings || [];

    const totalVehicles = vehList.length;
    const activeVehicles = vehList.filter((v) => v.is_active).length;
    const totalBookings = bkList.length;
    const pendingBookings = bkList.filter((b) => b.booking_status === 'Pending').length;
    const confirmedBookings = bkList.filter((b) => b.booking_status === 'Confirmed').length;
    const completedBookings = bkList.filter((b) => b.booking_status === 'Completed').length;
    const cancelledBookings = bkList.filter((b) => b.booking_status === 'Cancelled').length;

    const estimatedRevenue = bkList
      .filter((b) => b.booking_status === 'Confirmed' || b.booking_status === 'Completed')
      .reduce((sum, b) => sum + Number(b.base_amount || 0) + Number(b.additional_charges || 0) + Number(b.tax_amount || 0), 0);

    const categoryMap = {};
    for (const v of vehList) {
      categoryMap[v.category] = (categoryMap[v.category] || 0) + 1;
    }

    const rentalFreq = {};
    for (const b of bkList) {
      if (b.booking_status === 'Cancelled') continue;
      const v = vehList.find((veh) => veh.id === b.vehicle_id);
      if (!v) continue;
      if (!rentalFreq[v.id]) {
        rentalFreq[v.id] = { name: v.name, category: v.category, count: 0, revenue: 0 };
      }
      rentalFreq[v.id].count += 1;
      rentalFreq[v.id].revenue += Number(b.base_amount || 0) + Number(b.additional_charges || 0);
    }
    const topVehicles = Object.values(rentalFreq).sort((a, b) => b.count - a.count).slice(0, 5);

    const trendMap = {};
    for (const b of bkList) {
      const day = String(b.created_at).slice(0, 10);
      if (!trendMap[day]) trendMap[day] = { bookings: 0, revenue: 0 };
      trendMap[day].bookings += 1;
      if (b.booking_status !== 'Cancelled') {
        trendMap[day].revenue += Number(b.base_amount || 0) + Number(b.additional_charges || 0);
      }
    }
    const trends = Object.entries(trendMap)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-7)
      .map(([date, d]) => ({ date, ...d }));

    return {
      stats: {
        totalVehicles,
        activeVehicles,
        totalBookings,
        pendingBookings,
        confirmedBookings,
        completedBookings,
        cancelledBookings,
        estimatedRevenue: Math.round(estimatedRevenue),
        totalCustomers: (customers || []).length,
      },
      categoryDistribution: Object.entries(categoryMap).map(([category, count]) => ({ category, count })),
      topVehicles,
      trends,
    };
  }
  return apiFetch('/api/admin/stats');
}

export async function getAdminVehicles() {
  if (isSupabaseMode && supabase) {
    const [{ data: vehicles, error: vErr }, { data: categories, error: cErr }] = await Promise.all([
      supabase.from('vehicles').select('*').order('created_at', { ascending: false }),
      supabase.from('categories').select('*').order('created_at', { ascending: true }),
    ]);
    if (vErr) throw new Error(vErr.message);
    if (cErr) throw new Error(cErr.message);
    return { vehicles: vehicles || [], categories: categories || [] };
  }
  return apiFetch('/api/admin/vehicles');
}

export async function createAdminCategory(payload) {
  if (isSupabaseMode && supabase) {
    const slug = payload.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const { data, error } = await supabase.from('categories').insert({ ...payload, slug }).select().single();
    if (error) throw new Error(error.message);
    return { category: data };
  }
  return apiFetch('/api/admin/categories', { method: 'POST', body: JSON.stringify(payload) });
}

export async function uploadVehicleImage(file) {
  if (isSupabaseMode && supabase) {
    const ext = file.name.split('.').pop() || 'jpg';
    const path = `fleet/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    const { error } = await supabase.storage.from('vehicle-images').upload(path, file);
    if (error) throw new Error(error.message);
    const { data } = supabase.storage.from('vehicle-images').getPublicUrl(path);
    return { url: data.publicUrl };
  }
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
  return apiFetch('/api/admin/upload', {
    method: 'POST',
    body: JSON.stringify({ dataUrl }),
  });
}

export async function createAdminVehicle(payload) {
  if (isSupabaseMode && supabase) {
    const { data, error } = await supabase.from('vehicles').insert(payload).select().single();
    if (error) throw new Error(error.message);
    return { vehicle: data };
  }
  return apiFetch('/api/admin/vehicles', { method: 'POST', body: JSON.stringify(payload) });
}

export async function updateAdminVehicle(id, payload) {
  if (isSupabaseMode && supabase) {
    const { data, error } = await supabase.from('vehicles').update(payload).eq('id', id).select().single();
    if (error) throw new Error(error.message);
    return { vehicle: data };
  }
  return apiFetch(`/api/admin/vehicles/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminVehicle(id) {
  if (isSupabaseMode && supabase) {
    const { error } = await supabase.from('vehicles').update({ is_active: false }).eq('id', id);
    if (error) throw new Error(error.message);
    return { deactivated: true };
  }
  return apiFetch(`/api/admin/vehicles/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

function mapBookingConflictError(error) {
  const msg = error?.message || String(error);
  if (
    error?.code === '23P01' ||
    msg.includes('bookings_no_overlap') ||
    msg.toLowerCase().includes('already reserved') ||
    msg.toLowerCase().includes('conflicts with reservation')
  ) {
    return 'Selected vehicle is already reserved during those dates (availability conflict prevented).';
  }
  return formatSbError(error);
}

function calculateClientBookingAmounts(vehicle, pickupIso, returnIso, services = []) {
  const diffMs = new Date(returnIso).getTime() - new Date(pickupIso).getTime();
  const rentalDays = Math.max(1, Math.ceil(diffMs / 86400000));
  const dailyPrice = Number(vehicle.daily_price || 0);
  const baseAmount = Math.round(dailyPrice * rentalDays * 100) / 100;
  let additionalCharges = 0;
  for (const key of services || []) {
    if (ADDON_RATES[key]) {
      additionalCharges += ADDON_RATES[key].dailyRate * rentalDays;
    }
  }
  const taxAmount = Math.round((baseAmount + additionalCharges) * 0.18 * 100) / 100;
  const securityDeposit = Number(vehicle.security_deposit || 0);
  const totalAmount = Math.round((baseAmount + additionalCharges + taxAmount + securityDeposit) * 100) / 100;
  return { rentalDays, dailyPrice, baseAmount, additionalCharges, taxAmount, securityDeposit, totalAmount };
}

export async function getAdminBookings(params = {}) {
  if (isSupabaseMode && supabase) {
    let q = supabase
      .from('bookings')
      .select('*, vehicle:vehicles(*), customer:profiles(*)')
      .order('created_at', { ascending: false });
    if (params.status && params.status !== 'All') q = q.eq('booking_status', params.status);
    const { data, error } = await q;
    if (error) throw new Error(formatSbError(error));
    let list = data || [];
    if (params.ref && params.ref.trim()) {
      const kw = params.ref.trim().toLowerCase();
      list = list.filter(
        (b) =>
          String(b.booking_reference || '').toLowerCase().includes(kw) ||
          String(b.customer_name || '').toLowerCase().includes(kw) ||
          String(b.customer_phone || '').toLowerCase().includes(kw) ||
          String(b.customer?.full_name || '').toLowerCase().includes(kw) ||
          String(b.customer?.email || '').toLowerCase().includes(kw) ||
          String(b.vehicle?.name || '').toLowerCase().includes(kw)
      );
    }
    return list;
  }
  const qs = new URLSearchParams();
  if (params.status) qs.set('status', params.status);
  if (params.ref) qs.set('ref', params.ref);
  const data = await apiFetch(`/api/admin/bookings?${qs.toString()}`);
  return data.bookings || [];
}

export async function checkAdminBookingAvailability({
  vehicle_id,
  pickup_datetime,
  return_datetime,
  exclude_booking_id,
}) {
  if (isSupabaseMode && supabase) {
    let q = supabase
      .from('bookings')
      .select('id, booking_reference, pickup_datetime, return_datetime, booking_status, customer_name')
      .eq('vehicle_id', vehicle_id)
      .in('booking_status', ['Pending', 'Confirmed'])
      .lt('pickup_datetime', return_datetime)
      .gt('return_datetime', pickup_datetime);
    if (exclude_booking_id) {
      q = q.neq('id', exclude_booking_id);
    }
    const { data, error } = await q;
    if (error) throw new Error(formatSbError(error));
    const conflicts = data || [];
    return {
      available: conflicts.length === 0,
      conflict: conflicts[0] || null,
    };
  }
  return apiFetch('/api/admin/bookings/check-availability', {
    method: 'POST',
    body: JSON.stringify({ vehicle_id, pickup_datetime, return_datetime, exclude_booking_id }),
  });
}

export async function adminUpdateBooking(id, payload) {
  if (isSupabaseMode && supabase) {
    const { data, error } = await supabase.rpc('admin_update_booking_safe', {
      p_booking_id: id,
      p_vehicle_id: payload.vehicle_id,
      p_pickup_location: payload.pickup_location,
      p_return_location: payload.return_location,
      p_pickup_datetime: payload.pickup_datetime,
      p_return_datetime: payload.return_datetime,
      p_booking_status: payload.booking_status,
      p_customer_name: payload.customer_name,
      p_customer_phone: payload.customer_phone,
      p_customer_license: payload.customer_license,
    });

    if (!error) {
      return { booking: data };
    }

    // Fallback when admin_update_booking_safe RPC has not yet been deployed to the user's Supabase project:
    // Use admin RLS direct UPDATE + pre-flight overlap query + PostgreSQL GiST bookings_no_overlap constraint.
    const missingRpc =
      error.code === 'PGRST202' ||
      String(error.message || '').includes('Could not find the function') ||
      String(error.message || '').includes('admin_update_booking_safe');

    if (!missingRpc) {
      throw new Error(mapBookingConflictError(error));
    }

    const [{ data: existing, error: exErr }, { data: vehicle, error: vehErr }] = await Promise.all([
      supabase.from('bookings').select('*').eq('id', id).single(),
      supabase.from('vehicles').select('*').eq('id', payload.vehicle_id).single(),
    ]);
    if (exErr) throw new Error(formatSbError(exErr));
    if (vehErr) throw new Error(formatSbError(vehErr));

    if (payload.booking_status === 'Pending' || payload.booking_status === 'Confirmed') {
      const avail = await checkAdminBookingAvailability({
        vehicle_id: payload.vehicle_id,
        pickup_datetime: payload.pickup_datetime,
        return_datetime: payload.return_datetime,
        exclude_booking_id: id,
      });
      if (!avail.available) {
        const ref = avail.conflict?.booking_reference ? ` (${avail.conflict.booking_reference})` : '';
        throw new Error(`Vehicle is already reserved during those dates${ref}.`);
      }
    }

    const amounts = calculateClientBookingAmounts(
      vehicle,
      payload.pickup_datetime,
      payload.return_datetime,
      existing.additional_services || []
    );

    const { data: updated, error: updErr } = await supabase
      .from('bookings')
      .update({
        vehicle_id: payload.vehicle_id,
        pickup_location: String(payload.pickup_location || existing.pickup_location).trim(),
        return_location: String(payload.return_location || payload.pickup_location || existing.return_location).trim(),
        pickup_datetime: payload.pickup_datetime,
        return_datetime: payload.return_datetime,
        rental_days: amounts.rentalDays,
        daily_price_snapshot: amounts.dailyPrice,
        base_amount: amounts.baseAmount,
        additional_charges: amounts.additionalCharges,
        tax_amount: amounts.taxAmount,
        security_deposit: amounts.securityDeposit,
        total_amount: amounts.totalAmount,
        customer_name: String(payload.customer_name || existing.customer_name).trim(),
        customer_phone: String(payload.customer_phone || existing.customer_phone).trim(),
        customer_license: String(payload.customer_license || existing.customer_license).trim(),
        booking_status: payload.booking_status,
      })
      .eq('id', id)
      .select()
      .single();

    if (updErr) throw new Error(mapBookingConflictError(updErr));
    return { booking: updated };
  }

  return apiFetch(`/api/admin/bookings/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function updateBookingStatus(id, status) {
  if (isSupabaseMode && supabase) {
    if (status === 'Pending' || status === 'Confirmed') {
      const { data: existing, error: exErr } = await supabase
        .from('bookings')
        .select('id, vehicle_id, pickup_datetime, return_datetime')
        .eq('id', id)
        .single();
      if (exErr) throw new Error(formatSbError(exErr));
      const avail = await checkAdminBookingAvailability({
        vehicle_id: existing.vehicle_id,
        pickup_datetime: existing.pickup_datetime,
        return_datetime: existing.return_datetime,
        exclude_booking_id: id,
      });
      if (!avail.available) {
        const ref = avail.conflict?.booking_reference ? ` (${avail.conflict.booking_reference})` : '';
        throw new Error(`Cannot mark ${status}: vehicle is already reserved${ref} for this window.`);
      }
    }

    const { data, error } = await supabase
      .from('bookings')
      .update({ booking_status: status })
      .eq('id', id)
      .select()
      .single();
    if (error) throw new Error(mapBookingConflictError(error));
    return { booking: data };
  }
  return apiFetch(`/api/admin/bookings/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export function subscribeAdminBookings(onChange) {
  if (!isSupabaseMode || !supabase) return () => {};
  const channel = supabase
    .channel(`admin-bookings-live-${Date.now()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, () => {
      onChange?.();
    })
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}

export async function getAdminCustomers() {
  if (isSupabaseMode && supabase) {
    const [{ data: profiles, error: pErr }, { data: bookings, error: bErr }] = await Promise.all([
      supabase.from('profiles').select('*').eq('role', 'customer').order('created_at', { ascending: false }),
      supabase.from('bookings').select('*, vehicle:vehicles(name)').order('created_at', { ascending: false }),
    ]);
    if (pErr) throw new Error(pErr.message);
    if (bErr) throw new Error(bErr.message);

    return (profiles || []).map((p) => {
      const userBookings = (bookings || [])
        .filter((b) => b.user_id === p.id)
        .map((b) => ({
          ...b,
          vehicle_name: b.vehicle?.name || 'Vehicle',
        }));
      const totalSpent = userBookings
        .filter((b) => b.booking_status === 'Confirmed' || b.booking_status === 'Completed')
        .reduce((s, b) => s + Number(b.base_amount || 0) + Number(b.additional_charges || 0) + Number(b.tax_amount || 0), 0);
      return {
        ...p,
        booking_count: userBookings.length,
        total_spent: Math.round(totalSpent),
        bookings: userBookings,
      };
    });
  }
  const data = await apiFetch('/api/admin/customers');
  return data.customers || [];
}
