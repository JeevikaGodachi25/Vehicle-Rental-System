-- ============================================================================
-- VeloceDrive Vehicle Rental System - Complete Supabase PostgreSQL Schema
-- Execute this script in your Supabase Project -> SQL Editor
-- ============================================================================

-- 1. Extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- ============================================================================
-- 2. Tables
-- ============================================================================

-- Table 1: profiles (extends auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Table 1b: categories (allows administrators to manage/add vehicle categories)
CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  description TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Table 2: vehicles
CREATE TABLE IF NOT EXISTS public.vehicles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  brand TEXT NOT NULL,
  model TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL,
  gallery_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  daily_price NUMERIC(10, 2) NOT NULL CHECK (daily_price > 0),
  security_deposit NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (security_deposit >= 0),
  fuel_type TEXT NOT NULL CHECK (fuel_type IN ('Petrol', 'Diesel', 'Electric', 'Hybrid', 'CNG')),
  transmission TEXT NOT NULL CHECK (transmission IN ('Automatic', 'Manual')),
  seating_capacity INTEGER NOT NULL CHECK (seating_capacity > 0),
  mileage TEXT NOT NULL DEFAULT '',
  features JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Table 3: bookings
CREATE TABLE IF NOT EXISTS public.bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_reference TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  vehicle_id UUID NOT NULL REFERENCES public.vehicles(id) ON DELETE RESTRICT,
  pickup_location TEXT NOT NULL,
  return_location TEXT NOT NULL,
  pickup_datetime TIMESTAMPTZ NOT NULL,
  return_datetime TIMESTAMPTZ NOT NULL,
  rental_days INTEGER NOT NULL CHECK (rental_days > 0),
  daily_price_snapshot NUMERIC(10, 2) NOT NULL CHECK (daily_price_snapshot > 0),
  base_amount NUMERIC(10, 2) NOT NULL CHECK (base_amount >= 0),
  additional_charges NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (additional_charges >= 0),
  tax_amount NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  security_deposit NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (security_deposit >= 0),
  total_amount NUMERIC(10, 2) NOT NULL CHECK (total_amount >= 0),
  additional_services JSONB NOT NULL DEFAULT '[]'::jsonb,
  customer_name TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  customer_license TEXT NOT NULL DEFAULT '',
  booking_status TEXT NOT NULL DEFAULT 'Pending' CHECK (booking_status IN ('Pending', 'Confirmed', 'Cancelled', 'Completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT bookings_valid_dates CHECK (return_datetime > pickup_datetime)
);

-- Database-level Exclusion Constraint preventing overlapping Pending/Confirmed bookings
ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS bookings_no_overlap;
ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_no_overlap
  EXCLUDE USING gist (
    vehicle_id WITH =,
    tstzrange(pickup_datetime, return_datetime, '[)') WITH &&
  )
  WHERE (booking_status IN ('Pending', 'Confirmed'));

-- Table 4: reviews
CREATE TABLE IF NOT EXISTS public.reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  vehicle_id UUID NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  booking_id UUID REFERENCES public.bookings(id) ON DELETE SET NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  review_text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Table 5: wishlist
CREATE TABLE IF NOT EXISTS public.wishlist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  vehicle_id UUID NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, vehicle_id)
);

-- Table 6: contact_messages
CREATE TABLE IF NOT EXISTS public.contact_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT DEFAULT '',
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 3. Indexes
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_vehicles_category_active ON public.vehicles (category, is_active);
CREATE INDEX IF NOT EXISTS idx_vehicles_price ON public.vehicles (daily_price);
CREATE INDEX IF NOT EXISTS idx_bookings_vehicle_dates ON public.bookings (vehicle_id, pickup_datetime, return_datetime);
CREATE INDEX IF NOT EXISTS idx_bookings_user_id ON public.bookings (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bookings_reference ON public.bookings (booking_reference);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON public.bookings (booking_status);
CREATE INDEX IF NOT EXISTS idx_reviews_vehicle ON public.reviews (vehicle_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wishlist_user ON public.wishlist (user_id);

-- ============================================================================
-- 4. Security Helper Functions & Triggers
-- ============================================================================

-- Helper: Check if current authenticated user is an admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
$$;

-- Trigger: Automatically create profile on new auth.users registration (always 'customer')
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email, phone, role)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''), split_part(NEW.email, '@', 1)),
    NEW.email,
    COALESCE(NEW.raw_user_meta_data ->> 'phone', ''),
    'customer'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Trigger: Prevent non-admin users from escalating their role in profiles
