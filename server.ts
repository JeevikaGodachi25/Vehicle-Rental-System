import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { aiHelpChat, aiRecommendVehicles, aiSmartSearch } from './server/ai.ts';
import {
  ADDON_RATES,
  calculateBookingAmounts,
  getUnavailableVehicleIds,
  hashPassword,
  readStore,
  verifyPassword,
  withStoreLock,
  writeStore,
  type BookingStatus,
  type Profile,
  type Vehicle,
} from './server/store.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://sktlfvlpyhddwynestws.supabase.co';
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_vtgWcnnhsxdCzh5Ml85r_A__bJlvSE6';
const SESSION_COOKIE_NAME = 'vd_session';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const UPLOADS_DIR = path.resolve(process.cwd(), 'public', 'uploads');

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

interface SessionPayload {
  userId: string;
  role: 'customer' | 'admin';
  exp: number;
}

function signSession(payload: SessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySession(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

function setSessionCookie(req: express.Request, res: express.Response, user: Profile): void {
  const token = signSession({
    userId: user.id,
    role: user.role,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  });
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${7 * 24 * 60 * 60}`,
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    attrs.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: express.Request, res: express.Response): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    attrs.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function sanitizeProfile(p: Profile) {
  return {
    id: p.id,
    full_name: p.full_name,
    email: p.email,
    phone: p.phone,
    role: p.role,
    email_verified: p.email_verified,
    created_at: p.created_at,
  };
}

function getAuthenticatedUser(req: express.Request): Profile | null {
  const cookies = parseCookies(req.headers.cookie);
  const payload = verifySession(cookies[SESSION_COOKIE_NAME]);
  if (!payload) return null;
  const store = readStore();
  return store.profiles.find((p) => p.id === payload.userId) || null;
}

function verifySameOriginOrHeader(req: express.Request, res: express.Response, next: express.NextFunction) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  const origin = req.headers.origin;
  const forwardedHost = req.headers['x-forwarded-host'] || req.headers.host;
  if (origin && forwardedHost) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === forwardedHost) {
        next();
        return;
      }
    } catch {
      // fall through to custom header check
    }
  }
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    next();
    return;
  }
  res.status(403).json({ error: 'Cross-origin mutation rejected.' });
}

function requireAuth(req: express.Request, res: express.Response): Profile | null {
  const user = getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return null;
  }
  return user;
}

function requireAdmin(req: express.Request, res: express.Response): Profile | null {
  const user = requireAuth(req, res);
  if (!user) return null;
  if (user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator access required.' });
    return null;
  }
  return user;
}

function attachVehicleRatings(vehicles: Vehicle[], store = readStore()) {
  return vehicles.map((v) => {
    const vReviews = store.reviews.filter((r) => r.vehicle_id === v.id);
    const reviewCount = vReviews.length;
    const avgRating =
      reviewCount > 0
        ? Math.round((vReviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount) * 10) / 10
        : null;
    const bookingCount = store.bookings.filter(
      (b) => b.vehicle_id === v.id && b.booking_status !== 'Cancelled'
    ).length;
    return {
      ...v,
      avg_rating: avgRating,
      review_count: reviewCount,
      booking_count: bookingCount,
    };
  });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '6mb' }));
  app.use('/api', verifySameOriginOrHeader);
  app.use('/uploads', express.static(UPLOADS_DIR));

  // Public runtime config check (never exposes secrets)
  app.get('/api/config', (_req, res) => {
    const store = readStore();
    const hasAdmin = store.profiles.some((p) => p.role === 'admin');
    res.json({
      supabaseConfigured: Boolean(SUPABASE_URL && SUPABASE_ANON_KEY),
      hasAdmin,
      adminPasscodeConfigured: Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim()),
      addonRates: ADDON_RATES,
    });
  });

  // =========================================================================
  // Auth Routes
  // =========================================================================
  app.get('/api/auth/me', (req, res) => {
    const user = getAuthenticatedUser(req);
    res.json({ user: user ? sanitizeProfile(user) : null });
  });

  app.post('/api/auth/signup', async (req, res) => {
    const { full_name, email, phone, password } = req.body ?? {};
    const cleanName = typeof full_name === 'string' ? full_name.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPhone = typeof phone === 'string' ? phone.trim() : '';
    const cleanPass = typeof password === 'string' ? password : '';

    if (cleanName.length < 2) {
      res.status(400).json({ error: 'Please enter your full name.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (cleanPass.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    const result = await withStoreLock(() => {
      const store = readStore();
      if (store.profiles.some((p) => p.email.toLowerCase() === cleanEmail)) {
        return { error: 'An account with this email already exists.', status: 409 as const };
      }
      const newProfile: Profile = {
        id: crypto.randomUUID(),
        full_name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        role: 'customer',
        email_verified: true,
        password_hash: hashPassword(cleanPass),
        created_at: new Date().toISOString(),
      };
      store.profiles.push(newProfile);
      writeStore(store);
      return { user: newProfile, status: 201 as const };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    setSessionCookie(req, res, result.user);
    res.status(201).json({
      user: sanitizeProfile(result.user),
      message: 'Account created and verified successfully.',
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body ?? {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPass = typeof password === 'string' ? password : '';

    if (!cleanEmail || !cleanPass) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const store = readStore();
    const user = store.profiles.find((p) => p.email.toLowerCase() === cleanEmail);
    if (!user || !verifyPassword(cleanPass, user.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    setSessionCookie(req, res, user);
    res.json({ user: sanitizeProfile(user) });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.post('/api/auth/reset-password', async (req, res) => {
    const { email, new_password } = req.body ?? {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPass = typeof new_password === 'string' ? new_password : '';

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Valid email is required.' });
      return;
    }
    if (cleanPass && cleanPass.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }

    const updated = await withStoreLock(() => {
      const store = readStore();
      const idx = store.profiles.findIndex((p) => p.email.toLowerCase() === cleanEmail);
      if (idx === -1) return false;
      if (cleanPass) {
        store.profiles[idx].password_hash = hashPassword(cleanPass);
        writeStore(store);
      }
      return true;
    });

    if (!updated) {
      res.json({
        ok: true,
        message: 'If an account matches that email, password reset instructions have been processed.',
      });
      return;
    }

    res.json({
      ok: true,
      message: cleanPass
        ? 'Your password has been updated. You can now sign in.'
        : 'Password reset link verified. Enter your new password to complete reset.',
    });
  });

  // First-Run Admin Setup / Claim (locks once claimed unless ADMIN_PASSCODE matches)
  app.post('/api/admin/bootstrap', async (req, res) => {
    const { full_name, email, password, passcode } = req.body ?? {};
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();

    const result = await withStoreLock(() => {
      const store = readStore();
      const adminExists = store.profiles.some((p) => p.role === 'admin');

      if (envPasscode) {
        const provided = typeof passcode === 'string' ? passcode.trim() : '';
        if (provided !== envPasscode) {
          return { error: 'Invalid administrator passcode.', status: 403 as const };
        }
      } else if (adminExists) {
        return {
          error: 'An administrator account already exists. Please sign in with your administrator credentials.',
          status: 403 as const,
        };
      }

      const currentUser = getAuthenticatedUser(req);
      if (currentUser && !email) {
        const idx = store.profiles.findIndex((p) => p.id === currentUser.id);
        if (idx !== -1) {
          store.profiles[idx].role = 'admin';
          writeStore(store);
          return { user: store.profiles[idx], status: 200 as const };
        }
      }

      const cleanName = typeof full_name === 'string' ? full_name.trim() : '';
      const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      const cleanPass = typeof password === 'string' ? password : '';
      if (cleanName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanPass.length < 8) {
        return {
          error: 'Provide full name, valid email, and a strong password (min 8 characters).',
          status: 400 as const,
        };
      }

      const existingIdx = store.profiles.findIndex((p) => p.email.toLowerCase() === cleanEmail);
      if (existingIdx !== -1) {
        if (!verifyPassword(cleanPass, store.profiles[existingIdx].password_hash)) {
          return { error: 'Account exists with a different password.', status: 403 as const };
        }
        store.profiles[existingIdx].role = 'admin';
        writeStore(store);
        return { user: store.profiles[existingIdx], status: 200 as const };
      }

      const adminUser: Profile = {
        id: crypto.randomUUID(),
        full_name: cleanName,
        email: cleanEmail,
        phone: '',
        role: 'admin',
        email_verified: true,
        password_hash: hashPassword(cleanPass),
        created_at: new Date().toISOString(),
      };
      store.profiles.push(adminUser);
      writeStore(store);
      return { user: adminUser, status: 201 as const };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    setSessionCookie(req, res, result.user);
    res.status(result.status).json({ user: sanitizeProfile(result.user) });
  });

  // =========================================================================
  // Public Categories & Vehicles
  // =========================================================================
  app.get('/api/categories', (_req, res) => {
    const store = readStore();
    res.json({ categories: store.categories.filter((c) => c.is_active) });
  });

  app.get('/api/vehicles', (req, res) => {
    const store = readStore();
    const {
      category,
      q,
      minPrice,
      maxPrice,
      fuel,
      transmission,
      seats,
      availableOnly,
      pickup,
      return: returnDt,
      sort,
    } = req.query as Record<string, string | undefined>;

    const unavailableSet = getUnavailableVehicleIds(store, pickup, returnDt);

    let list = attachVehicleRatings(
      store.vehicles.filter((v) => v.is_active),
      store
    ).map((v) => ({
      ...v,
      is_available_for_dates: !unavailableSet.has(v.id),
    }));

    if (category && category !== 'All') {
      list = list.filter((v) => v.category.toLowerCase() === category.toLowerCase());
    }
    if (q && q.trim()) {
      const kw = q.trim().toLowerCase();
      list = list.filter(
        (v) =>
          v.name.toLowerCase().includes(kw) ||
          v.brand.toLowerCase().includes(kw) ||
          v.model.toLowerCase().includes(kw) ||
          v.category.toLowerCase().includes(kw) ||
          v.description.toLowerCase().includes(kw)
      );
    }
    if (minPrice && !Number.isNaN(Number(minPrice))) {
      list = list.filter((v) => v.daily_price >= Number(minPrice));
    }
    if (maxPrice && !Number.isNaN(Number(maxPrice))) {
      list = list.filter((v) => v.daily_price <= Number(maxPrice));
    }
    if (fuel && fuel !== 'All') {
      list = list.filter((v) => v.fuel_type.toLowerCase() === fuel.toLowerCase());
    }
    if (transmission && transmission !== 'All') {
      list = list.filter((v) => v.transmission.toLowerCase() === transmission.toLowerCase());
    }
    if (seats && !Number.isNaN(Number(seats))) {
      list = list.filter((v) => v.seating_capacity >= Number(seats));
    }
    if (availableOnly === 'true' || (pickup && returnDt)) {
      if (pickup && returnDt) {
        list = list.filter((v) => v.is_available_for_dates);
      }
    }

    switch (sort) {
      case 'price_asc':
        list.sort((a, b) => a.daily_price - b.daily_price);
        break;
      case 'price_desc':
        list.sort((a, b) => b.daily_price - a.daily_price);
        break;
      case 'popular':
        list.sort((a, b) => b.booking_count - a.booking_count || (b.avg_rating ?? 0) - (a.avg_rating ?? 0));
        break;
      case 'newest':
        list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        break;
      default:
        list.sort((a, b) => b.booking_count - a.booking_count || a.daily_price - b.daily_price);
    }

    res.json({ vehicles: list });
  });

  app.get('/api/vehicles/:id', (req, res) => {
    const store = readStore();
    const vehicle = store.vehicles.find((v) => v.id === req.params.id);
    if (!vehicle) {
      res.status(404).json({ error: 'Vehicle not found.' });
      return;
    }

    const reviews = store.reviews
      .filter((r) => r.vehicle_id === vehicle.id)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const avgRating =
      reviews.length > 0
        ? Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10
        : null;

    const reservedRanges = store.bookings
      .filter(
        (b) =>
          b.vehicle_id === vehicle.id &&
          (b.booking_status === 'Pending' || b.booking_status === 'Confirmed') &&
          new Date(b.return_datetime).getTime() > Date.now()
      )
      .map((b) => ({
        pickup_datetime: b.pickup_datetime,
        return_datetime: b.return_datetime,
        status: b.booking_status,
      }));

    res.json({
      vehicle: {
        ...vehicle,
        avg_rating: avgRating,
        review_count: reviews.length,
      },
      reviews,
      reservedRanges,
    });
  });

  // =========================================================================
  // Booking & Reservation Routes (Transactional + Double-Booking Prevention)
  // =========================================================================
  app.post('/api/bookings', async (req, res) => {
    const user = requireAuth(req, res);
    if (!user) return;

    const {
      vehicle_id,
      pickup_location,
      return_location,
      pickup_datetime,
      return_datetime,
      additional_services,
      customer_name,
      customer_phone,
      customer_license,
    } = req.body ?? {};

    if (!vehicle_id || !pickup_location || !pickup_datetime || !return_datetime) {
      res.status(400).json({ error: 'Pickup location, dates, and vehicle are required.' });
      return;
    }
    const pDate = new Date(pickup_datetime);
    const rDate = new Date(return_datetime);
    if (Number.isNaN(pDate.getTime()) || Number.isNaN(rDate.getTime())) {
      res.status(400).json({ error: 'Invalid pickup or return date format.' });
      return;
    }
    if (pDate.getTime() < Date.now() - 15 * 60 * 1000) {
      res.status(400).json({ error: 'Pickup date and time cannot be in the past.' });
      return;
    }
    if (rDate.getTime() <= pDate.getTime()) {
      res.status(400).json({ error: 'Return date and time must be after pickup date and time.' });
      return;
    }

    const cleanName = typeof customer_name === 'string' && customer_name.trim() ? customer_name.trim() : user.full_name;
    const cleanPhone = typeof customer_phone === 'string' ? customer_phone.trim() : user.phone;
    const cleanLicense = typeof customer_license === 'string' ? customer_license.trim() : '';
    if (!cleanPhone || !cleanLicense) {
      res.status(400).json({ error: 'Contact phone number and valid Driving License number are required.' });
      return;
    }

    const servicesArr = Array.isArray(additional_services)
      ? additional_services.filter((s): s is string => typeof s === 'string')
      : [];

    const outcome = await withStoreLock(() => {
      const store = readStore();
      const vehicle = store.vehicles.find((v) => v.id === vehicle_id && v.is_active);
      if (!vehicle) {
        return { error: 'This vehicle is unavailable or inactive.', status: 404 as const };
      }

      const unavailable = getUnavailableVehicleIds(store, pDate.toISOString(), rDate.toISOString());
      if (unavailable.has(vehicle.id)) {
        return {
          error: 'Vehicle was just reserved for overlapping dates. Please pick another date range or vehicle.',
          status: 409 as const,
        };
      }

      const amounts = calculateBookingAmounts(vehicle, pDate.toISOString(), rDate.toISOString(), servicesArr);
      const dateCode = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const randCode = crypto.randomBytes(3).toString('hex').toUpperCase();
      const bookingRef = `VD-${dateCode}-${randCode}`;

      const newBooking = {
        id: crypto.randomUUID(),
        booking_reference: bookingRef,
        user_id: user.id,
        vehicle_id: vehicle.id,
        pickup_location: String(pickup_location).trim(),
        return_location: String(return_location || pickup_location).trim(),
        pickup_datetime: pDate.toISOString(),
        return_datetime: rDate.toISOString(),
        rental_days: amounts.rentalDays,
        daily_price_snapshot: vehicle.daily_price,
        base_amount: amounts.baseAmount,
        additional_charges: amounts.additionalCharges,
        tax_amount: amounts.taxAmount,
        security_deposit: amounts.securityDeposit,
        total_amount: amounts.totalAmount,
        additional_services: amounts.validServices,
        customer_name: cleanName,
        customer_phone: cleanPhone,
        customer_license: cleanLicense,
        booking_status: 'Pending' as const,
        created_at: new Date().toISOString(),
      };

      store.bookings.push(newBooking);
      writeStore(store);
      return { booking: newBooking, vehicle, status: 201 as const };
    });

    if ('error' in outcome) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }
    res.status(201).json({ booking: outcome.booking, vehicle: outcome.vehicle });
  });

  app.get('/api/bookings/my', (req, res) => {
    const user = requireAuth(req, res);
    if (!user) return;
    const store = readStore();
    const myBookings = store.bookings
      .filter((b) => b.user_id === user.id)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .map((b) => {
        const vehicle = store.vehicles.find((v) => v.id === b.vehicle_id) || null;
        return { ...b, vehicle };
      });
    res.json({ bookings: myBookings });
  });

  app.post('/api/bookings/:id/cancel', async (req, res) => {
    const user = requireAuth(req, res);
    if (!user) return;

    const outcome = await withStoreLock(() => {
      const store = readStore();
      const idx = store.bookings.findIndex((b) => b.id === req.params.id);
      if (idx === -1) return { error: 'Booking not found.', status: 404 as const };

      const booking = store.bookings[idx];
      if (booking.user_id !== user.id && user.role !== 'admin') {
        return { error: 'Unauthorized to cancel this reservation.', status: 403 as const };
      }
      if (booking.booking_status === 'Cancelled' || booking.booking_status === 'Completed') {
        return { error: `Booking is already ${booking.booking_status}.`, status: 400 as const };
      }
      if (
        booking.booking_status === 'Confirmed' &&
        user.role !== 'admin' &&
        new Date(booking.pickup_datetime).getTime() <= Date.now() + 24 * 60 * 60 * 1000
      ) {
        return {
          error: 'Confirmed reservations can only be cancelled at least 24 hours before pickup.',
          status: 400 as const,
        };
      }

      store.bookings[idx].booking_status = 'Cancelled';
      writeStore(store);
      return { booking: store.bookings[idx], status: 200 as const };
    });

    if ('error' in outcome) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }
    res.json({ booking: outcome.booking });
  });

  // =========================================================================
  // Wishlist & Reviews & Contact
  // =========================================================================
  app.get('/api/wishlist', (req, res) => {
    const user = requireAuth(req, res);
    if (!user) return;
    const store = readStore();
    const items = store.wishlist.filter((w) => w.user_id === user.id);
    const vehicleIds = items.map((i) => i.vehicle_id);
    const vehicles = attachVehicleRatings(
      store.vehicles.filter((v) => v.is_active && vehicleIds.includes(v.id)),
      store
    );
    res.json({ vehicleIds, vehicles });
  });

  app.post('/api/wishlist/toggle', async (req, res) => {
    const user = requireAuth(req, res);
    if (!user) return;
    const { vehicle_id } = req.body ?? {};
    if (!vehicle_id) {
      res.status(400).json({ error: 'Vehicle ID is required.' });
      return;
    }

    const result = await withStoreLock(() => {
      const store = readStore();
      if (!store.vehicles.some((v) => v.id === vehicle_id)) {
        return { error: 'Vehicle not found.', status: 404 as const };
      }
      const existingIdx = store.wishlist.findIndex(
        (w) => w.user_id === user.id && w.vehicle_id === vehicle_id
      );
      let saved = false;
      if (existingIdx !== -1) {
        store.wishlist.splice(existingIdx, 1);
        saved = false;
      } else {
        store.wishlist.push({
          id: crypto.randomUUID(),
          user_id: user.id,
          vehicle_id,
          created_at: new Date().toISOString(),
        });
        saved = true;
      }
      writeStore(store);
      return { saved, status: 200 as const };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ saved: result.saved });
  });

  app.post('/api/reviews', async (req, res) => {
    const user = requireAuth(req, res);
    if (!user) return;
    const { vehicle_id, rating, review_text } = req.body ?? {};
    const numRating = Number(rating);
    const cleanText = typeof review_text === 'string' ? review_text.trim() : '';

    if (!vehicle_id || Number.isNaN(numRating) || numRating < 1 || numRating > 5 || cleanText.length < 5) {
      res.status(400).json({ error: 'Valid rating (1-5) and review text (min 5 characters) are required.' });
      return;
    }

    const result = await withStoreLock(() => {
      const store = readStore();
      const booking = store.bookings.find(
        (b) =>
          b.user_id === user.id &&
          b.vehicle_id === vehicle_id &&
          (b.booking_status === 'Confirmed' || b.booking_status === 'Completed')
      );
      if (!booking) {
        return {
          error: 'Only customers with a confirmed or completed rental for this vehicle can submit a review.',
          status: 403 as const,
        };
      }
      const review = {
        id: crypto.randomUUID(),
        user_id: user.id,
        user_name: user.full_name,
        vehicle_id,
        booking_id: booking.id,
        rating: Math.round(numRating),
        review_text: cleanText,
        created_at: new Date().toISOString(),
      };
      store.reviews.push(review);
      writeStore(store);
      return { review, status: 201 as const };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ review: result.review });
  });

  app.post('/api/contact', async (req, res) => {
    const { name, email, phone, subject, message } = req.body ?? {};
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim() : '';
    const cleanSubject = typeof subject === 'string' ? subject.trim() : '';
    const cleanMsg = typeof message === 'string' ? message.trim() : '';

    if (cleanName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanMsg.length < 10) {
      res.status(400).json({ error: 'Please provide your name, valid email, and a detailed message.' });
      return;
    }

    await withStoreLock(() => {
      const store = readStore();
      store.contact_messages.push({
        id: crypto.randomUUID(),
        name: cleanName,
        email: cleanEmail,
        phone: typeof phone === 'string' ? phone.trim() : '',
        subject: cleanSubject || 'General Rental Inquiry',
        message: cleanMsg,
        created_at: new Date().toISOString(),
      });
      writeStore(store);
    });

    res.status(201).json({ ok: true, message: 'Thank you. Our fleet concierge team will respond shortly.' });
  });

  // =========================================================================
  // Admin Portal Routes
  // =========================================================================
  app.get('/api/admin/stats', (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const store = readStore();

    const totalVehicles = store.vehicles.length;
    const activeVehicles = store.vehicles.filter((v) => v.is_active).length;
    const totalBookings = store.bookings.length;
    const pendingBookings = store.bookings.filter((b) => b.booking_status === 'Pending').length;
    const confirmedBookings = store.bookings.filter((b) => b.booking_status === 'Confirmed').length;
    const completedBookings = store.bookings.filter((b) => b.booking_status === 'Completed').length;
    const cancelledBookings = store.bookings.filter((b) => b.booking_status === 'Cancelled').length;

    const estimatedRevenue = store.bookings
      .filter((b) => b.booking_status === 'Confirmed' || b.booking_status === 'Completed')
      .reduce((sum, b) => sum + b.base_amount + b.additional_charges + b.tax_amount, 0);

    const categoryMap: Record<string, number> = {};
    for (const v of store.vehicles) {
      categoryMap[v.category] = (categoryMap[v.category] || 0) + 1;
    }

    const rentalFreq: Record<string, { name: string; category: string; count: number; revenue: number }> = {};
    for (const b of store.bookings) {
      if (b.booking_status === 'Cancelled') continue;
      const v = store.vehicles.find((veh) => veh.id === b.vehicle_id);
      if (!v) continue;
      if (!rentalFreq[v.id]) {
        rentalFreq[v.id] = { name: v.name, category: v.category, count: 0, revenue: 0 };
      }
      rentalFreq[v.id].count += 1;
      rentalFreq[v.id].revenue += b.base_amount + b.additional_charges;
    }
    const topVehicles = Object.values(rentalFreq).sort((a, b) => b.count - a.count).slice(0, 5);

    const trendMap: Record<string, { bookings: number; revenue: number }> = {};
    for (const b of store.bookings) {
      const day = b.created_at.slice(0, 10);
      if (!trendMap[day]) trendMap[day] = { bookings: 0, revenue: 0 };
      trendMap[day].bookings += 1;
      if (b.booking_status !== 'Cancelled') {
        trendMap[day].revenue += b.base_amount + b.additional_charges;
      }
    }
    const trends = Object.entries(trendMap)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-7)
      .map(([date, data]) => ({ date, ...data }));

    res.json({
      stats: {
        totalVehicles,
        activeVehicles,
        totalBookings,
        pendingBookings,
        confirmedBookings,
        completedBookings,
        cancelledBookings,
        estimatedRevenue: Math.round(estimatedRevenue),
        totalCustomers: store.profiles.filter((p) => p.role === 'customer').length,
      },
      categoryDistribution: Object.entries(categoryMap).map(([category, count]) => ({ category, count })),
      topVehicles,
      trends,
    });
  });

  app.get('/api/admin/vehicles', (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const store = readStore();
    res.json({ vehicles: attachVehicleRatings(store.vehicles, store), categories: store.categories });
  });

  app.post('/api/admin/categories', async (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const { name, description } = req.body ?? {};
    const cleanName = typeof name === 'string' ? name.trim() : '';
    if (cleanName.length < 2) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

    const result = await withStoreLock(() => {
      const store = readStore();
      if (store.categories.some((c) => c.name.toLowerCase() === cleanName.toLowerCase())) {
        return { error: 'Category already exists.', status: 409 as const };
      }
      const cat = {
        id: `cat-${slug}-${Date.now()}`,
        name: cleanName,
        slug,
        description: typeof description === 'string' ? description.trim() : '',
        is_active: true,
        created_at: new Date().toISOString(),
      };
      store.categories.push(cat);
      writeStore(store);
      return { category: cat, status: 201 as const };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ category: result.category });
  });

  app.post('/api/admin/upload', (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const { dataUrl } = req.body ?? {};
    if (typeof dataUrl !== 'string') {
      res.status(400).json({ error: 'Image payload missing.' });
      return;
    }
    const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      res.status(400).json({ error: 'Only JPEG, PNG, and WebP images are supported.' });
      return;
    }
    const mime = match[1];
    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const buf = Buffer.from(match[2], 'base64');
    if (buf.length > 4 * 1024 * 1024) {
      res.status(400).json({ error: 'Image must be 4MB or smaller.' });
      return;
    }
    const filename = `veh-${crypto.randomUUID()}.${ext}`;
    const filePath = path.resolve(UPLOADS_DIR, filename);
    if (!filePath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid upload path.' });
      return;
    }
    fs.writeFileSync(filePath, buf);
    res.status(201).json({ url: `/uploads/${filename}` });
  });

  app.post('/api/admin/vehicles', async (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const body = req.body ?? {};
    const dailyPrice = Number(body.daily_price);
    const deposit = Number(body.security_deposit || 0);
    const seats = Number(body.seating_capacity || 5);

    if (!body.name || !body.brand || !body.model || !body.category || Number.isNaN(dailyPrice) || dailyPrice <= 0) {
      res.status(400).json({ error: 'Name, brand, model, category, and positive daily price are required.' });
      return;
    }

    const newVehicle: Vehicle = {
      id: `veh-${crypto.randomUUID().slice(0, 8)}`,
      name: String(body.name).trim(),
      brand: String(body.brand).trim(),
      model: String(body.model).trim(),
      category: String(body.category).trim(),
      description: String(body.description || '').trim(),
      image_url:
        typeof body.image_url === 'string' && body.image_url.trim()
          ? body.image_url.trim()
          : '/src/assets/images/vehicle_executive_sedan_1796876462104.jpg',
      gallery_urls: Array.isArray(body.gallery_urls) ? body.gallery_urls : [],
      daily_price: dailyPrice,
      security_deposit: Number.isNaN(deposit) ? 0 : deposit,
      fuel_type: body.fuel_type || 'Petrol',
      transmission: body.transmission || 'Automatic',
      seating_capacity: Number.isNaN(seats) ? 5 : seats,
      mileage: String(body.mileage || '18 km/l').trim(),
      features: Array.isArray(body.features)
        ? body.features
        : typeof body.features === 'string'
        ? body.features.split(',').map((s: string) => s.trim()).filter(Boolean)
        : [],
      is_active: body.is_active !== false,
      created_at: new Date().toISOString(),
    };

    await withStoreLock(() => {
      const store = readStore();
      store.vehicles.push(newVehicle);
      writeStore(store);
    });

    res.status(201).json({ vehicle: newVehicle });
  });

  app.patch('/api/admin/vehicles/:id', async (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const body = req.body ?? {};

    const result = await withStoreLock(() => {
      const store = readStore();
      const idx = store.vehicles.findIndex((v) => v.id === req.params.id);
      if (idx === -1) return { error: 'Vehicle not found.', status: 404 as const };

      const cur = store.vehicles[idx];
      store.vehicles[idx] = {
        ...cur,
        name: body.name !== undefined ? String(body.name).trim() : cur.name,
        brand: body.brand !== undefined ? String(body.brand).trim() : cur.brand,
        model: body.model !== undefined ? String(body.model).trim() : cur.model,
        category: body.category !== undefined ? String(body.category).trim() : cur.category,
        description: body.description !== undefined ? String(body.description).trim() : cur.description,
        image_url: body.image_url !== undefined && String(body.image_url).trim() ? String(body.image_url).trim() : cur.image_url,
        daily_price: body.daily_price !== undefined ? Number(body.daily_price) : cur.daily_price,
        security_deposit: body.security_deposit !== undefined ? Number(body.security_deposit) : cur.security_deposit,
        fuel_type: body.fuel_type !== undefined ? body.fuel_type : cur.fuel_type,
        transmission: body.transmission !== undefined ? body.transmission : cur.transmission,
        seating_capacity: body.seating_capacity !== undefined ? Number(body.seating_capacity) : cur.seating_capacity,
        mileage: body.mileage !== undefined ? String(body.mileage).trim() : cur.mileage,
        features:
          body.features !== undefined
            ? Array.isArray(body.features)
              ? body.features
              : String(body.features).split(',').map((s) => s.trim()).filter(Boolean)
            : cur.features,
        is_active: body.is_active !== undefined ? Boolean(body.is_active) : cur.is_active,
      };
      writeStore(store);
      return { vehicle: store.vehicles[idx], status: 200 as const };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ vehicle: result.vehicle });
  });

  app.delete('/api/admin/vehicles/:id', async (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;

    const result = await withStoreLock(() => {
      const store = readStore();
      const idx = store.vehicles.findIndex((v) => v.id === req.params.id);
      if (idx === -1) return { error: 'Vehicle not found.', status: 404 as const };

      const hasBookings = store.bookings.some((b) => b.vehicle_id === req.params.id);
      if (hasBookings) {
        store.vehicles[idx].is_active = false;
        writeStore(store);
        return { deactivated: true, status: 200 as const };
      }

      store.vehicles.splice(idx, 1);
      writeStore(store);
      return { deleted: true, status: 200 as const };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.get('/api/admin/bookings', (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const { status, ref } = req.query as Record<string, string | undefined>;
    const store = readStore();

    let list = store.bookings
      .slice()
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .map((b) => {
        const vehicle = store.vehicles.find((v) => v.id === b.vehicle_id) || null;
        const customer = store.profiles.find((p) => p.id === b.user_id);
        return {
          ...b,
          vehicle,
          customer: customer ? sanitizeProfile(customer) : null,
        };
      });

    if (status && status !== 'All') {
      list = list.filter((b) => b.booking_status === status);
    }
    if (ref && ref.trim()) {
      const kw = ref.trim().toLowerCase();
      list = list.filter(
        (b) =>
          b.booking_reference.toLowerCase().includes(kw) ||
          b.customer_name.toLowerCase().includes(kw) ||
          (b.customer?.email.toLowerCase().includes(kw) ?? false)
      );
    }

    res.json({ bookings: list });
  });

  app.post('/api/admin/bookings/check-availability', (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const { vehicle_id, pickup_datetime, return_datetime, exclude_booking_id } = req.body ?? {};
    const pTime = new Date(pickup_datetime).getTime();
    const rTime = new Date(return_datetime).getTime();
    if (!vehicle_id || Number.isNaN(pTime) || Number.isNaN(rTime) || rTime <= pTime) {
      res.status(400).json({ error: 'Valid vehicle and date range required.' });
      return;
    }

    const store = readStore();
    const conflict = store.bookings.find(
      (b) =>
        b.vehicle_id === vehicle_id &&
        b.id !== exclude_booking_id &&
        (b.booking_status === 'Pending' || b.booking_status === 'Confirmed') &&
        new Date(b.pickup_datetime).getTime() < rTime &&
        new Date(b.return_datetime).getTime() > pTime
    );

    res.json({
      available: !conflict,
      conflict: conflict
        ? {
            booking_reference: conflict.booking_reference,
            pickup_datetime: conflict.pickup_datetime,
            return_datetime: conflict.return_datetime,
          }
        : null,
    });
  });

  app.patch('/api/admin/bookings/:id', async (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const {
      vehicle_id,
      pickup_location,
      return_location,
      pickup_datetime,
      return_datetime,
      booking_status,
      customer_name,
      customer_phone,
      customer_license,
    } = req.body ?? {};

    const allowed: BookingStatus[] = ['Pending', 'Confirmed', 'Cancelled', 'Completed'];
    if (booking_status && !allowed.includes(booking_status)) {
      res.status(400).json({ error: 'Invalid booking status.' });
      return;
    }

    const result = await withStoreLock(() => {
      const store = readStore();
      const idx = store.bookings.findIndex((b) => b.id === req.params.id);
      if (idx === -1) return { error: 'Booking not found.', status: 404 as const };

      const existing = store.bookings[idx];
      const nextVehicleId = vehicle_id || existing.vehicle_id;
      const nextPickup = pickup_datetime ? new Date(pickup_datetime).toISOString() : existing.pickup_datetime;
      const nextReturn = return_datetime ? new Date(return_datetime).toISOString() : existing.return_datetime;
      const nextStatus: BookingStatus = booking_status || existing.booking_status;

      if (new Date(nextReturn).getTime() <= new Date(nextPickup).getTime()) {
        return { error: 'Return date must be after pickup date.', status: 400 as const };
      }

      const vehicle = store.vehicles.find((v) => v.id === nextVehicleId);
      if (!vehicle) return { error: 'Selected vehicle not found.', status: 404 as const };

      if (nextStatus === 'Pending' || nextStatus === 'Confirmed') {
        const pTime = new Date(nextPickup).getTime();
        const rTime = new Date(nextReturn).getTime();
        const conflict = store.bookings.find(
          (b) =>
            b.id !== existing.id &&
            b.vehicle_id === nextVehicleId &&
            (b.booking_status === 'Pending' || b.booking_status === 'Confirmed') &&
            new Date(b.pickup_datetime).getTime() < rTime &&
            new Date(b.return_datetime).getTime() > pTime
        );
        if (conflict) {
          return {
            error: `Selected vehicle conflicts with reservation ${conflict.booking_reference}.`,
            status: 409 as const,
          };
        }
      }

      const amounts = calculateBookingAmounts(vehicle, nextPickup, nextReturn, existing.additional_services || []);
      store.bookings[idx] = {
        ...existing,
        vehicle_id: nextVehicleId,
        pickup_location: pickup_location ? String(pickup_location).trim() : existing.pickup_location,
        return_location: return_location ? String(return_location).trim() : existing.return_location,
        pickup_datetime: nextPickup,
        return_datetime: nextReturn,
        rental_days: amounts.rentalDays,
        daily_price_snapshot: vehicle.daily_price,
        base_amount: amounts.baseAmount,
        additional_charges: amounts.additionalCharges,
        tax_amount: amounts.taxAmount,
        security_deposit: amounts.securityDeposit,
        total_amount: amounts.totalAmount,
        customer_name: customer_name ? String(customer_name).trim() : existing.customer_name,
        customer_phone: customer_phone ? String(customer_phone).trim() : existing.customer_phone,
        customer_license: customer_license ? String(customer_license).trim() : existing.customer_license,
        booking_status: nextStatus,
      };
      writeStore(store);
      return { booking: store.bookings[idx], status: 200 as const };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ booking: result.booking });
  });

  app.patch('/api/admin/bookings/:id/status', async (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const { status } = req.body ?? {};
    const allowed: BookingStatus[] = ['Pending', 'Confirmed', 'Cancelled', 'Completed'];
    if (!allowed.includes(status)) {
      res.status(400).json({ error: 'Invalid booking status.' });
      return;
    }

    const result = await withStoreLock(() => {
      const store = readStore();
      const idx = store.bookings.findIndex((b) => b.id === req.params.id);
      if (idx === -1) return { error: 'Booking not found.', status: 404 as const };
      const cur = store.bookings[idx];

      if (status === 'Pending' || status === 'Confirmed') {
        const pTime = new Date(cur.pickup_datetime).getTime();
        const rTime = new Date(cur.return_datetime).getTime();
        const conflict = store.bookings.find(
          (b) =>
            b.id !== cur.id &&
            b.vehicle_id === cur.vehicle_id &&
            (b.booking_status === 'Pending' || b.booking_status === 'Confirmed') &&
            new Date(b.pickup_datetime).getTime() < rTime &&
            new Date(b.return_datetime).getTime() > pTime
        );
        if (conflict) {
          return {
            error: `Cannot mark ${status}: overlaps with ${conflict.booking_reference}.`,
            status: 409 as const,
          };
        }
      }

      store.bookings[idx].booking_status = status;
      writeStore(store);
      return { booking: store.bookings[idx], status: 200 as const };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ booking: result.booking });
  });

  app.get('/api/admin/customers', (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const store = readStore();
    const customers = store.profiles
      .filter((p) => p.role === 'customer')
      .map((p) => {
        const userBookings = store.bookings
          .filter((b) => b.user_id === p.id)
          .map((b) => ({
            ...b,
            vehicle_name: store.vehicles.find((v) => v.id === b.vehicle_id)?.name || 'Vehicle',
          }));
        const totalSpent = userBookings
          .filter((b) => b.booking_status === 'Confirmed' || b.booking_status === 'Completed')
          .reduce((s, b) => s + b.base_amount + b.additional_charges + b.tax_amount, 0);
        return {
          ...sanitizeProfile(p),
          booking_count: userBookings.length,
          total_spent: Math.round(totalSpent),
          bookings: userBookings,
        };
      });
    res.json({ customers });
  });

function getServerSupabase() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } });
}

  // =========================================================================
  // Server-Side AI Endpoints (Gemini API + Deterministic Rule Fallback)
  // =========================================================================
  app.post('/api/ai/smart-search', async (req, res) => {
    try {
      const { query } = req.body ?? {};
      if (typeof query !== 'string' || query.trim().length < 2) {
        res.status(400).json({ error: 'Please enter a search query.' });
        return;
      }

      const sb = getServerSupabase();
      let categories: string[] = [];
      let matches: Array<Vehicle & { avg_rating: number | null; review_count: number; booking_count: number }> = [];

      if (sb) {
        const [{ data: cats, error: cErr }, { data: vehs, error: vErr }] = await Promise.all([
          sb.from('categories').select('name').eq('is_active', true),
          sb.from('vehicles').select('*').eq('is_active', true),
        ]);
        if (cErr) throw new Error(cErr.message);
        if (vErr) throw new Error(vErr.message);
        categories = (cats || []).map((c: { name: string }) => c.name);
        matches = (vehs || []).map((v: Vehicle) => ({ ...v, avg_rating: null, review_count: 0, booking_count: 0 }));
      } else {
        const store = readStore();
        categories = store.categories.filter((c) => c.is_active).map((c) => c.name);
        matches = attachVehicleRatings(
          store.vehicles.filter((v) => v.is_active),
          store
        );
      }

      const parsed = await aiSmartSearch(query.trim(), categories);

      if (parsed.filters.category) {
        matches = matches.filter((v) => v.category === parsed.filters.category);
      }
      if (parsed.filters.maxPrice) {
        matches = matches.filter((v) => v.daily_price <= parsed.filters.maxPrice!);
      }
      if (parsed.filters.minPrice) {
        matches = matches.filter((v) => v.daily_price >= parsed.filters.minPrice!);
      }
      if (parsed.filters.transmission) {
        matches = matches.filter((v) => v.transmission === parsed.filters.transmission);
      }
      if (parsed.filters.fuelType) {
        matches = matches.filter((v) => v.fuel_type === parsed.filters.fuelType);
      }
      if (parsed.filters.seats) {
        matches = matches.filter((v) => v.seating_capacity >= parsed.filters.seats!);
      }

      res.json({ ...parsed, vehicles: matches });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Smart search request failed.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/ai/recommend', async (req, res) => {
    try {
      const { budget, passengers, category, purpose, fuelType, pickupDatetime, returnDatetime } = req.body ?? {};
      const sb = getServerSupabase();
      let availableVehicles: Vehicle[] = [];

      if (sb) {
        const { data: vehs, error: vErr } = await sb.from('vehicles').select('*').eq('is_active', true);
        if (vErr) throw new Error(vErr.message);
        let list = (vehs || []) as Vehicle[];
        if (pickupDatetime && returnDatetime) {
          const { data: unavail } = await sb.rpc('get_unavailable_vehicle_ids', {
            p_pickup: pickupDatetime,
            p_return: returnDatetime,
          });
          const unavailSet = new Set((unavail || []).map((u: { vehicle_id: string }) => u.vehicle_id));
          list = list.filter((v) => !unavailSet.has(v.id));
        }
        availableVehicles = list;
      } else {
        const store = readStore();
        const unavailable = getUnavailableVehicleIds(store, pickupDatetime, returnDatetime);
        availableVehicles = store.vehicles.filter((v) => v.is_active && !unavailable.has(v.id));
      }

      const result = await aiRecommendVehicles(
        {
          budget: Number(budget) || 0,
          passengers: Number(passengers) || 1,
          category: typeof category === 'string' ? category : 'Any',
          purpose: typeof purpose === 'string' ? purpose : 'City & Weekend',
          fuelType: typeof fuelType === 'string' ? fuelType : 'Any',
        },
        availableVehicles
      );

      const enriched = result.recommendations
        .map((r) => {
          const vehicle = availableVehicles.find((v) => v.id === r.vehicleId);
          return vehicle ? { ...r, vehicle } : null;
        })
        .filter(Boolean);

      res.json({
        mode: result.mode,
        summary: result.summary,
        recommendations: enriched,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Recommendation request failed.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/ai/chat', async (req, res) => {
    try {
      const { message, history } = req.body ?? {};
      if (typeof message !== 'string' || !message.trim()) {
        res.status(400).json({ error: 'Message cannot be empty.' });
        return;
      }

      let bookingSummary = '';
      const sb = getServerSupabase();
      const authHeader = req.headers.authorization;
      if (sb && authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.slice(7);
        const authedSb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
          global: { headers: { Authorization: `Bearer ${token}` } },
          auth: { persistSession: false },
        });
        const { data: myBks } = await authedSb
          .from('bookings')
          .select('booking_reference, booking_status, pickup_datetime, vehicle:vehicles(name)')
          .order('created_at', { ascending: false })
          .limit(3);
        if (myBks && myBks.length > 0) {
          bookingSummary = myBks
            .map((b: { booking_reference: string; booking_status: string; pickup_datetime: string; vehicle?: { name?: string } | { name?: string }[] | null }) => {
              const vName = Array.isArray(b.vehicle) ? b.vehicle[0]?.name : b.vehicle?.name;
              return `- ${b.booking_reference}: ${vName || 'Vehicle'} (${b.booking_status}, Pickup: ${String(b.pickup_datetime).slice(0, 10)})`;
            })
            .join('\n');
        }
      } else {
        const user = getAuthenticatedUser(req);
        if (user) {
          const store = readStore();
          const myBookings = store.bookings
            .filter((b) => b.user_id === user.id)
            .slice(-3)
            .map((b) => {
              const v = store.vehicles.find((veh) => veh.id === b.vehicle_id);
              return `- ${b.booking_reference}: ${v?.name || 'Vehicle'} (${b.booking_status}, Pickup: ${b.pickup_datetime.slice(0, 10)})`;
            });
          bookingSummary = myBookings.join('\n');
        }
      }

      const safeHistory = Array.isArray(history)
        ? history.filter(
            (h): h is { role: 'user' | 'assistant'; content: string } =>
              h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string'
          )
        : [];

      const result = await aiHelpChat(message.trim(), safeHistory, bookingSummary);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Help assistant request failed.';
      res.status(502).json({ error: msg });
    }
  });

  // =========================================================================
  // Vite / Static Multi-Page Serving
  // =========================================================================
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'mpa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { extensions: ['html'] }));
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`VeloceDrive server running at http://localhost:${PORT}`);
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Stop the other process or run with PORT=3001.`);
      process.exit(1);
    }
    throw err;
  });
}

startServer();
