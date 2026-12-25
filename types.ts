export interface City {
  id: string;
  name: string;
  country: string;
  baseFlight: number;
  avgHotel: number;
  image: string;
  experiences?: string[];
  bestTime?: string;
}

export interface Attraction {
  id: string;
  cityId: string;
  name: string;
  category: string;
  rating: number;
  price: string;
  priceValue: number;
  image: string;
  gallery: string[];
  description: string;
  hours: string;
  address: string;
  website: string;
  mapUri?: string;
}

export interface Accommodation {
  id: string;
  cityId: string;
  name: string;
  type: string;
  rating: number;
  price: string;
  priceValue: number;
  image: string;
  website: string;
  amenities: string[];
}

export interface Restaurant {
  id: string;
  cityId: string;
  name: string;
  cuisine: string;
  rating: number;
  price: string;
  priceValue: number;
  image: string;
  website: string;
}

export interface UserProfile {
  currency: string;
  language: string;
  displayName?: string;
  email?: string;
  phone?: string;
  photoURL?: string;
  country?: string;
  age?: string;
  gender?: string;
  bio?: string;
}

export interface UserPreferences {
  id?: string;
  userId: string;
  interests: Record<string, number>;
  dislikedInterests: string[];
  travelStyle: string;
  activityPreferences: string[];
  budgetMin: number;
  budgetMax: number;
  preferredTransport: string;
  tripPace: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Source {
  title: string;
  uri: string;
  text?: string;
}

export interface ChatMessage {
  role: 'user' | 'model';
  text: string;
  image?: string;
  sources?: Source[];
  relatedQuestions?: string[];
  timestamp?: number;
}

export interface AppConfig {
  model: string;
  systemInstruction: string;
  temperature: number;
}

export interface Notification {
  id: number;
  title: string;
  message: string;
  time: string;
  unread: boolean;
}

// Updated available models to match Gemini 3 guidelines
export const AVAILABLE_MODELS = [
  { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash', description: 'Fast and versatile model for scaling across diverse tasks.' },
  { id: 'gemini-3.8-flash', name: 'Gemini 3.1 Pro', description: 'Best-in-class model for complex reasoning and coding tasks.' },
];

export enum Role {
  USER = 'user',
  MODEL = 'model',
}

export interface Attachment {
  previewUrl: string;
}

export interface Message {
  role: Role | string;
  text: string;
  error?: boolean;
  attachments?: Attachment[];
}

// --- Dream Trip Smart Plan Types ---

export type TripTheme = 'Relax' | 'Adventure' | 'Romantic' | 'Family' | 'Cultural' | 'Business' | 'Foodie' | 'Luxury' | 'Wellness';

export interface RouteSegment {
  from: string;
  to: string;
  distanceText?: string;
  durationText?: string;
  coords?: any[];
  mode?: 'flight' | 'drive' | 'transit' | string;
  duration?: string;
  distance?: string;
}

export interface PlannedLocation {
  name: string;
  lat: number;
  lng: number;
  cityName?: string;
  countryName?: string;
  countryCode?: string;
  airportCode?: string;
  hotelDestinationCode?: string;
  placeId?: string;
}

export interface DestinationContext {
  displayName: string;
  cityName?: string;
  countryName?: string;
  countryCode?: string;
  airportCode?: string;
  hotelDestinationCode?: string;
  placeId?: string;
  /** True when only a country was selected (no unique city/airport) */
  isCountryOnly: boolean;
}

export interface DreamTripInput {
  departureLocation: PlannedLocation | null;
  destinationLocation: PlannedLocation | null;
  startDate: string;
  endDate: string;
  budget: number;
  travelers: number;
  theme: TripTheme;
  needsItinerary?: boolean;
  needsAccommodation?: boolean;
  needsFlight?: boolean;
  needsInsurance?: boolean;
}

export interface FlightOption {
  id: string;
  airline: string;
  flightNumber: string;
  departureTime: string;
  arrivalTime: string;
  duration: string;
  price: number;
  logo: string;
  origin: string;
  destination: string;
}

// --- Phase 1: Real Duffel Flight Search Types ---

export type FlightCabinClass = 'economy' | 'premium_economy' | 'business' | 'first';

export interface FlightPassenger {
  type: 'adult' | 'child' | 'infant_without_seat';
  age?: number;
}

export interface FlightSearchRequest {
  origin: string;
  destination: string;
  departureDate: string; // YYYY-MM-DD
  returnDate?: string; // Optional YYYY-MM-DD
  passengers: FlightPassenger[];
  cabinClass?: FlightCabinClass;
  maxConnections?: number; // 0, 1, or 2
}

export interface FlightSegment {
  id: string;
  operatingCarrierName: string;
  operatingCarrierCode: string | null;
  marketingCarrierName: string;
  marketingCarrierCode: string | null;
  marketingCarrierLogo: string | null;
  flightNumber: string;
  originCode: string;
  originName: string;
  destinationCode: string;
  destinationName: string;
  departureTime: string; // ISO 8601
  arrivalTime: string; // ISO 8601
  duration: string; // ISO 8601 or formatted
  aircraft: string; // "Not provided" if missing
  baggageAllowance: string; // e.g. "1 checked, 1 carry-on" or "Not provided"
}

export interface FlightSlice {
  id: string;
  direction: 'outbound' | 'return' | 'leg';
  originCode: string;
  originName: string;
  destinationCode: string;
  destinationName: string;
  departureTime: string;
  arrivalTime: string;
  duration: string;
  stops: number;
  segments: FlightSegment[];
}

export interface FlightOffer {
  id: string; // Original Duffel offer ID
  airlineName: string;
  airlineLogo: string | null;
  totalAmount: number;
  currency: string;
  expiresAt: string | null;
  fareConditions: string;
  slices: FlightSlice[];
}

export interface FlightSearchResponse {
  offers: FlightOffer[];
  searchParams: {
    origin: string;
    destination: string;
    departureDate: string;
    returnDate?: string;
    passengerCount: number;
    cabinClass: FlightCabinClass;
    tripType: 'one_way' | 'return';
  };
  fetchedAt: string;
  error?: {
    code: string;
    message: string;
  };
}

export interface HotelOption {
  id: string;
  name: string;
  image: string;
  rating: number;
  pricePerNight: number;
  address: string;
  amenities: string[];
  website: string;
}

export interface DailyItinerary {
  day: number;
  date: string;
  title: string;
  activities: {
    time: string;
    name: string;
    description: string;
    icon: 'food' | 'activity' | 'travel';
    /** Optional real coordinates (never invented) */
    latitude?: number;
    longitude?: number;
    /** Optional estimated duration in minutes */
    durationMinutes?: number;
    /** Optional travel time from previous stop (from OSRM when available) */
    travelTimeFromPrev?: string;
    /** Preserves manually added/locked activities during optimization */
    isPinned?: boolean;
    /** Preserves Feature 2 replanned activities */
    isReplanned?: boolean;
    replanReason?: string;
    /** Feature 3: Optional pre-computed explanation for this recommendation */
    explanation?: ActivityExplanation;
    /** Feature 4: Actual execution data for Planned vs Actual learning */
    actualExecution?: ActivityExecution;
  }[];
  /** Stage 3: Optimization warnings when a conflict/limit could not be resolved */
  optimizationWarnings?: string[];
  /** Stage 3: Grounded notes explaining why the day's order was chosen */
  optimizationNotes?: string[];
}

// --- Feature 3: Explainable AI Recommendations ---

export type ExplanationEvidenceType =
  | 'verified_provider_data'
  | 'database_information'
  | 'calculated_geographic_information'
  | 'user_provided_information'
  | 'estimated_information'
  | 'unavailable_information';

/** A single factual reason supporting a recommendation */
export interface ExplanationReason {
  /** Factor category: user_preference, theme, schedule, budget, destination, route, category, replan_context */
  factor: string;
  /** Human-readable reason label */
  label: string;
  /** Whether this reason is supported by actual data */
  supported: boolean;
  /** Stage 6: Explicit evidence provenance (no arbitrary confidence percentages) */
  evidenceType?: ExplanationEvidenceType;
}

/** Structured explanation for a recommended activity */
export interface ActivityExplanation {
  /** Brief summary sentence */
  summary: string;
  /** Structured list of factual reasons (2-4 items) */
  reasons: ExplanationReason[];
}

// --- Feature 4: Planned vs Actual Trip Learning ---

export type ActivityExecutionStatus = 'completed' | 'skipped' | 'started_late' | 'finished_early' | 'not_visited';

export interface ActivityExecution {
  status: ActivityExecutionStatus;
  actualStartTime?: string;
  actualEndTime?: string;
  actualDurationMinutes?: number;
  delayMinutes?: number;
  durationDifferenceMinutes?: number;
  userRating?: number; // 1-5
  userNote?: string;
  recordedAt: string;
}

export interface DayExecutionSummary {
  dayNumber: number;
  plannedCount: number;
  completedCount: number;
  skippedCount: number;
  averageDelayMinutes: number;
  averageExtraMinutes: number;
}

export interface TripExecutionSummary {
  activitiesPlanned: number;
  activitiesCompleted: number;
  activitiesSkipped: number;
  averageStartDelayMinutes: number;
  averageExtraActivityMinutes: number;
  onTimeActivitiesCount: number;
  daySummaries: DayExecutionSummary[];
}

export interface LearnedUserBehavior {
  observationCount: number;
  isStable: boolean; // true if observationCount >= 3
  typicalStartDelayMinutes?: number;
  frequentlySkippedCategories: string[];
  frequentlyCompletedCategories: string[];
  categoryDurationDeltas: Record<string, number>; // category -> avg extra mins
  summaryText: string;
}

export interface VisaRequirement {
  type: string;
  required: boolean;
  checklist: string[];
  processingTime: string;
}

export type TripLifecycleStatus = 'draft' | 'confirmed' | 'cancelled' | 'saved';

export interface DreamTripResult {
  id: string;
  destination: string;
  dates: string;
  travelers: number;
  totalEstimatedCost: number;
  highlights: string[];
  /** Lifecycle status: only confirmed (or legacy 'saved') plans appear in My Plans */
  status?: TripLifecycleStatus;
  flights: {
    outbound: FlightOption[];
    return: FlightOption[];
  };
  /** Phase 1: Normalized Duffel flight offers (test/live) */
  flightOffers?: FlightOffer[];
  /** Preserved Duffel offer ID selected by the user for future booking phase */
  selectedOfferId?: string;
  hotel: HotelOption;
  itinerary: DailyItinerary[];
  visa: VisaRequirement;
  route?: RouteSegment[];
}

// --- Phase 2.1: Hotelbeds Hotel Destination Search Types ---

export interface HotelDestination {
  code: string;
  name: string;
  countryCode: string;
}

export interface HotelDestinationSearchResponse {
  destinations: HotelDestination[];
  total: number;
  from: number;
  to: number;
}

// --- Phase 2.2: Hotelbeds Hotel Availability & CheckRate Types ---

export interface HotelCancellationPolicy {
  amount: number;
  from: string; // ISO timestamp in local destination time zone
}

export interface HotelRateOption {
  rateKey: string;
  rateClass: string; // 'NOR' | 'NRF' | etc.
  rateType: string; // 'BOOKABLE' | 'RECHECK'
  net: number;
  sellingRate: number | null;
  currency: string;
  boardCode: string;
  boardName: string;
  allotment: number | null;
  paymentType: string;
  cancellationPolicies: HotelCancellationPolicy[];
  rooms: number;
  adults: number;
  children: number;
}

export interface HotelRoomOption {
  code: string;
  name: string;
  rates: HotelRateOption[];
}

export interface HotelAvailabilityResult {
  code: number;
  name: string;
  starRating: number | null;
  categoryName: string;
  destinationCode: string;
  destinationName: string;
  zoneName: string | null;
  address: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  images: string[];
  amenities: string[];
  minRate: number;
  currency: string;
  rooms: HotelRoomOption[];
}

export interface HotelSearchRequest {
  destinationCode?: string;
  destinationName?: string;
  checkIn: string; // YYYY-MM-DD
  checkOut: string; // YYYY-MM-DD
  rooms: number;
  adults: number;
  children?: number;
  childrenAges?: number[];
}

export interface HotelSearchResponse {
  hotels: HotelAvailabilityResult[];
  destinationCode: string;
  checkIn: string;
  checkOut: string;
  total: number;
  fetchedAt: string;
}

export interface HotelCheckRateResponse {
  verified: boolean;
  hotelCode: number;
  hotelName: string;
  currency: string;
  rate: HotelRateOption;
  checkedAt: string;
}

// --- AI City Guide Types ---

export interface GeneratedPlace {
  id?: string;
  name: string;
  category: string;
  short_description: string;
  approx_visit_time_hours: number | string;
  best_time_to_visit: string;
  ideal_for: string;
  nearby_area: string;
  lat?: number;
  lng?: number;
  latitude?: number;
  longitude?: number;
  rating?: number;
  address?: string;
  mapUri?: string;
  distance?: number;
  distanceText?: string;
  travelTime?: string;
}