CREATE OR REPLACE FUNCTION public.prevent_role_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: role cannot be modified by customer.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_profile_role ON public.profiles;
CREATE TRIGGER guard_profile_role
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_role_escalation();

-- ============================================================================
-- 5. Transactional Server-Side Reservation & Availability Functions
-- ============================================================================

-- Search available vehicle IDs for a date range
CREATE OR REPLACE FUNCTION public.get_unavailable_vehicle_ids(
  p_pickup TIMESTAMPTZ,
  p_return TIMESTAMPTZ
)
RETURNS TABLE (vehicle_id UUID)
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT b.vehicle_id
  FROM public.bookings b
  WHERE b.booking_status IN ('Pending', 'Confirmed')
    AND b.pickup_datetime < p_return
    AND b.return_datetime > p_pickup;
$$;

-- Public-safe non-PII reserved date ranges for a vehicle
CREATE OR REPLACE FUNCTION public.get_vehicle_reserved_ranges(p_vehicle_id UUID)
RETURNS TABLE (
  pickup_datetime TIMESTAMPTZ,
  return_datetime TIMESTAMPTZ,
  status TEXT
)
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.pickup_datetime, b.return_datetime, b.booking_status AS status
  FROM public.bookings b
  WHERE b.vehicle_id = p_vehicle_id
    AND b.booking_status IN ('Pending', 'Confirmed')
    AND b.return_datetime > NOW()
  ORDER BY b.pickup_datetime ASC;
$$;

-- Check if any administrator already exists (boolean only, no PII exposed)
CREATE OR REPLACE FUNCTION public.has_any_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE role = 'admin');
$$;

-- One-time first-run administrator bootstrap for the currently authenticated user
CREATE OR REPLACE FUNCTION public.bootstrap_first_admin()
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_profile public.profiles%ROWTYPE;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Please sign in first to claim administrator access.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE role = 'admin') THEN
    RAISE EXCEPTION 'An administrator already exists for this project.';
  END IF;

  INSERT INTO public.profiles (id, full_name, email, phone, role)
  SELECT
    u.id,
    COALESCE(NULLIF(TRIM(u.raw_user_meta_data ->> 'full_name'), ''), split_part(u.email, '@', 1)),
    u.email,
    COALESCE(u.raw_user_meta_data ->> 'phone', ''),
    'admin'
  FROM auth.users u
  WHERE u.id = v_user_id
  ON CONFLICT (id) DO UPDATE SET role = 'admin'
  RETURNING * INTO v_profile;

  RETURN v_profile;
END;
$$;

