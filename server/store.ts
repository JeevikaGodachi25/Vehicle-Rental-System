import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  role: 'customer' | 'admin';
  email_verified: boolean;
  password_hash: string;
  created_at: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  is_active: boolean;
  created_at: string;
}

export interface Vehicle {
  id: string;
  name: string;
  brand: string;
  model: string;
  category: string;
  description: string;
  image_url: string;
  gallery_urls: string[];
  daily_price: number;
  security_deposit: number;
  fuel_type: 'Petrol' | 'Diesel' | 'Electric' | 'Hybrid' | 'CNG';
  transmission: 'Automatic' | 'Manual';
  seating_capacity: number;
  mileage: string;
  features: string[];
  is_active: boolean;
  created_at: string;
}

export type BookingStatus = 'Pending' | 'Confirmed' | 'Cancelled' | 'Completed';

export interface Booking {
  id: string;
  booking_reference: string;
  user_id: string;
  vehicle_id: string;
  pickup_location: string;
  return_location: string;
  pickup_datetime: string;
  return_datetime: string;
  rental_days: number;
  daily_price_snapshot: number;
  base_amount: number;
  additional_charges: number;
  tax_amount: number;
  security_deposit: number;
  total_amount: number;
  additional_services: string[];
  customer_name: string;
  customer_phone: string;
  customer_license: string;
  booking_status: BookingStatus;
  created_at: string;
}

export interface Review {
  id: string;
  user_id: string;
  user_name: string;
  vehicle_id: string;
  booking_id: string | null;
  rating: number;
  review_text: string;
  created_at: string;
}

export interface WishlistItem {
  id: string;
  user_id: string;
  vehicle_id: string;
  created_at: string;
}

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  created_at: string;
}

