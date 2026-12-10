import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { Vehicle } from './store.ts';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.trim() === '') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface SmartSearchFilters {
  category?: string;
  maxPrice?: number;
  minPrice?: number;
  transmission?: 'Automatic' | 'Manual';
  fuelType?: string;
  seats?: number;
  keywords?: string;
}

export function ruleBasedSmartSearch(query: string, availableCategories: string[]): SmartSearchFilters {
  const q = query.toLowerCase();
  const filters: SmartSearchFilters = {};

  const priceMatch = q.match(/(?:under|below|less than|max|upto|up to|₹|rs\.?)\s*(\d{3,5})/);
  if (priceMatch) {
    filters.maxPrice = Number(priceMatch[1]);
  }
  const minPriceMatch = q.match(/(?:above|over|min|from)\s*(?:₹|rs\.?)?\s*(\d{3,5})/);
  if (minPriceMatch) {
    filters.minPrice = Number(minPriceMatch[1]);
  }

  const seatsMatch = q.match(/(\d+)\s*(?:people|persons|passengers|seater|seats|pax)/);
  if (seatsMatch) {
    filters.seats = Number(seatsMatch[1]);
  }

  if (q.includes('automatic') || q.includes('auto ')) {
    filters.transmission = 'Automatic';
  } else if (q.includes('manual') || q.includes('stick')) {
    filters.transmission = 'Manual';
  }

  if (q.includes('electric') || q.includes(' ev ') || q.endsWith(' ev')) {
    filters.fuelType = 'Electric';
  } else if (q.includes('diesel')) {
    filters.fuelType = 'Diesel';
  } else if (q.includes('hybrid')) {
    filters.fuelType = 'Hybrid';
  } else if (q.includes('petrol')) {
    filters.fuelType = 'Petrol';
  }

  for (const cat of availableCategories) {
    const lc = cat.toLowerCase();
    const singular = lc.replace(/s$/, '');
    if (q.includes(lc) || q.includes(singular)) {
      filters.category = cat;
      break;
    }
  }
  if (!filters.category) {
    if (q.includes('hatchback') || q.includes('budget') || q.includes('cheap')) filters.category = 'Economy Cars';
    else if (q.includes('luxury') || q.includes('premium') || q.includes('executive')) filters.category = 'Luxury Cars';
    else if (q.includes('motorcycle') || q.includes('motorbike') || q.includes('tourer')) filters.category = 'Bikes';
    else if (q.includes('scooty') || q.includes('moped')) filters.category = 'Scooters';
  }

  return filters;
}