-- Transaction-safe booking creation with server-side price calculation & double-booking prevention
CREATE OR REPLACE FUNCTION public.create_booking_safe(
  p_vehicle_id UUID,
  p_pickup_location TEXT,
  p_return_location TEXT,
  p_pickup_datetime TIMESTAMPTZ,
  p_return_datetime TIMESTAMPTZ,
  p_additional_services JSONB DEFAULT '[]'::jsonb,
  p_customer_name TEXT DEFAULT '',
  p_customer_phone TEXT DEFAULT '',
  p_customer_license TEXT DEFAULT ''
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_vehicle public.vehicles%ROWTYPE;
  v_days INTEGER;
  v_base NUMERIC(10, 2);
  v_addons NUMERIC(10, 2) := 0;
  v_tax NUMERIC(10, 2);
  v_total NUMERIC(10, 2);
  v_ref TEXT;
  v_booking public.bookings%ROWTYPE;
  v_service TEXT;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to create a reservation.';
  END IF;

  -- Ensure profile row exists even if user registered before trigger setup
  INSERT INTO public.profiles (id, full_name, email, phone, role)
  SELECT
    u.id,
    COALESCE(NULLIF(TRIM(p_customer_name), ''), NULLIF(TRIM(u.raw_user_meta_data ->> 'full_name'), ''), split_part(u.email, '@', 1)),
    u.email,
    COALESCE(NULLIF(TRIM(p_customer_phone), ''), u.raw_user_meta_data ->> 'phone', ''),
    'customer'
  FROM auth.users u
  WHERE u.id = v_user_id
  ON CONFLICT (id) DO NOTHING;

  IF p_return_datetime <= p_pickup_datetime THEN
    RAISE EXCEPTION 'Return date and time must be after pickup date and time.';
  END IF;

  IF p_pickup_datetime < (NOW() - INTERVAL '15 minutes') THEN
    RAISE EXCEPTION 'Pickup date cannot be in the past.';
  END IF;

  -- Advisory transaction lock scoped to vehicle ID to serialize concurrent bookings
  PERFORM pg_advisory_xact_lock(hashtext(p_vehicle_id::text));

  SELECT * INTO v_vehicle
  FROM public.vehicles
  WHERE id = p_vehicle_id AND is_active = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected vehicle is unavailable or inactive.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.bookings
    WHERE vehicle_id = p_vehicle_id
      AND booking_status IN ('Pending', 'Confirmed')
      AND pickup_datetime < p_return_datetime
      AND return_datetime > p_pickup_datetime
  ) THEN
    RAISE EXCEPTION 'Vehicle is already reserved for the selected dates.';
  END IF;

  v_days := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (p_return_datetime - p_pickup_datetime)) / 86400.0)::INTEGER);
  v_base := ROUND(v_vehicle.daily_price * v_days, 2);

  -- Compute deterministic server-side add-on fees
  FOR v_service IN SELECT jsonb_array_elements_text(COALESCE(p_additional_services, '[]'::jsonb))
  LOOP
    IF v_service = 'insurance' THEN
      v_addons := v_addons + (350 * v_days);
    ELSIF v_service = 'gps' THEN
      v_addons := v_addons + (150 * v_days);
    ELSIF v_service = 'child_seat' THEN
      v_addons := v_addons + (200 * v_days);
    ELSIF v_service = 'chauffeur' THEN
      v_addons := v_addons + (1200 * v_days);
    END IF;
  END LOOP;

  v_tax := ROUND((v_base + v_addons) * 0.18, 2);
  v_total := ROUND(v_base + v_addons + v_tax + v_vehicle.security_deposit, 2);
  v_ref := 'VD-' || TO_CHAR(NOW(), 'YYYYMMDD') || '-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::text, '-', '') FROM 1 FOR 6));

  INSERT INTO public.bookings (
    booking_reference,
    user_id,
    vehicle_id,
    pickup_location,
    return_location,
    pickup_datetime,
    return_datetime,
    rental_days,
    daily_price_snapshot,
    base_amount,
    additional_charges,
    tax_amount,
    security_deposit,
    total_amount,
    additional_services,
    customer_name,
    customer_phone,
    customer_license,
    booking_status
  ) VALUES (
    v_ref,
    v_user_id,
    p_vehicle_id,
    TRIM(p_pickup_location),
    TRIM(COALESCE(NULLIF(p_return_location, ''), p_pickup_location)),
    p_pickup_datetime,
    p_return_datetime,
    v_days,
    v_vehicle.daily_price,
    v_base,
    v_addons,
    v_tax,
    v_vehicle.security_deposit,
    v_total,
    COALESCE(p_additional_services, '[]'::jsonb),
    TRIM(p_customer_name),
    TRIM(p_customer_phone),
    TRIM(p_customer_license),
    'Pending'
  )
  RETURNING * INTO v_booking;

  RETURN v_booking;
END;
$$;

-- Customer cancellation RPC enforcing ownership & cancellation policy
CREATE OR REPLACE FUNCTION public.cancel_booking_safe(p_booking_id UUID)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found.';
  END IF;

  IF v_booking.user_id <> auth.uid() AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized to cancel this booking.';
  END IF;

  IF v_booking.booking_status IN ('Cancelled', 'Completed') THEN
    RAISE EXCEPTION 'Booking is already %.', v_booking.booking_status;
  END IF;

  IF v_booking.booking_status = 'Confirmed' AND v_booking.pickup_datetime <= (NOW() + INTERVAL '24 hours') AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Confirmed reservations can only be cancelled at least 24 hours before pickup.';
  END IF;

  UPDATE public.bookings
  SET booking_status = 'Cancelled'
  WHERE id = p_booking_id
  RETURNING * INTO v_booking;

  RETURN v_booking;
END;
$$;