interface StoreData {
  profiles: Profile[];
  categories: Category[];
  vehicles: Vehicle[];
  bookings: Booking[];
  reviews: Review[];
  wishlist: WishlistItem[];
  contact_messages: ContactMessage[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

let writeQueue: Promise<unknown> = Promise.resolve();

export function withStoreLock<T>(fn: () => Promise<T> | T): Promise<T> {
  const next = writeQueue.then(() => fn());
  writeQueue = next.catch(() => {});
  return next;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

const SEED_CATEGORIES: Category[] = [
  {
    id: 'cat-economy',
    name: 'Economy Cars',
    slug: 'economy-cars',
    description: 'Agile, fuel-efficient hatchbacks built for urban streets and daily errands.',
    is_active: true,
    created_at: '2026-01-10T09:00:00.000Z',
  },
  {
    id: 'cat-sedan',
    name: 'Sedan',
    slug: 'sedan',
    description: 'Refined highway cruisers combining quiet cabins with executive legroom.',
    is_active: true,
    created_at: '2026-01-10T09:00:00.000Z',
  },
  {
    id: 'cat-suv',
    name: 'SUV',
    slug: 'suv',
    description: 'High-clearance seven-seat and five-seat SUVs tailored for family road trips.',
    is_active: true,
    created_at: '2026-01-10T09:00:00.000Z',
  },
  {
    id: 'cat-luxury',
    name: 'Luxury Cars',
    slug: 'luxury-cars',
    description: 'Flagship executive saloons and grand tourers with lounge-grade refinement.',
    is_active: true,
    created_at: '2026-01-10T09:00:00.000Z',
  },
  {
    id: 'cat-ev',
    name: 'Electric Vehicles',
    slug: 'electric-vehicles',
    description: 'Zero-emission electric vehicles with fast charging and instant torque.',
    is_active: true,
    created_at: '2026-01-10T09:00:00.000Z',
  },
  {
    id: 'cat-bikes',
    name: 'Bikes',
    slug: 'bikes',
    description: 'Long-distance touring and adventure motorcycles maintained to factory spec.',
    is_active: true,
    created_at: '2026-01-10T09:00:00.000Z',
  },
  {
    id: 'cat-scooters',
    name: 'Scooters',
    slug: 'scooters',
    description: 'Lightweight urban scooters with helmet storage for effortless metro hops.',
    is_active: true,
    created_at: '2026-01-10T09:00:00.000Z',
  },
];

const SEED_VEHICLES: Vehicle[] = [
  {
    id: 'veh-polo-gt',
    name: 'Volkswagen Polo GT',
    brand: 'Volkswagen',
    model: 'Polo GT TSI',
    category: 'Economy Cars',
    description: 'Precision German compact hatchback with responsive turbo-petrol performance, crisp handling, and effortless city parking.',
    image_url: '/src/assets/images/vehicle_economy_compact_1796876463249.jpg',
    gallery_urls: [
      '/src/assets/images/vehicle_economy_compact_1796876463249.jpg',
      '/src/assets/images/hero_automotive_fleet_1796876460473.jpg',
    ],
    daily_price: 1250,
    security_deposit: 3000,
    fuel_type: 'Petrol',
    transmission: 'Automatic',
    seating_capacity: 5,
    mileage: '18.2 km/l',
    features: ['Apple CarPlay & Android Auto', 'Dual Airbags', 'ABS with EBD', 'Cruise Control', 'Rear Parking Camera'],
    is_active: true,
    created_at: '2026-01-12T10:00:00.000Z',
  },
  {
    id: 'veh-swift-zxi',
    name: 'Maruti Suzuki Swift ZXi',
    brand: 'Maruti Suzuki',
    model: 'Swift ZXi+',
    category: 'Economy Cars',
    description: 'Dependable everyday hatchback offering standout fuel efficiency and nimble maneuverability for metro commutes.',
    image_url: '/src/assets/images/vehicle_economy_compact_1796876463249.jpg',
    gallery_urls: ['/src/assets/images/vehicle_economy_compact_1796876463249.jpg'],
    daily_price: 950,
    security_deposit: 2500,
    fuel_type: 'Petrol',
    transmission: 'Manual',
    seating_capacity: 5,
    mileage: '22.4 km/l',
    features: ['Keyless Entry', 'Automatic Climate Control', 'Touchscreen Infotainment', 'Hill Hold Assist'],
    is_active: true,
    created_at: '2026-01-14T10:00:00.000Z',
  },
  {
    id: 'veh-city-hybrid',
    name: 'Honda City e:HEV',
    brand: 'Honda',
    model: 'City Hybrid ZX',
    category: 'Sedan',
    description: 'Executive mid-size hybrid sedan pairing whisper-quiet electric assist with spacious rear legroom and ADAS safety.',
    image_url: '/src/assets/images/vehicle_executive_sedan_1796876462104.jpg',
    gallery_urls: ['/src/assets/images/vehicle_executive_sedan_1796876462104.jpg'],
    daily_price: 2100,
    security_deposit: 5000,
    fuel_type: 'Hybrid',
    transmission: 'Automatic',
    seating_capacity: 5,
    mileage: '26.5 km/l',
    features: ['Honda Sensing ADAS', 'LaneWatch Camera', 'Leatherette Upholstery', 'Electric Sunroof', 'Wireless Charger'],
    is_active: true,
    created_at: '2026-01-16T10:00:00.000Z',
  },
  {
    id: 'veh-skoda-slavia',
    name: 'Skoda Slavia Style',
    brand: 'Skoda',
    model: 'Slavia 1.5 TSI',
    category: 'Sedan',
    description: 'European touring sedan featuring generous boot space, ventilated front seats, and planted expressway dynamics.',
    image_url: '/src/assets/images/vehicle_executive_sedan_1796876462104.jpg',
    gallery_urls: ['/src/assets/images/vehicle_executive_sedan_1796876462104.jpg'],
    daily_price: 1850,
    security_deposit: 4500,
    fuel_type: 'Petrol',
    transmission: 'Manual',
    seating_capacity: 5,
    mileage: '19.0 km/l',
    features: ['Ventilated Front Seats', '6 Airbags', 'Virtual Cockpit', 'Ambient Lighting', '521L Luggage Boot'],
    is_active: true,
    created_at: '2026-01-18T10:00:00.000Z',
  },
  {
    id: 'veh-fortuner-legender',
    name: 'Toyota Fortuner Legender',
    brand: 'Toyota',
    model: 'Fortuner 4x4 AT',
    category: 'SUV',
    description: 'Commanding seven-seater flagship SUV built for intercity family expeditions, corporate convoys, and hill highways.',
    image_url: '/src/assets/images/vehicle_flagship_suv_1796876461595.jpg',
    gallery_urls: ['/src/assets/images/vehicle_flagship_suv_1796876461595.jpg'],
    daily_price: 3900,
    security_deposit: 8000,
    fuel_type: 'Diesel',
    transmission: 'Automatic',
    seating_capacity: 7,
    mileage: '14.2 km/l',
    features: ['4WD Terrain Mode', 'Powered Tailgate', 'Dual-Zone Climate', 'JBL 11-Speaker Audio', '7 Airbags'],
    is_active: true,
    created_at: '2026-01-20T10:00:00.000Z',
  },
  {
    id: 'veh-xuv700-ax7',
    name: 'Mahindra XUV700 AX7',
    brand: 'Mahindra',
    model: 'XUV700 AX7 L',
    category: 'SUV',
    description: 'Feature-rich seven-seat modern SUV with panoramic skyroof, adaptive cruise control, and 360-degree camera.',
    image_url: '/src/assets/images/vehicle_flagship_suv_1796876461595.jpg',
    gallery_urls: ['/src/assets/images/vehicle_flagship_suv_1796876461595.jpg'],
    daily_price: 2800,
    security_deposit: 6000,
    fuel_type: 'Diesel',
    transmission: 'Automatic',
    seating_capacity: 7,
    mileage: '16.0 km/l',
    features: ['Panoramic Skyroof', '360-Degree Camera', 'Sony 12-Speaker Audio', 'ADAS Level 2', 'Dual HD Displays'],
    is_active: true,
    created_at: '2026-01-22T10:00:00.000Z',
  },
  {
    id: 'veh-merc-eclass',
    name: 'Mercedes-Benz E-Class LWB',
    brand: 'Mercedes-Benz',
    model: 'E220d Exclusive',
    category: 'Luxury Cars',
    description: 'Long-wheelbase executive saloon offering reclining rear lounge seats, Burmester surround audio, and air suspension.',
    image_url: '/src/assets/images/vehicle_executive_sedan_1796876462104.jpg',
    gallery_urls: [
      '/src/assets/images/vehicle_executive_sedan_1796876462104.jpg',
      '/src/assets/images/hero_automotive_fleet_1796876460473.jpg',
    ],
    daily_price: 7500,
    security_deposit: 15000,
    fuel_type: 'Diesel',
    transmission: 'Automatic',
    seating_capacity: 5,
    mileage: '16.1 km/l',
    features: ['Burmester Surround Sound', 'Air Body Control', 'Reclining Rear Lounge Seats', '64-Color Ambient Lighting'],
    is_active: true,
    created_at: '2026-01-25T10:00:00.000Z',
  },
  {
    id: 'veh-porsche-panamera',
    name: 'Porsche Panamera Touring',
    brand: 'Porsche',
    model: 'Panamera 4',
    category: 'Luxury Cars',
    description: 'Grand touring four-door sports saloon delivering twin-turbo precision, adaptive air suspension, and bespoke cabin craft.',
    image_url: '/src/assets/images/hero_automotive_fleet_1796876460473.jpg',
    gallery_urls: ['/src/assets/images/hero_automotive_fleet_1796876460473.jpg'],
    daily_price: 12500,
    security_deposit: 25000,
    fuel_type: 'Petrol',
    transmission: 'Automatic',
    seating_capacity: 4,
    mileage: '10.8 km/l',
    features: ['Adaptive Air Suspension', 'Sport Chrono Package', 'Matrix LED Headlights', 'BOSE Surround Audio'],
    is_active: true,
    created_at: '2026-01-28T10:00:00.000Z',
  },
  {
    id: 'veh-byd-seal',
    name: 'BYD Seal Performance',
    brand: 'BYD',
    model: 'Seal AWD',
    category: 'Electric Vehicles',
    description: 'Aerodynamic electric fastback with 580 km certified range, 150kW DC fast charging, and panoramic glass canopy.',
    image_url: '/src/assets/images/vehicle_electric_gt_1796876462786.jpg',
    gallery_urls: ['/src/assets/images/vehicle_electric_gt_1796876462786.jpg'],
    daily_price: 3600,
    security_deposit: 7500,
    fuel_type: 'Electric',
    transmission: 'Automatic',
    seating_capacity: 5,
    mileage: '580 km / charge',
    features: ['150kW DC Fast Charge', 'Rotating 15.6" Display', 'Panoramic Glass Roof', 'V2L Power Export'],
    is_active: true,
    created_at: '2026-02-01T10:00:00.000Z',
  },
  {
    id: 'veh-nexon-ev',
    name: 'Tata Nexon EV Empowered+',
    brand: 'Tata',
    model: 'Nexon EV LR',
    category: 'Electric Vehicles',
    description: 'Agile urban electric crossover with 465 km range, regenerative paddle shifters, and connected cabin tech.',
    image_url: '/src/assets/images/vehicle_electric_gt_1796876462786.jpg',
    gallery_urls: ['/src/assets/images/vehicle_electric_gt_1796876462786.jpg'],
    daily_price: 2200,
    security_deposit: 4500,
    fuel_type: 'Electric',
    transmission: 'Automatic',
    seating_capacity: 5,
    mileage: '465 km / charge',
    features: ['465 km Range', '360 Surround View', 'Fast Charge 10-80% in 56m', 'JBL Cinema Audio'],
    is_active: true,
    created_at: '2026-02-03T10:00:00.000Z',
  },
  {
    id: 'veh-bmw-r1250',
    name: 'BMW R 1250 RS Tourer',
    brand: 'BMW Motorrad',
    model: 'R 1250 RS',
    category: 'Bikes',
    description: 'Boxer-twin sport touring motorcycle equipped with lockable hard panniers, cornering ABS, and cruise control.',
    image_url: '/src/assets/images/vehicle_motorcycle_tourer_1796876464915.jpg',
    gallery_urls: ['/src/assets/images/vehicle_motorcycle_tourer_1796876464915.jpg'],
    daily_price: 1800,
    security_deposit: 5000,
    fuel_type: 'Petrol',
    transmission: 'Manual',
    seating_capacity: 2,
    mileage: '21.0 km/l',
    features: ['Hard Touring Panniers', 'Dynamic ESA', 'Riding Modes Pro', 'TFT Connectivity', '2 Helmets Included'],
    is_active: true,
    created_at: '2026-02-05T10:00:00.000Z',
  },
  {
    id: 'veh-himalayan-450',
    name: 'Royal Enfield Himalayan 450',
    brand: 'Royal Enfield',
    model: 'Himalayan 450',
    category: 'Bikes',
    description: 'All-terrain adventure tourer tuned for mountain passes, gravel trails, and weekend highway expeditions.',
    image_url: '/src/assets/images/vehicle_motorcycle_tourer_1796876464915.jpg',
    gallery_urls: ['/src/assets/images/vehicle_motorcycle_tourer_1796876464915.jpg'],
    daily_price: 950,
    security_deposit: 3000,
    fuel_type: 'Petrol',
    transmission: 'Manual',
    seating_capacity: 2,
    mileage: '28.0 km/l',
    features: ['Tripper Dash Navigation', 'Switchable Dual-Channel ABS', 'USD Forks', 'USB-C Charging Port'],
    is_active: true,
    created_at: '2026-02-07T10:00:00.000Z',
  },
  {
    id: 'veh-ather-450x',
    name: 'Ather 450X Apex',
    brand: 'Ather',
    model: '450X Pro',
    category: 'Scooters',
    description: 'High-performance electric city scooter featuring Google Maps navigation, reverse assist, and crisp city agility.',
    image_url: '/src/assets/images/vehicle_motorcycle_tourer_1796876464915.jpg',
    gallery_urls: ['/src/assets/images/vehicle_motorcycle_tourer_1796876464915.jpg'],
    daily_price: 480,
    security_deposit: 1500,
    fuel_type: 'Electric',
    transmission: 'Automatic',
    seating_capacity: 2,
    mileage: '150 km / charge',
    features: ['7-inch Touchscreen', '22L Underseat Storage', 'Park Assist Reverse', 'ISI Helmet Included'],
    is_active: true,
    created_at: '2026-02-10T10:00:00.000Z',
  },
];

function ensureStoreFile(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial: StoreData = {
      profiles: [],
      categories: SEED_CATEGORIES,
      vehicles: SEED_VEHICLES,
      bookings: [],
      reviews: [],
      wishlist: [],
      contact_messages: [],
    };
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
  }
}

export function readStore(): StoreData {
  ensureStoreFile();
  const raw = fs.readFileSync(STORE_PATH, 'utf8');
  return JSON.parse(raw) as StoreData;
}

export function writeStore(data: StoreData): void {
  ensureStoreFile();
  const tmpPath = `${STORE_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export function getUnavailableVehicleIds(
  store: StoreData,
  pickupIso?: string,
  returnIso?: string
): Set<string> {
  const unavailable = new Set<string>();
  if (!pickupIso || !returnIso) return unavailable;
  const pTime = new Date(pickupIso).getTime();
  const rTime = new Date(returnIso).getTime();
  if (Number.isNaN(pTime) || Number.isNaN(rTime) || rTime <= pTime) return unavailable;

  for (const b of store.bookings) {
    if (b.booking_status === 'Pending' || b.booking_status === 'Confirmed') {
      const bStart = new Date(b.pickup_datetime).getTime();
      const bEnd = new Date(b.return_datetime).getTime();
      if (bStart < rTime && bEnd > pTime) {
        unavailable.add(b.vehicle_id);
      }
    }
  }
  return unavailable;
}

export const ADDON_RATES: Record<string, { label: string; dailyRate: number }> = {
  insurance: { label: 'Zero-Depreciation Damage Waiver', dailyRate: 350 },
  gps: { label: 'Offline Satellite GPS Unit', dailyRate: 150 },
  child_seat: { label: 'ISOFIX Child Safety Seat', dailyRate: 200 },
  chauffeur: { label: 'Dedicated Chauffeur Service', dailyRate: 1200 },
};

export function calculateBookingAmounts(
  vehicle: Vehicle,
  pickupIso: string,
  returnIso: string,
  additionalServices: string[] = []
) {
  const start = new Date(pickupIso).getTime();
  const end = new Date(returnIso).getTime();
  const diffHours = (end - start) / (1000 * 60 * 60);
  const rentalDays = Math.max(1, Math.ceil(diffHours / 24));
  const baseAmount = Math.round(vehicle.daily_price * rentalDays * 100) / 100;

  let additionalCharges = 0;
  const validServices: string[] = [];
  for (const key of additionalServices) {
    if (ADDON_RATES[key]) {
      validServices.push(key);
      additionalCharges += ADDON_RATES[key].dailyRate * rentalDays;
    }
  }
  additionalCharges = Math.round(additionalCharges * 100) / 100;
  const taxAmount = Math.round((baseAmount + additionalCharges) * 0.18 * 100) / 100;
  const securityDeposit = Math.round(vehicle.security_deposit * 100) / 100;
  const totalAmount = Math.round((baseAmount + additionalCharges + taxAmount + securityDeposit) * 100) / 100;

  return {
    rentalDays,
    baseAmount,
    additionalCharges,
    taxAmount,
    securityDeposit,
    totalAmount,
    validServices,
  };
}