export async function aiSmartSearch(
  query: string,
  availableCategories: string[]
): Promise<{ filters: SmartSearchFilters; mode: 'gemini' | 'rule-based'; summary: string }> {
  const ai = getGeminiClient();
  if (!ai) {
    const filters = ruleBasedSmartSearch(query, availableCategories);
    return {
      filters,
      mode: 'rule-based',
      summary: 'Filters extracted from your search request.',
    };
  }

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Extract structured vehicle rental search filters from this customer request: "${query}".
Available categories: ${availableCategories.join(', ')}.
Allowed transmission values: Automatic, Manual.
Allowed fuelType values: Petrol, Diesel, Electric, Hybrid, CNG.
Only set fields clearly implied by the request.`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING, description: 'Exact category from available categories if specified.' },
          maxPrice: { type: Type.NUMBER, description: 'Maximum daily price in INR if specified.' },
          minPrice: { type: Type.NUMBER, description: 'Minimum daily price in INR if specified.' },
          transmission: { type: Type.STRING, description: 'Automatic or Manual if specified.' },
          fuelType: { type: Type.STRING, description: 'Petrol, Diesel, Electric, Hybrid, or CNG if specified.' },
          seats: { type: Type.INTEGER, description: 'Minimum passenger seating capacity if specified.' },
          keywords: { type: Type.STRING, description: 'Optional brand or model keyword.' },
          summary: { type: Type.STRING, description: 'Brief 1-sentence confirmation of applied filters.' },
        },
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as SmartSearchFilters & { summary?: string };
  const cleaned: SmartSearchFilters = {};
  if (parsed.category && availableCategories.includes(parsed.category)) {
    cleaned.category = parsed.category;
  }
  if (typeof parsed.maxPrice === 'number' && parsed.maxPrice > 0) cleaned.maxPrice = parsed.maxPrice;
  if (typeof parsed.minPrice === 'number' && parsed.minPrice > 0) cleaned.minPrice = parsed.minPrice;
  if (parsed.transmission === 'Automatic' || parsed.transmission === 'Manual') {
    cleaned.transmission = parsed.transmission;
  }
  if (parsed.fuelType && ['Petrol', 'Diesel', 'Electric', 'Hybrid', 'CNG'].includes(parsed.fuelType)) {
    cleaned.fuelType = parsed.fuelType;
  }
  if (typeof parsed.seats === 'number' && parsed.seats > 0) cleaned.seats = parsed.seats;
  if (parsed.keywords) cleaned.keywords = parsed.keywords;

  return {
    filters: cleaned,
    mode: 'gemini',
    summary: parsed.summary || 'Smart filters applied from your natural-language query.',
  };
}

export interface RecommendInput {
  budget: number;
  passengers: number;
  category: string;
  purpose: string;
  fuelType: string;
}

export function ruleBasedRecommend(input: RecommendInput, availableVehicles: Vehicle[]) {
  const scored = availableVehicles
    .filter((v) => v.seating_capacity >= (input.passengers || 1))
    .map((v) => {
      let score = 0;
      if (input.budget > 0) {
        if (v.daily_price <= input.budget) score += 40;
        else if (v.daily_price <= input.budget * 1.2) score += 15;
        else score -= 30;
      }
      if (input.category && input.category !== 'Any' && v.category === input.category) {
        score += 35;
      }
      if (input.fuelType && input.fuelType !== 'Any' && v.fuel_type === input.fuelType) {
        score += 25;
      }
      if (input.purpose) {
        const p = input.purpose.toLowerCase();
        if (p.includes('city') && (v.category === 'Economy Cars' || v.category === 'Scooters' || v.category === 'Electric Vehicles')) score += 20;
        if (p.includes('family') && (v.category === 'SUV' || v.seating_capacity >= 5)) score += 20;
        if (p.includes('business') && (v.category === 'Sedan' || v.category === 'Luxury Cars')) score += 20;
        if (p.includes('weekend') && (v.category === 'SUV' || v.category === 'Bikes' || v.category === 'Sedan')) score += 15;
      }
      return { vehicle: v, score };
    })
    .sort((a, b) => b.score - a.score || a.vehicle.daily_price - b.vehicle.daily_price);

  const top = scored.slice(0, 3);
  return {
    mode: 'rule-based' as const,
    recommendations: top.map((item) => ({
      vehicleId: item.vehicle.id,
      reason: `Fits ${item.vehicle.seating_capacity} passengers at ₹${item.vehicle.daily_price.toLocaleString('en-IN')}/day (${item.vehicle.fuel_type}, ${item.vehicle.transmission}).`,
    })),
    summary: top.length
      ? `Matched ${top.length} available vehicle${top.length > 1 ? 's' : ''} from our live fleet.`
      : 'No available vehicles matched all constraints—try increasing your budget or adjusting dates.',
  };
}

export async function aiRecommendVehicles(
  input: RecommendInput,
  availableVehicles: Vehicle[]
): Promise<{
  mode: 'gemini' | 'rule-based';
  recommendations: Array<{ vehicleId: string; reason: string }>;
  summary: string;
}> {
  if (availableVehicles.length === 0) {
    return {
      mode: 'rule-based',
      recommendations: [],
      summary: 'No vehicles are available for the selected dates. Please adjust your pickup or return dates.',
    };
  }

  const ai = getGeminiClient();
  if (!ai) {
    return ruleBasedRecommend(input, availableVehicles);
  }

  const inventorySummary = availableVehicles.map((v) => ({
    id: v.id,
    name: v.name,
    category: v.category,
    daily_price: v.daily_price,
    seating_capacity: v.seating_capacity,
    fuel_type: v.fuel_type,
    transmission: v.transmission,
    mileage: v.mileage,
  }));

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `You are a vehicle rental specialist at VeloceDrive.
Customer preferences:
- Daily budget: ₹${input.budget} INR
- Passengers: ${input.passengers}
- Preferred vehicle type: ${input.category}
- Primary purpose: ${input.purpose}
- Fuel preference: ${input.fuelType}

ONLY select from these genuinely available vehicles (never invent IDs or unavailable vehicles):
${JSON.stringify(inventorySummary)}

Pick up to 3 best matches whose seating_capacity >= ${input.passengers}, prioritizing budget and purpose fit. Provide a concise 1-sentence reason per vehicle.`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          recommendations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                vehicleId: { type: Type.STRING },
                reason: { type: Type.STRING },
              },
              required: ['vehicleId', 'reason'],
            },
          },
        },
        required: ['summary', 'recommendations'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    summary?: string;
    recommendations?: Array<{ vehicleId: string; reason: string }>;
  };

  const validIds = new Set(availableVehicles.map((v) => v.id));
  const recs = (parsed.recommendations || []).filter((r) => validIds.has(r.vehicleId)).slice(0, 3);

  return {
    mode: 'gemini',
    recommendations: recs,
    summary: parsed.summary || 'Recommended vehicles tailored to your trip.',
  };
}

export function ruleBasedHelpChat(message: string, userBookingContext: string): string {
  const m = message.toLowerCase();
  if (m.includes('cancel') || m.includes('refund')) {
    return 'You can cancel Pending reservations anytime from My Bookings. Confirmed reservations can be cancelled up to 24 hours before pickup for a full refund of rental charges and your refundable security deposit (typically returned within 3–5 business days).';
  }
  if (m.includes('book') || m.includes('reserve') || m.includes('how')) {
    return 'To book a vehicle: (1) Search by pickup location and dates on Explore Vehicles, (2) Open your chosen vehicle to verify availability and calculate the breakdown, (3) Sign in and submit your driver details to receive an instant booking reference (VD-YYYYMMDD-XXXXXX).';
  }
  if (m.includes('deposit') || m.includes('tax') || m.includes('price') || m.includes('gst')) {
    return 'Every reservation displays a transparent breakdown: Daily Rate × Rental Days + optional Add-ons (Damage Waiver, GPS, Child Seat, or Chauffeur) + 18% GST. A refundable security deposit is shown separately and refunded after vehicle inspection.';
  }
  if (m.includes('category') || m.includes('categories') || m.includes('type') || m.includes('ev') || m.includes('bike')) {
    return 'VeloceDrive offers 7 core categories: Economy Cars, Sedan, SUV, Luxury Cars, Electric Vehicles, Bikes, and Scooters. Visit Explore Vehicles to filter live availability by category, fuel type, transmission, and seating capacity.';
  }
  if (m.includes('status') || m.includes('my booking') || m.includes('reference')) {
    return userBookingContext
      ? `Here is your recent booking summary:\n${userBookingContext}\nYou can manage or cancel eligible reservations on the My Bookings page.`
      : 'Sign in and open My Bookings to check your Pending, Confirmed, Completed, or Cancelled reservation statuses and booking references.';
  }
  if (m.includes('document') || m.includes('license') || m.includes('id')) {
    return 'Please carry a valid original Driving License (LMV for cars, MCWG/gearless for two-wheelers) and a government-issued photo ID (Aadhaar/Passport) at vehicle pickup.';
  }
  return 'I can help explain how to book on VeloceDrive, rental & cancellation policies, security deposits, vehicle categories, and how to check your booking status. Note: please use the live Explore Vehicles search or Vehicle Details page to verify live availability and complete a reservation.';
}

export async function aiHelpChat(
  message: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  userBookingContext: string
): Promise<{ reply: string; mode: 'gemini' | 'rule-based' }> {
  const ai = getGeminiClient();
  if (!ai) {
    return {
      reply: ruleBasedHelpChat(message, userBookingContext),
      mode: 'rule-based',
    };
  }

  const systemInstruction = `You are the VeloceDrive Rental Help Assistant.
Help customers understand:
- How to book vehicles (Search -> Vehicle Details -> Price Breakdown -> Confirm Reservation -> My Bookings).
- Rental policies: valid Driving License + Govt ID required at pickup; minimum 1-day rental; 18% GST applies; refundable security deposit listed separately.
- Cancellation policy: Pending bookings can be cancelled anytime; Confirmed bookings can be cancelled at least 24 hours before pickup via My Bookings.
- Categories: Economy Cars, Sedan, SUV, Luxury Cars, Electric Vehicles, Bikes, Scooters.
- Booking statuses: Pending, Confirmed, Cancelled, Completed.
${userBookingContext ? `Authenticated user's real bookings:\n${userBookingContext}` : 'The user is not signed in or has no bookings yet.'}

CRITICAL RULES:
1. NEVER invent vehicle availability, dates, prices, or claim to complete a booking inside chat. Direct users to Explore Vehicles or the Vehicle Details booking flow for live availability and reservations.
2. Keep replies clear, concise, and under 110 words.`;

  const conversationText = [
    ...history.slice(-6).map((h) => `${h.role === 'user' ? 'Customer' : 'Assistant'}: ${h.content}`),
    `Customer: ${message}`,
  ].join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: conversationText,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  return {
    reply: (response.text || '').trim() || ruleBasedHelpChat(message, userBookingContext),
    mode: 'gemini',
  };
}