-- Admin availability-checked reservation editor RPC
CREATE OR REPLACE FUNCTION public.admin_update_booking_safe(
  p_booking_id UUID,
  p_vehicle_id UUID,
  p_pickup_location TEXT,
  p_return_location TEXT,
  p_pickup_datetime TIMESTAMPTZ,
  p_return_datetime TIMESTAMPTZ,
  p_booking_status TEXT,
  p_customer_name TEXT DEFAULT NULL,
  p_customer_phone TEXT DEFAULT NULL,
  p_customer_license TEXT DEFAULT NULL
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.bookings%ROWTYPE;
  v_vehicle public.vehicles%ROWTYPE;
  v_days INTEGER;
  v_base NUMERIC(10, 2);
  v_addons NUMERIC(10, 2) := 0;
  v_tax NUMERIC(10, 2);
  v_total NUMERIC(10, 2);
  v_service TEXT;
  v_updated public.bookings%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required.';
  END IF;

  IF p_booking_status NOT IN ('Pending', 'Confirmed', 'Cancelled', 'Completed') THEN
    RAISE EXCEPTION 'Invalid booking status.';
  END IF;

  IF p_return_datetime <= p_pickup_datetime THEN
    RAISE EXCEPTION 'Return date and time must be after pickup date and time.';
  END IF;

  SELECT * INTO v_existing FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_vehicle_id::text));

  SELECT * INTO v_vehicle FROM public.vehicles WHERE id = p_vehicle_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected vehicle not found.';
  END IF;

  IF p_booking_status IN ('Pending', 'Confirmed') THEN
    IF EXISTS (
      SELECT 1 FROM public.bookings
      WHERE vehicle_id = p_vehicle_id
        AND id <> p_booking_id
        AND booking_status IN ('Pending', 'Confirmed')
        AND pickup_datetime < p_return_datetime
        AND return_datetime > p_pickup_datetime
    ) THEN
      RAISE EXCEPTION 'Vehicle is already reserved during the selected date window.';
    END IF;
  END IF;

  v_days := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (p_return_datetime - p_pickup_datetime)) / 86400.0)::INTEGER);
  v_base := ROUND(v_vehicle.daily_price * v_days, 2);

  FOR v_service IN SELECT jsonb_array_elements_text(COALESCE(v_existing.additional_services, '[]'::jsonb))
  LOOP
    IF v_service = 'insurance' THEN
      v_addons := v_addons + (350 * v_days);
    ELSIF v_service = 'gps' THEN
      v_addons := v_addons + (150 * v_days);
    ELSIF v_service = 'child_seat' THEN
      v_addons := v_addons + (200 * v_days);
    ELSIF v_service = 'chauffeur' THEN
      v_addons := v_addons + (1200 * v_days);
    END IF;
  END LOOP;

  v_tax := ROUND((v_base + v_addons) * 0.18, 2);
  v_total := ROUND(v_base + v_addons + v_tax + v_vehicle.security_deposit, 2);

  UPDATE public.bookings
  SET
    vehicle_id = p_vehicle_id,
    pickup_location = TRIM(p_pickup_location),
    return_location = TRIM(COALESCE(NULLIF(p_return_location, ''), p_pickup_location)),
    pickup_datetime = p_pickup_datetime,
    return_datetime = p_return_datetime,
    rental_days = v_days,
    daily_price_snapshot = v_vehicle.daily_price,
    base_amount = v_base,
    additional_charges = v_addons,
    tax_amount = v_tax,
    security_deposit = v_vehicle.security_deposit,
    total_amount = v_total,
    customer_name = COALESCE(NULLIF(TRIM(p_customer_name), ''), customer_name),
    customer_phone = COALESCE(NULLIF(TRIM(p_customer_phone), ''), customer_phone),
    customer_license = COALESCE(NULLIF(TRIM(p_customer_license), ''), customer_license),
    booking_status = p_booking_status
  WHERE id = p_booking_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

-- ============================================================================
-- 6. Row Level Security (RLS) Policies
-- ============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wishlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;

-- Profiles policies
DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;
CREATE POLICY "Users can view own profile" ON public.profiles
  FOR SELECT USING (auth.uid() = id OR public.is_admin());

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile" ON public.profiles
  FOR UPDATE USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id AND role = (SELECT role FROM public.profiles WHERE id = auth.uid()));

-- Categories policies
DROP POLICY IF EXISTS "Anyone can view active categories" ON public.categories;
CREATE POLICY "Anyone can view active categories" ON public.categories
  FOR SELECT USING (is_active = TRUE OR public.is_admin());

DROP POLICY IF EXISTS "Admins can manage categories" ON public.categories;
CREATE POLICY "Admins can manage categories" ON public.categories
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Vehicles policies
DROP POLICY IF EXISTS "Public can view active vehicles" ON public.vehicles;
CREATE POLICY "Public can view active vehicles" ON public.vehicles
  FOR SELECT USING (is_active = TRUE OR public.is_admin());

DROP POLICY IF EXISTS "Admins can insert vehicles" ON public.vehicles;
CREATE POLICY "Admins can insert vehicles" ON public.vehicles
  FOR INSERT WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can update vehicles" ON public.vehicles;
CREATE POLICY "Admins can update vehicles" ON public.vehicles
  FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete vehicles" ON public.vehicles;
CREATE POLICY "Admins can delete vehicles" ON public.vehicles
  FOR DELETE USING (public.is_admin());

-- Bookings policies (direct client INSERT blocked; must use create_booking_safe RPC)
DROP POLICY IF EXISTS "Customers view own bookings or admin views all" ON public.bookings;
CREATE POLICY "Customers view own bookings or admin views all" ON public.bookings
  FOR SELECT USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Only admins update bookings directly" ON public.bookings;
CREATE POLICY "Only admins update bookings directly" ON public.bookings
  FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Only admins delete bookings" ON public.bookings;
CREATE POLICY "Only admins delete bookings" ON public.bookings
  FOR DELETE USING (public.is_admin());

-- Reviews policies
DROP POLICY IF EXISTS "Public can view reviews" ON public.reviews;
CREATE POLICY "Public can view reviews" ON public.reviews
  FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "Authenticated customers with booking can post review" ON public.reviews;
CREATE POLICY "Authenticated customers with booking can post review" ON public.reviews
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.user_id = auth.uid()
        AND b.vehicle_id = reviews.vehicle_id
        AND b.booking_status IN ('Confirmed', 'Completed')
    )
  );

DROP POLICY IF EXISTS "Users can delete own reviews or admin" ON public.reviews;
CREATE POLICY "Users can delete own reviews or admin" ON public.reviews
  FOR DELETE USING (auth.uid() = user_id OR public.is_admin());

-- Wishlist policies
DROP POLICY IF EXISTS "Users view own wishlist" ON public.wishlist;
CREATE POLICY "Users view own wishlist" ON public.wishlist
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users manage own wishlist" ON public.wishlist;
CREATE POLICY "Users manage own wishlist" ON public.wishlist
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users delete own wishlist" ON public.wishlist;
CREATE POLICY "Users delete own wishlist" ON public.wishlist
  FOR DELETE USING (auth.uid() = user_id);

-- Contact messages policies
DROP POLICY IF EXISTS "Anyone can submit contact inquiry" ON public.contact_messages;
CREATE POLICY "Anyone can submit contact inquiry" ON public.contact_messages
  FOR INSERT WITH CHECK (TRUE);

DROP POLICY IF EXISTS "Admins can read contact inquiries" ON public.contact_messages;
CREATE POLICY "Admins can read contact inquiries" ON public.contact_messages
  FOR SELECT USING (public.is_admin());

-- ============================================================================
-- 7. Supabase Storage Bucket & Policies (vehicle-images)
-- ============================================================================

INSERT INTO storage.buckets (id, name, public)
VALUES ('vehicle-images', 'vehicle-images', TRUE)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public read access for vehicle images" ON storage.objects;
CREATE POLICY "Public read access for vehicle images" ON storage.objects
  FOR SELECT USING (bucket_id = 'vehicle-images');

DROP POLICY IF EXISTS "Admins can upload vehicle images" ON storage.objects;
CREATE POLICY "Admins can upload vehicle images" ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'vehicle-images' AND public.is_admin());

DROP POLICY IF EXISTS "Admins can update vehicle images" ON storage.objects;
CREATE POLICY "Admins can update vehicle images" ON storage.objects
  FOR UPDATE USING (bucket_id = 'vehicle-images' AND public.is_admin());

DROP POLICY IF EXISTS "Admins can delete vehicle images" ON storage.objects;
CREATE POLICY "Admins can delete vehicle images" ON storage.objects
  FOR DELETE USING (bucket_id = 'vehicle-images' AND public.is_admin());

-- ============================================================================
-- 8. Sample Categories & Fleet Seed Data (INR Pricing)
-- ============================================================================

INSERT INTO public.categories (name, slug, description) VALUES
  ('Economy Cars', 'economy-cars', 'Agile, fuel-efficient hatchbacks ideal for city commutes and quick errands.'),
  ('Sedan', 'sedan', 'Refined three-box sedans engineered for highway comfort and business travel.'),
  ('SUV', 'suv', 'Commanding seven-seat and five-seat SUVs built for family journeys and mountain highways.'),
  ('Luxury Cars', 'luxury-cars', 'Flagship executive saloons and grand tourers with chauffeur-grade refinement.'),
  ('Electric Vehicles', 'electric-vehicles', 'Zero-emission electric vehicles with fast-charging capability and silent torque.'),
  ('Bikes', 'bikes', 'Long-distance touring and urban motorcycles maintained to factory spec.'),
  ('Scooters', 'scooters', 'Lightweight city scooters with under-seat storage for effortless urban mobility.')
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.vehicles (name, brand, model, category, description, image_url, daily_price, security_deposit, fuel_type, transmission, seating_capacity, mileage, features, is_active)
SELECT * FROM (VALUES
  ('Volkswagen Polo GT', 'Volkswagen', 'Polo GT TSI', 'Economy Cars', 'Precision German compact hatchback with responsive turbo-petrol performance, crisp handling, and effortless city parking.', '/src/assets/images/vehicle_economy_compact_1796876463249.jpg', 1250.00, 3000.00, 'Petrol', 'Automatic', 5, '18.2 km/l', '["Apple CarPlay & Android Auto", "Dual Airbags", "ABS with EBD", "Cruise Control", "Rear Parking Camera"]'::jsonb, TRUE),
  ('Maruti Suzuki Swift ZXi', 'Maruti Suzuki', 'Swift ZXi+', 'Economy Cars', 'Reliable everyday compact hatchback offering standout fuel efficiency and low cabin noise for metro commutes.', '/src/assets/images/vehicle_economy_compact_1796876463249.jpg', 950.00, 2500.00, 'Petrol', 'Manual', 5, '22.4 km/l', '["Keyless Entry", "Automatic Climate Control", "Touchscreen Infotainment", "Hill Hold Assist"]'::jsonb, TRUE),
  ('Honda City e:HEV', 'Honda', 'City Hybrid ZX', 'Sedan', 'Executive mid-size hybrid sedan pairing whisper-quiet electric assist with spacious rear legroom.', '/src/assets/images/vehicle_executive_sedan_1796876462104.jpg', 2100.00, 5000.00, 'Hybrid', 'Automatic', 5, '26.5 km/l', '["Honda Sensing ADAS", "LaneWatch Camera", "Leatherette Upholstery", "Sunroof", "Wireless Charger"]'::jsonb, TRUE),
  ('Skoda Slavia Style', 'Skoda', 'Slavia 1.5 TSI', 'Sedan', 'European touring sedan featuring generous boot space, ventilated front seats, and stable expressway dynamics.', '/src/assets/images/vehicle_executive_sedan_1796876462104.jpg', 1850.00, 4500.00, 'Petrol', 'Manual', 5, '19.0 km/l', '["Ventilated Seats", "6 Airbags", "Virtual Cockpit", "Ambient Lighting", "521L Boot"]'::jsonb, TRUE),
  ('Toyota Fortuner Legender', 'Toyota', 'Fortuner 4x4 AT', 'SUV', 'Full-size seven-seater SUV ready for intercity family trips, corporate convoys, and rugged hill terrain.', '/src/assets/images/vehicle_flagship_suv_1796876461595.jpg', 3900.00, 8000.00, 'Diesel', 'Automatic', 7, '14.2 km/l', '["4WD Terrain Mode", "Powered Tailgate", "Dual-Zone Climate", "JBL Audio", "7 Airbags"]'::jsonb, TRUE),
  ('Mahindra XUV700 AX7', 'Mahindra', 'XUV700 AX7 L', 'SUV', 'Feature-rich seven-seat flagship SUV with panoramic skyroof, adaptive cruise control, and plush cabin.', '/src/assets/images/vehicle_flagship_suv_1796876461595.jpg', 2800.00, 6000.00, 'Diesel', 'Automatic', 7, '16.0 km/l', '["Panoramic Skyroof", "360-Degree Camera", "Sony 12-Speaker Audio", "ADAS Level 2"]'::jsonb, TRUE),
  ('Mercedes-Benz E-Class LWB', 'Mercedes-Benz', 'E220d Exclusive', 'Luxury Cars', 'Long-wheelbase executive saloon offering reclining rear lounge seating, Burmester acoustics, and refined poise.', '/src/assets/images/vehicle_executive_sedan_1796876462104.jpg', 7500.00, 15000.00, 'Diesel', 'Automatic', 5, '16.1 km/l', '["Burmester Surround Sound", "Air Body Control", "Reclining Rear Seats", "64-Color Ambient Light"]'::jsonb, TRUE),
  ('Porsche Panamera Touring', 'Porsche', 'Panamera 4', 'Luxury Cars', 'Grand touring four-door sports saloon delivering twin-turbo precision and bespoke craftsmanship.', '/src/assets/images/hero_automotive_fleet_1796876460473.jpg', 12500.00, 25000.00, 'Petrol', 'Automatic', 4, '10.8 km/l', '["Adaptive Air Suspension", "Sport Chrono Package", "Matrix LED Headlights", "BOSE Audio"]'::jsonb, TRUE),
  ('BYD Seal Performance', 'BYD', 'Seal AWD', 'Electric Vehicles', 'Aerodynamic electric fastback with 580 km certified range, DC fast charging, and glass canopy.', '/src/assets/images/vehicle_electric_gt_1796876462786.jpg', 3600.00, 7500.00, 'Electric', 'Automatic', 5, '580 km / charge', '["150kW DC Fast Charge", "Rotating 15.6\" Display", "Panoramic Glass Roof", "V2L Power Export"]'::jsonb, TRUE),
  ('Tata Nexon EV Empowered+', 'Tata', 'Nexon EV LR', 'Electric Vehicles', 'Agile urban electric crossover with 465 km range, regenerative paddle shifters, and connected telematics.', '/src/assets/images/vehicle_electric_gt_1796876462786.jpg', 2200.00, 4500.00, 'Electric', 'Automatic', 5, '465 km / charge', '["465 km Range", "360 Surround View", "Arcade.ev Infotainment", "JBL Cinema Audio"]'::jsonb, TRUE),
  ('BMW R 1250 RS Tourer', 'BMW Motorrad', 'R 1250 RS', 'Bikes', 'Boxer-twin sport touring motorcycle with lockable hard panniers, cornering ABS, and cruise control.', '/src/assets/images/vehicle_motorcycle_tourer_1796876464915.jpg', 1800.00, 5000.00, 'Petrol', 'Manual', 2, '21.0 km/l', '["Hard Touring Panniers", "Dynamic ESA", "Riding Modes Pro", "TFT Connectivity", "2 Helmets Included"]'::jsonb, TRUE),
  ('Royal Enfield Himalayan 450', 'Royal Enfield', 'Himalayan 450', 'Bikes', 'All-terrain adventure tourer tuned for mountain passes and weekend highway expeditions.', '/src/assets/images/vehicle_motorcycle_tourer_1796876464915.jpg', 950.00, 3000.00, 'Petrol', 'Manual', 2, '28.0 km/l', '["Tripper Dash Navigation", "Switchable ABS", "USD Forks", "USB-C Charging"]'::jsonb, TRUE),
  ('Ather 450X Apex', 'Ather', '450X Pro', 'Scooters', 'High-performance electric city scooter with Google Maps dashboard and instant urban acceleration.', '/src/assets/images/vehicle_motorcycle_tourer_1796876464915.jpg', 480.00, 1500.00, 'Electric', 'Automatic', 2, '150 km / charge', '["7-inch Touchscreen", "22L Underseat Storage", "Park Assist Reverse", "ISI Helmet Included"]'::jsonb, TRUE)
) AS v(name, brand, model, category, description, image_url, daily_price, security_deposit, fuel_type, transmission, seating_capacity, mileage, features, is_active)
WHERE NOT EXISTS (SELECT 1 FROM public.vehicles LIMIT 1);
