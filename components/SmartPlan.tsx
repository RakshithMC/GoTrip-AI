import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { 
  MapPin, Calendar, Users, Heart, Briefcase, 
  Palmtree, X, CheckCircle, Plane, Hotel, FileText, ExternalLink,
  ArrowRight, Sparkles, Map as MapIcon, Navigation, 
  Utensils, Search, Plus, Minus, Locate, Layers, ArrowLeft, 
  Loader2, Compass, Database, Clock, Sun, AlertCircle, Star, Check, ChevronDown, Wifi, Bed, Info,
  ShieldCheck, Upload, Trash2, File, User, Image as ImageIcon,
  DollarSign, FileWarning, Download, Car, Bus, Train, Footprints, Maximize2, Minimize2, RefreshCw
} from 'lucide-react';
import { toJpeg } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { DreamTripInput, DreamTripResult, TripTheme, UserProfile, GeneratedPlace, Attraction, RouteSegment, UserPreferences, ActivityExplanation, FlightOffer, PlannedLocation } from '../types';
import { generateDreamTrip } from '../services/mockSmartPlan';
import { mapOfferToFlightOptions } from '../services/flightService';
import { buildDestinationContext } from '../services/destinationContext';
import { FlightSummaryCard } from './FlightSummaryCard';
import { HotelAvailabilityCard } from './HotelAvailabilityCard';
import { TravelInsuranceCard } from './TravelInsuranceCard';
import { BudgetBreakdownCard } from './BudgetBreakdownCard';
import { TravelInsuranceQuote } from '../services/travelInsuranceService';
import { SelectedHotelState } from '../services/hotelRecommendationService';
import { getLearnedPreferenceProfile, LearnedPreferenceProfile } from '../services/preferenceLearningService';
import { resolveSmartDestination, ResolvedDestination } from '../services/smartDestinationResolver';
import { formatExactCurrency } from '../services/currencyService';
import {
  clearPlannerSessionSnapshot,
  createEmptyPlannerSession,
  savePlannerSessionSnapshot,
} from '../services/tripPlannerSession';
import { CityGuideSection } from './CityGuideModal';
import { CountryGuideSection } from './CountryGuideModal';
import { CURRENCIES, formatCurrency } from '../services/data';
import ReplanModal from './ReplanModal';
import { ExplanationModal } from './ExplanationModal';
import { RecordActualModal } from './RecordActualModal';
import { TripExecutionSummaryModal } from './TripExecutionSummaryModal';
import { buildActivityExplanation } from '../services/explanationService';
import { aggregateUserBehavior, recordActivityExecution } from '../services/executionService';
import { ItineraryActivity } from '../services/replanService';
import { updateItineraryInDatabase } from '../services/tripService';


interface SmartPlanProps {
  isOpen: boolean;
  onClose: () => void;
  userProfile: UserProfile;
  onSave: (plan: DreamTripResult) => Promise<{ success: boolean; error?: string } | void> | void;
  initialPlan?: DreamTripResult | null;
  onAddToWishlist: (attraction: Attraction | Attraction[]) => void;
  onRemoveFromWishlist: (id: string | string[]) => void;
  itinerary: Attraction[];
  language?: string;
  initialDestination?: { name: string; lat: number; lng: number } | null;
  isLoggedIn?: boolean;
  onOpenAuthModal?: () => void;
  /** Feature 1: user preferences for replanning context */
  userPreferences?: UserPreferences | null;
  /** Authenticated user ID for preference feedback */
  userId?: string;
  /** Optional callback to notify parent of plan updates (e.g. replanning) */
  onUpdatePlan?: (plan: DreamTripResult) => void;
}


const detectNominatimLocationType = (item: any): 'country' | 'airport' | 'city' | 'region' | 'other' => {
  const type = String(item?.type || '').toLowerCase();
  const cls = String(item?.class || '').toLowerCase();
  const addrType = String(item?.addresstype || '').toLowerCase();
  if (addrType === 'country' || type === 'country' || (cls === 'boundary' && item?.address?.country && !item?.address?.city && !item?.address?.town && !item?.address?.state)) {
    return 'country';
  }
  if (cls === 'aeroway' || type === 'aerodrome' || type === 'airport') return 'airport';
  if (['city', 'town', 'village', 'municipality', 'hamlet'].includes(addrType) || ['city', 'town', 'village'].includes(type)) {
    return 'city';
  }
  if (['state', 'province', 'region', 'county', 'state_district'].includes(addrType)) return 'region';
  return 'other';
};

const buildPlannedLocationFromNominatim = (item: any, fallbackName: string): PlannedLocation => {
  const addr = item?.address || {};
  const locType = detectNominatimLocationType(item);
  const cityName =
    locType === 'country'
      ? undefined
      : addr.city ||
        addr.town ||
        addr.village ||
        addr.municipality ||
        addr.county ||
        addr.state_district ||
        undefined;
  const countryName = addr.country || undefined;
  const countryCode = addr.country_code ? String(addr.country_code).toUpperCase() : undefined;
  const firstSegment = typeof item?.display_name === 'string' ? item.display_name.split(',')[0].trim() : '';
  const name = locType === 'country' ? countryName || firstSegment || fallbackName : cityName || firstSegment || fallbackName;

  return {
    name,
    lat: parseFloat(item.lat),
    lng: parseFloat(item.lon),
    cityName,
    countryName,
    countryCode,
    placeId: item?.place_id ? String(item.place_id) : undefined,
  };
};

interface MapSuggestion {
  placeId: string;
  primaryName: string;
  secondaryName: string;
  locationType: 'country' | 'airport' | 'city' | 'region' | 'other';
  raw: any;
}

const MapPicker: React.FC<{ 
  label: string; 
  value: PlannedLocation | null;
  onChange: (val: PlannedLocation) => void;
}> = ({ label, value, onChange }) => {
  const isDeparture = label.toLowerCase().includes('departure');
  const [isMapOpen, setIsMapOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<MapSuggestion[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState<number>(-1);
  const [tempLocation, setTempLocation] = useState<PlannedLocation | null>(value);
  const [resolution, setResolution] = useState<ResolvedDestination | null>(null);
  const [isResolving, setIsResolving] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);
  const markerInstanceRef = useRef<any>(null);
  const searchReqIdRef = useRef(0);
  const resolveReqIdRef = useRef(0);

  const getLeaflet = () => (window as any).L;

  const runSmartResolution = React.useCallback(async (loc: PlannedLocation) => {
    const reqId = ++resolveReqIdRef.current;
    setIsResolving(true);
    try {
      const resolved = await resolveSmartDestination(loc, loc.name, {
        includeHotelLookup: !isDeparture,
      });
      if (reqId !== resolveReqIdRef.current) return;
      setResolution(resolved);
    } catch {
      if (reqId !== resolveReqIdRef.current) return;
      setResolution(null);
    } finally {
      if (reqId === resolveReqIdRef.current) {
        setIsResolving(false);
      }
    }
  }, [isDeparture]);

  const moveMapTo = (lat: number, lng: number, zoom = 11) => {
    const L = getLeaflet();
    if (!L || !mapInstanceRef.current) return;
    mapInstanceRef.current.setView([lat, lng], zoom);
    if (markerInstanceRef.current) markerInstanceRef.current.remove();
    markerInstanceRef.current = L.marker([lat, lng]).addTo(mapInstanceRef.current);
  };

  useEffect(() => {
    if (isMapOpen && mapContainerRef.current && !mapInstanceRef.current) {
      const L = getLeaflet();
      if (!L) return;
      const startLat = value?.lat || 20;
      const startLng = value?.lng || 0;
      const startZoom = value ? 11 : 2;
      const map = L.map(mapContainerRef.current, { zoomControl: false, attributionControl: true }).setView([startLat, startLng], startZoom);
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { attribution: 'Esri, Maxar', maxZoom: 19 }).addTo(map);
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}').addTo(map);
      if (value) markerInstanceRef.current = L.marker([value.lat, value.lng]).addTo(map);
      map.on('click', async (e: any) => {
        const { lat, lng } = e.latlng;
        if (markerInstanceRef.current) markerInstanceRef.current.remove();
        markerInstanceRef.current = L.marker([lat, lng]).addTo(map);
        setShowDropdown(false);
        const pending: PlannedLocation = { name: 'Resolving location...', lat, lng };
        setTempLocation(pending);
        try {
           const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&lat=${lat}&lon=${lng}`);
           const data = await res.json();
           const loc = buildPlannedLocationFromNominatim({ ...data, lat, lon: lng }, 'Custom Location');
           setTempLocation(loc);
           setSearchQuery(loc.name);
           runSmartResolution(loc);
        } catch (err) {
          console.error(err);
          setTempLocation({ name: 'Selected Location', lat, lng });
        }
      });
      mapInstanceRef.current = map;
    }
    return () => { if (!isMapOpen && mapInstanceRef.current) { mapInstanceRef.current.remove(); mapInstanceRef.current = null; } };
  }, [isMapOpen]);

  useEffect(() => {
    if (isMapOpen) {
      setTempLocation(value);
      setSearchQuery(value?.name || '');
      setSuggestions([]);
      setShowDropdown(false);
      setSearchError(null);
      setHighlightedIdx(-1);
      if (value) {
        runSmartResolution(value);
      } else {
        setResolution(null);
      }
    }
  }, [isMapOpen, value, runSmartResolution]);

  // Debounced Nominatim autocomplete search with stale-response protection
  useEffect(() => {
    if (!isMapOpen) return;
    const q = searchQuery.trim();
    if (q.length < 2 || (tempLocation && q.toLowerCase() === tempLocation.name.toLowerCase() && !showDropdown)) {
      return;
    }

    const timer = setTimeout(async () => {
      const reqId = ++searchReqIdRef.current;
      setIsSearching(true);
      setSearchError(null);
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=6&q=${encodeURIComponent(q)}`
        );
        if (!res.ok) throw new Error('Search service unavailable');
        const data = await res.json();
        if (reqId !== searchReqIdRef.current) return;

        const seen = new Set<string>();
        const parsed: MapSuggestion[] = [];
        for (const item of Array.isArray(data) ? data : []) {
          const id = String(item.place_id || `${item.lat},${item.lon}`);
          if (seen.has(id)) continue;
          seen.add(id);
          const locType = detectNominatimLocationType(item);
          const parts = String(item.display_name || '').split(',').map((s) => s.trim()).filter(Boolean);
          const primaryName = parts[0] || q;
          const secondaryName = parts.slice(1, 4).join(', ');
          parsed.push({ placeId: id, primaryName, secondaryName, locationType: locType, raw: item });
        }
        setSuggestions(parsed);
        setHighlightedIdx(parsed.length > 0 ? 0 : -1);
        setShowDropdown(true);
      } catch {
        if (reqId !== searchReqIdRef.current) return;
        setSearchError('Unable to fetch location suggestions. Please retry.');
        setSuggestions([]);
        setShowDropdown(true);
      } finally {
        if (reqId === searchReqIdRef.current) setIsSearching(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [searchQuery, isMapOpen]);

  const handleSelectSuggestion = (s: MapSuggestion) => {
    const loc = buildPlannedLocationFromNominatim(s.raw, s.primaryName);
    setTempLocation(loc);
    setSearchQuery(s.primaryName);
    setShowDropdown(false);
    setSuggestions([]);
    setHighlightedIdx(-1);
    moveMapTo(loc.lat, loc.lng, s.locationType === 'country' ? 5 : 11);
    runSmartResolution(loc);
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (showDropdown && highlightedIdx >= 0 && suggestions[highlightedIdx]) {
      handleSelectSuggestion(suggestions[highlightedIdx]);
      return;
    }
    if (!searchQuery.trim()) return;

    setIsSearching(true);
    setSearchError(null);
    const reqId = ++searchReqIdRef.current;
    try {
      const response = await fetch(`https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&q=${encodeURIComponent(searchQuery)}&limit=1`);
      const data = await response.json();
      if (reqId !== searchReqIdRef.current) return;

      if (data && data.length > 0) {
        const loc = buildPlannedLocationFromNominatim(data[0], searchQuery.trim());
        setTempLocation(loc);
        setShowDropdown(false);
        moveMapTo(loc.lat, loc.lng, detectNominatimLocationType(data[0]) === 'country' ? 5 : 11);
        runSmartResolution(loc);
      } else {
        setSearchError('Location not found. Try a different city or country name.');
        setShowDropdown(true);
      }
    } catch {
      if (reqId !== searchReqIdRef.current) return;
      setSearchError('Search failed. Please check your connection and retry.');
      setShowDropdown(true);
    } finally {
      if (reqId === searchReqIdRef.current) setIsSearching(false);
    }
  };

  const handleSelectCountryCity = (city: { city: string; country: string; countryCode: string; airportCode: string; hotelDestinationCode?: string }) => {
    const loc: PlannedLocation = {
      name: `${city.city}, ${city.country}`,
      lat: tempLocation?.lat || 0,
      lng: tempLocation?.lng || 0,
      cityName: city.city,
      countryName: city.country,
      countryCode: city.countryCode,
      airportCode: city.airportCode,
      hotelDestinationCode: city.hotelDestinationCode,
    };
    setTempLocation(loc);
    setSearchQuery(loc.name);
    runSmartResolution(loc);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showDropdown || suggestions.length === 0) {
      if (e.key === 'Escape') setShowDropdown(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIdx((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIdx((prev) => (prev - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setShowDropdown(false);
    }
  };

  const handleZoom = (delta: number) => {
    if (mapInstanceRef.current) {
      mapInstanceRef.current.setZoom(mapInstanceRef.current.getZoom() + delta);
    }
  };

  const handleLocateMe = () => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition((pos) => {
        const { latitude, longitude } = pos.coords;
        moveMapTo(latitude, longitude, 13);
        fetch(`https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&lat=${latitude}&lon=${longitude}`)
          .then(res => res.json())
          .then(data => {
            const loc = buildPlannedLocationFromNominatim({ ...data, lat: latitude, lon: longitude }, 'My Location');
            setTempLocation(loc);
            setSearchQuery(loc.name);
            runSmartResolution(loc);
          });
      });
    }
  };

  const confirmLocation = () => {
    if (!tempLocation) return;
    const enriched: PlannedLocation = {
      ...tempLocation,
      airportCode: resolution?.selectedAirport?.iataCode || tempLocation.airportCode,
      hotelDestinationCode: resolution?.hotelDestinationCode || tempLocation.hotelDestinationCode,
      countryName: resolution?.countryName || tempLocation.countryName,
      countryCode: resolution?.countryCode || tempLocation.countryCode,
      cityName: resolution?.cityName || tempLocation.cityName,
    };
    onChange(enriched);
    setIsMapOpen(false);
  };

  const isCountryOnlySelection = resolution?.resolutionStatus === 'city_selection_required';

  return (
    <>
      <div className="space-y-1 flex-1 min-w-0">
        <h3 className="text-[10px] font-black text-[#94A3B8] uppercase tracking-widest pl-1">{label}</h3>
        <button 
          type="button" 
          onClick={() => setIsMapOpen(true)} 
          className="w-full px-4 py-3 bg-gray-50/50 dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800 rounded-2xl text-left flex items-center justify-between transition-all hover:bg-slate-50 dark:hover:bg-slate-800 shadow-sm min-h-[52px]"
        >
          <div className="flex items-center gap-3 overflow-hidden">
            <div className="p-1.5 bg-white dark:bg-slate-800 rounded-full text-[#4F46E5] shadow-sm shrink-0 border border-slate-100 dark:border-slate-700">
              <MapPin size={14} />
            </div>
            <p className="font-bold text-sm text-slate-800 dark:text-slate-200 truncate">
              {value ? value.name : 'Select Location'}
            </p>
          </div>
          <ArrowRight size={14} className="text-[#CBD5E1] shrink-0 ml-2" />
        </button>
      </div>
      {isMapOpen && createPortal(
        <div className="fixed inset-0 z-[100] bg-black flex flex-col animate-fade-in">
          <div className="absolute top-5 left-4 right-4 md:left-6 md:right-6 z-[500] flex items-start gap-3">
            <button
              type="button"
              onClick={() => setIsMapOpen(false)}
              aria-label="Close map picker"
              className="p-3 bg-white rounded-full shadow-2xl text-black shrink-0 hover:bg-gray-50 transition-colors"
            >
              <ArrowLeft size={22} strokeWidth={2.5} />
            </button>
            <div className="flex-1 max-w-2xl relative">
              <form onSubmit={handleSearch} className="relative shadow-2xl">
                <input 
                  autoFocus
                  value={searchQuery} 
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setShowDropdown(true);
                  }}
                  onKeyDown={handleKeyDown}
                  placeholder={isDeparture ? 'Search departure city or airport...' : 'Search destination...'}
                  className="w-full pl-12 pr-12 py-3.5 md:py-4 bg-white rounded-full outline-none text-slate-900 font-bold text-sm md:text-base shadow-sm" 
                />
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={20} />
                {isSearching && (
                  <div className="absolute right-4 top-1/2 -translate-y-1/2">
                    <Loader2 size={20} className="animate-spin text-indigo-600" />
                  </div>
                )}
              </form>

              {/* Smart Autocomplete Suggestions Dropdown */}
              {showDropdown && (suggestions.length > 0 || searchError || (!isSearching && searchQuery.trim().length >= 2)) && (
                <div className="mt-2 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden max-h-72 overflow-y-auto">
                  {searchError ? (
                    <div className="p-3.5 text-xs font-bold text-red-600 dark:text-red-400 flex items-center justify-between gap-2">
                      <span>{searchError}</span>
                      <button type="button" onClick={handleSearch} className="underline text-indigo-600 shrink-0">Retry</button>
                    </div>
                  ) : suggestions.length === 0 ? (
                    <div className="p-3.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      No matching places found for "{searchQuery}".
                    </div>
                  ) : (
                    suggestions.map((s, idx) => (
                      <button
                        key={s.placeId}
                        type="button"
                        onClick={() => handleSelectSuggestion(s)}
                        className={`w-full px-4 py-3 text-left flex items-center justify-between gap-3 transition-colors border-b last:border-b-0 border-slate-100 dark:border-slate-800 ${
                          idx === highlightedIdx
                            ? 'bg-indigo-50 dark:bg-indigo-950/40'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <MapPin size={16} className="text-indigo-500 shrink-0" />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{s.primaryName}</p>
                            {s.secondaryName && (
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{s.secondaryName}</p>
                            )}
                          </div>
                        </div>
                        <span className="shrink-0 px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-300">
                          {s.locationType}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
          <div className="w-full h-full relative">
            <div ref={mapContainerRef} className="w-full h-full" />
            
            <div className="absolute bottom-44 right-4 flex flex-col gap-3 z-[400]">
                 <button type="button" onClick={handleLocateMe} aria-label="Use current location" className="p-3.5 bg-white dark:bg-slate-800 rounded-full shadow-xl text-blue-600 hover:bg-gray-50 border border-gray-200 dark:border-slate-700">
                    <Locate size={22} />
                 </button>
                 <div className="flex flex-col bg-white dark:bg-slate-800 rounded-2xl shadow-xl border border-gray-200 dark:border-slate-700 overflow-hidden">
                    <button type="button" onClick={() => handleZoom(1)} aria-label="Zoom in" className="p-3.5 hover:bg-gray-50 text-gray-700 dark:text-white border-b border-gray-100 dark:border-slate-700"><Plus size={22} /></button>
                    <button type="button" onClick={() => handleZoom(-1)} aria-label="Zoom out" className="p-3.5 hover:bg-gray-50 text-gray-700 dark:text-white"><Minus size={22} /></button>
                 </div>
            </div>

            {tempLocation && (
              <div className="absolute bottom-0 left-0 right-0 p-5 md:p-6 bg-white dark:bg-slate-900 rounded-t-[2rem] shadow-2xl z-[500] animate-slide-up max-w-2xl md:mx-auto md:bottom-6 md:rounded-[2rem] md:border md:border-slate-200/70 dark:md:border-slate-700 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-lg md:text-xl font-black text-slate-900 dark:text-white truncate">{tempLocation.name}</h3>
                    {(resolution?.countryName || tempLocation.countryName) && (
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {resolution?.countryName || tempLocation.countryName}
                      </p>
                    )}
                  </div>
                  {isResolving && (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 shrink-0">
                      <Loader2 size={13} className="animate-spin" /> Resolving...
                    </span>
                  )}
                </div>

                {/* Live resolved airport & hotel preview */}
                {!isResolving && resolution && !isCountryOnlySelection && (
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    {resolution.selectedAirport && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-bold">
                        <Plane size={12} /> {resolution.selectedAirport.airportName} ({resolution.selectedAirport.iataCode})
                      </span>
                    )}
                    {!isDeparture && (
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-bold ${
                        resolution.hotelDestinationCode
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                      }`}>
                        <Hotel size={12} /> Hotels: {resolution.hotelDestinationCode ? 'Available' : 'Unavailable'}
                      </span>
                    )}
                  </div>
                )}

                {/* Country-only city selection prompt (never auto-selects a random city) */}
                {!isResolving && isCountryOnlySelection && (
                  <div className="p-3 bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 rounded-2xl space-y-2">
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      Which city in {tempLocation.name} {isDeparture ? 'are you departing from' : 'would you like to visit'}?
                    </p>
                    {resolution.suggestedCities.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {resolution.suggestedCities.map((c) => (
                          <button
                            key={c.airportCode}
                            type="button"
                            onClick={() => handleSelectCountryCity(c)}
                            className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white hover:bg-[#4F46E5] hover:text-white hover:border-[#4F46E5] transition-colors"
                          >
                            {c.city}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">
                        Please search for a specific city name in the search bar above.
                      </p>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={confirmLocation}
                  disabled={isCountryOnlySelection}
                  className="w-full bg-[#9333EA] hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed text-white py-3.5 md:py-4 rounded-2xl font-black text-base md:text-lg shadow-xl transition-all"
                >
                  {isCountryOnlySelection
                    ? 'Select a city above to continue'
                    : isDeparture
                    ? 'Set as Departure'
                    : 'Set as Destination'}
                </button>
              </div>
            )}
          </div>
        </div>, document.body
      )}
    </>
  );
};

const RouteMap = React.forwardRef<any, { route?: RouteSegment[] }>(({ route = [] }, ref) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const getLeaflet = () => (window as any).L;

  React.useImperativeHandle(ref, () => ({
    getMapImage: async () => {
      if (!mapContainerRef.current) return null;
      
      // Hide UI elements for a clean capture
      const elementsToHide = mapContainerRef.current.querySelectorAll('.leaflet-control-container, .absolute');
      elementsToHide.forEach((el: any) => { if(el) el.style.opacity = '0'; });
      
      try {
        // Give Leaflet a moment to settle if needed
        return await toJpeg(mapContainerRef.current, { 
          pixelRatio: 1.5,
          quality: 0.9,
          canvasWidth: mapContainerRef.current.offsetWidth,
          canvasHeight: mapContainerRef.current.offsetHeight,
          cacheBust: false,
          backgroundColor: '#ffffff'
        });
      } catch (err) {
        console.error("Failed to capture map:", err);
        return null;
      } finally {
        // Restore UI elements
        elementsToHide.forEach((el: any) => { if(el) el.style.opacity = '1'; });
      }
    }
  }));

  useEffect(() => {
    if (mapContainerRef.current && !mapInstanceRef.current) {
      const L = getLeaflet();
      if (!L) return;

      const map = L.map(mapContainerRef.current, { 
        zoomControl: false, // Turn off default to avoid clutter
        scrollWheelZoom: true,
        dragging: true 
      }).setView([20, 0], 2);
      
      // Reliable Hybrid Satellite Tiles
      L.tileLayer('https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
        attribution: '&copy; Google Maps',
        maxZoom: 22,
        subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
        crossOrigin: true // Crucial for image capture
      }).addTo(map);

      const bounds: any[] = [];

      (route || []).forEach((segment) => {
        if (!segment.coords || segment.coords.length < 2) return;
        
        const pathCoords = segment.coords;
        bounds.push(...pathCoords);

        let color = '#3B82F6'; 
        let weight = 4;
        let finalPathCoords: [number, number][] = pathCoords;

        // Visual Logic per Mode
        if (segment.mode === 'Flight') {
            color = '#f97316'; 
            weight = 4;
            const start = pathCoords[0];
            const end = pathCoords[1];
            const numPoints = 100;
            const arcCoords: [number, number][] = [];
            for (let i = 0; i <= numPoints; i++) {
                const f = i / numPoints;
                const lat = start[0] + (end[0] - start[0]) * f;
                const lng = start[1] + (end[1] - start[1]) * f;
                const archHeight = Math.sin(Math.PI * f) * 12; 
                arcCoords.push([lat + archHeight, lng]);
            }
            finalPathCoords = arcCoords;
            L.polyline(arcCoords, { 
              color, 
              weight, 
              opacity: 0.9,
              lineJoin: 'round'
            }).addTo(map);
            
            const midIndex = Math.floor(arcCoords.length / 2);
            const mid = arcCoords[midIndex];
            
            // Plane Icon
            const planeIcon = L.divIcon({
              html: `<div class="text-orange-500 filter drop-shadow-lg"><svg style="transform: rotate(45deg);" xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3.5c-.5-.5-2.5 0-4 1.5L13.5 8.5 5.3 6.7c-1.1-.3-2.3.3-2.8 1.4-.5 1.1-.1 2.4 1 3.1l6.4 4.8-2.8 2.8-2.7-.7c-.7-.2-1.4.1-1.8.7l-.5.7c-.2.4-.2.8-.1 1.2s.4.7.9.8l3.3.7.7 3.3c.1.5.4.8.8.9s.8.1 1.2-.1l.7-.5c.6-.4.9-1.1.7-1.8l-.7-2.7 2.8-2.8 4.8 6.4c.7 1.1 2 1.5 3.1 1 1.1-.5 1.7-1.7 1.4-2.8z"/></svg></div>`,
              className: '',
              iconSize: [32, 32],
              iconAnchor: [16, 16]
            });
            L.marker(mid, { icon: planeIcon }).addTo(map);

            const cleanName = (name: string) => {
              if (name.includes('Bengaluru')) return 'Bangalore';
              if (name.includes('Dubai Emirate')) return 'Dubai';
              return name.split(',')[0];
            };
            const routeText = `${cleanName(segment.from)} to ${cleanName(segment.to)}`;

            // Label
            const labelIcon = L.divIcon({
              html: `<div class="whitespace-nowrap"><p class="text-[11px] font-black tracking-widest text-[#f97316] uppercase filter drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">Flight Route</p><p class="text-[9px] font-bold text-white uppercase tracking-tighter filter drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">${routeText}</p></div>`,
              className: '',
              iconSize: [120, 30],
              iconAnchor: [60, -20]
            });
            L.marker(mid, { icon: labelIcon }).addTo(map);

        } else if (segment.mode === 'Train') {
            color = '#cbd5e1'; 
            weight = 6;
            // Rail Background
            L.polyline(pathCoords, { color: '#1e293b', weight: weight + 2, opacity: 0.6 }).addTo(map);
            // Rail Track
            L.polyline(pathCoords, { color, weight, dashArray: '8, 12', opacity: 1 }).addTo(map);
            
            const mid = pathCoords[Math.floor(pathCoords.length / 2)];
            const trainIcon = L.divIcon({
                html: `<div class="text-white filter drop-shadow-md bg-slate-800 p-1.5 rounded-lg border-2 border-slate-300"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3.1V7a4 4 0 0 0 8 0V3.1"/><path d="m9 15 3-3 3 3"/><path d="M11 22 8 18"/><path d="m13 22 3-4"/><path d="M14 18H8a4 4 0 0 1-4-4V8c0-3 2-5 5-5h6c3 0 5 2 5 5v6a4 4 0 0 1-4 4Z"/></svg></div>`,
                className: '',
                iconSize: [32, 32],
                iconAnchor: [16, 16]
            });
            L.marker(mid, { icon: trainIcon }).addTo(map);

            const labelIcon = L.divIcon({
                html: `<div class="whitespace-nowrap"><p class="text-[11px] font-black tracking-widest text-[#94a3b8] uppercase filter drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">Railway Route</p></div>`,
                className: '',
                iconSize: [120, 20],
                iconAnchor: [60, 24]
            });
            L.marker(mid, { icon: labelIcon }).addTo(map);

        } else if (segment.mode === 'Bus') {
            color = '#facc15'; 
            weight = 10;
            // Bus Road Base
            L.polyline(pathCoords, { color: '#ca8a04', weight: weight + 2, opacity: 0.3 }).addTo(map);
            // Bus Route
            L.polyline(pathCoords, { color, weight, opacity: 0.9 }).addTo(map);
            // Dash center
            L.polyline(pathCoords, { color: '#ffffff', weight: 1.5, dashArray: '12, 12', opacity: 0.8 }).addTo(map);
            
            const mid = pathCoords[Math.floor(pathCoords.length / 2)];
            const busIcon = L.divIcon({
                html: `<div class="text-yellow-900 bg-yellow-400 p-1.5 rounded-xl border-2 border-yellow-200 shadow-xl"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="16" height="10" x="4" y="7" rx="2"/><path d="m9 17 3-3 3 3"/><path d="M11 22 8 18"/><path d="m13 22 3-4"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/></svg></div>`,
                className: '',
                iconSize: [32, 32],
                iconAnchor: [16, 16]
            });
            L.marker(mid, { icon: busIcon }).addTo(map);

            const labelIcon = L.divIcon({
                html: `<div class="whitespace-nowrap"><p class="text-[11px] font-black tracking-widest text-yellow-400 uppercase filter drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">Bus Route</p></div>`,
                className: '',
                iconSize: [120, 20],
                iconAnchor: [60, 24]
            });
            L.marker(mid, { icon: labelIcon }).addTo(map);

        } else if (segment.mode === 'Walking') {
            color = '#22c55e'; 
            weight = 5;
            // Walking Path (Dotted)
            L.polyline(pathCoords, { 
                color, 
                weight, 
                dashArray: '2, 10', 
                opacity: 0.9,
                lineCap: 'round'
            }).addTo(map);
            
            const mid = pathCoords[Math.floor(pathCoords.length / 2)];
            const walkIcon = L.divIcon({
                html: `<div class="text-white bg-green-600 p-1.5 rounded-full border-2 border-white shadow-lg"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 16 3-3.6C5.5 11.5 6 11 7 11c1 0 1.5.5 2 1.4L12 16"/><path d="M11 6c1 0 1.5.5 2 1.4L16 11c1 0 1.5-.5 2-1.4L21 6"/></svg></div>`,
                className: '',
                iconSize: [28, 28],
                iconAnchor: [14, 14]
            });
            L.marker(mid, { icon: walkIcon }).addTo(map);

            const labelIcon = L.divIcon({
                html: `<div class="whitespace-nowrap flex flex-col items-center"><p class="text-[10px] font-black tracking-widest text-green-400 uppercase filter drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">Walking Trail</p></div>`,
                className: '',
                iconSize: [120, 20],
                iconAnchor: [60, 24]
            });
            L.marker(mid, { icon: labelIcon }).addTo(map);
        } else {
            L.polyline(pathCoords, { color, weight, opacity: 0.8 }).addTo(map);
        }
      });

      // Start/End Pins
      const safeRoute = route || [];
      if (safeRoute.length > 0 && safeRoute[0]?.coords?.[0] && safeRoute[safeRoute.length-1]?.coords?.[1]) {
          const first = safeRoute[0].coords[0];
          const last = safeRoute[safeRoute.length-1].coords[1];
          
          const startPin = L.divIcon({
              html: `<div class="flex flex-col items-center"><div class="px-2 py-1 bg-white rounded shadow-lg border border-slate-200 text-[9px] font-black uppercase mb-1">Start</div><div class="w-4 h-4 bg-blue-600 rounded-full border-4 border-white shadow-xl"></div></div>`,
              className: '',
              iconSize: [50, 40],
              iconAnchor: [25, 40]
          });
          L.marker(first, { icon: startPin }).addTo(map);
      }

      if (bounds.length > 0) {
        map.fitBounds(bounds, { padding: [50, 50], maxZoom: 15 });
      }

      mapInstanceRef.current = map;
    }
  }, [route]);

  useEffect(() => {
    if (mapInstanceRef.current) {
      setTimeout(() => {
        mapInstanceRef.current.invalidateSize();
      }, 300);
    }
  }, [isFullscreen]);

  return (
    <div className={`transition-all duration-500 ease-in-out ${
      isFullscreen 
        ? "fixed inset-0 z-[10000] bg-slate-900" 
        : "w-full h-[275px] rounded-[2.5rem] overflow-hidden shadow-2xl border border-slate-200 dark:border-slate-800 relative group animate-fade-in"
    }`}>
      <div ref={mapContainerRef} className="w-full h-full contrast-[1.1] brightness-[1.1] saturate-[1.1]" />
      
      {/* Control Elements */}
      <div className="absolute top-6 left-6 z-[1001] flex flex-col gap-4">
        {/* Zoom Controls */}
        <div className="flex flex-col gap-2">
            <button 
                onClick={() => mapInstanceRef.current?.zoomIn()}
                className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl p-3 rounded-xl shadow-2xl border border-white/40 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-slate-800 transition-all text-slate-800 dark:text-white"
                title="Zoom In"
            >
                <Plus size={20} />
            </button>
            <button 
                onClick={() => mapInstanceRef.current?.zoomOut()}
                className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl p-3 rounded-xl shadow-2xl border border-white/40 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-slate-800 transition-all text-slate-800 dark:text-white"
                title="Zoom Out"
            >
                <Minus size={20} />
            </button>
        </div>

        {/* Action Controls */}
        <button 
            onClick={() => setIsFullscreen(!isFullscreen)}
            className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl p-3 rounded-xl shadow-2xl border border-white/40 dark:border-white/10 hover:bg-blue-600 hover:text-white transition-all text-slate-800 dark:text-white"
            title={isFullscreen ? "Exit Fullscreen" : "View Fullscreen"}
        >
            {isFullscreen ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
        </button>
      </div>

    </div>
  );
});

const visaDocumentTypes = [
  { id: 'passport', label: 'Passport', icon: FileText, bg: 'bg-blue-50', color: 'text-blue-600' },
  { id: 'id', label: 'ID', icon: User, bg: 'bg-indigo-50', color: 'text-indigo-600' },
  { id: 'photo', label: 'Photo', icon: ImageIcon, bg: 'bg-purple-50', color: 'text-purple-600' },
];

export const SmartPlan: React.FC<SmartPlanProps> = ({
  isOpen,
  onClose,
  userProfile,
  onSave,
  initialPlan,
  onAddToWishlist,
  onRemoveFromWishlist,
  itinerary,
  initialDestination,
  isLoggedIn = false,
  onOpenAuthModal,
  userPreferences,
  userId,
  onUpdatePlan,
}) => {
  const [step, setStep] = useState<'input' | 'loading' | 'result'>('input');
  const [tripResult, setTripResult] = useState<DreamTripResult | null>(null);
  const [activeTab, setActiveTab] = useState('Overview');
  const [activeSection, setActiveSection] = useState<'planner' | 'city' | 'country'>('planner');
  const [visaFiles, setVisaFiles] = useState<File[]>([]);
  const visaFileInputRef = useRef<HTMLInputElement>(null);
  const routeMapRef = useRef<any>(null);

  // ── Feature 2: Replan state ──────────────────────────────────────────────
  // ── Feature 3: Explainable AI state ──────────────────────────────────────
  const [explanationTarget, setExplanationTarget] = useState<{
    activity: any;
    explanation: ActivityExplanation | null;
  } | null>(null);

  const handleOpenExplanation = (act: any, dayNumber: number, dayTitle: string) => {
    if (act.explanation) {
      setExplanationTarget({
        activity: act,
        explanation: act.explanation,
      });
      return;
    }
    const explanation = buildActivityExplanation({
      activityName: act.name,
      activityDescription: act.description,
      activityIcon: act.icon,
      destination: tripResult?.destination || '',
      theme: tripInput.theme,
      dayNumber,
      totalDays: tripResult?.itinerary?.length || 1,
      dayTitle,
      userPreferences,
    });
    setExplanationTarget({
      activity: act,
      explanation,
    });
  };

  const [replanTarget, setReplanTarget] = useState<{
    activity: ItineraryActivity;
    activityIndex: number;
    dayIndex: number;
  } | null>(null);

  // ── Feature 4: Planned vs Actual execution tracking state ─────────────────
  const [actualTarget, setActualTarget] = useState<{
    activity: any;
    activityIndex: number;
    dayIndex: number;
    dayNumber: number;
  } | null>(null);

  const [isSummaryModalOpen, setIsSummaryModalOpen] = useState(false);
  const [selectedHotel, setSelectedHotel] = useState<SelectedHotelState | null>(null);
  const [selectedInsurance, setSelectedInsurance] = useState<TravelInsuranceQuote | null>(null);
  const [learnedPreferences, setLearnedPreferences] = useState<LearnedPreferenceProfile | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [liveEstimatedCost, setLiveEstimatedCost] = useState<number | null>(null);
  const confirmInFlightRef = useRef(false);

  const handleConfirmTrip = async () => {
    if (!tripResult || confirmInFlightRef.current) return;
    if (!tripResult.destination?.trim() || !tripResult.dates?.trim()) {
      setConfirmError('Destination and travel dates are required before confirming your trip.');
      return;
    }

    confirmInFlightRef.current = true;
    setIsConfirming(true);
    setConfirmError(null);

    try {
      const confirmedTrip: DreamTripResult = {
        ...tripResult,
        totalEstimatedCost:
          liveEstimatedCost !== null && liveEstimatedCost >= 0
            ? liveEstimatedCost
            : tripResult.totalEstimatedCost,
        status: 'confirmed',
      };
      const res = await onSave(confirmedTrip);
      if (res && res.success === false) {
        setConfirmError(res.error || 'Could not save your trip plan. Please retry.');
        return;
      }
      setTripResult(confirmedTrip);
      onClose();
    } catch (err: any) {
      setConfirmError(err?.message || 'Network error while saving your trip plan. Please retry.');
    } finally {
      confirmInFlightRef.current = false;
      setIsConfirming(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (!isOpen || !userId) {
      setLearnedPreferences(null);
      return;
    }
    getLearnedPreferenceProfile(userId, userPreferences)
      .then((profile) => {
        if (!cancelled) setLearnedPreferences(profile);
      })
      .catch(() => {
        if (!cancelled) setLearnedPreferences(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, userId, userPreferences]);

  const handleSaveActualExecution = async (exec: import('../types').ActivityExecution) => {
    if (!actualTarget || !tripResult) return;
    const { dayNumber, activityIndex } = actualTarget;

    const res = await recordActivityExecution({
      userId: userId || 'local_user',
      trip: tripResult,
      dayNumber,
      activityIndex,
      execution: exec,
    });

    if (res.success && res.updatedTrip) {
      setTripResult(res.updatedTrip);
      if (onUpdatePlan) {
        onUpdatePlan(res.updatedTrip);
      }
    }
  };

  const currency = CURRENCIES.find(c => c.code === userProfile.currency) || CURRENCIES[0];
  const [tripInput, setTripInput] = useState<DreamTripInput>({ 
    departureLocation: null, 
    destinationLocation: null, 
    startDate: '', 
    endDate: '', 
    budget: 200000, 
    travelers: 1, 
    theme: 'Relax',
    needsFlight: true,
    needsAccommodation: true,
    needsItinerary: true,
    needsInsurance: true
  });

  // Single authoritative Origin & Destination contexts derived from AI Planner inputs
  const rawOriginName = tripInput.departureLocation?.name || tripResult?.route?.[0]?.from;
  const originContext = React.useMemo(
    () =>
      buildDestinationContext(
        tripInput.departureLocation,
        rawOriginName && rawOriginName !== 'Unknown Departure' ? rawOriginName : undefined
      ),
    [tripInput.departureLocation, rawOriginName]
  );

  const destinationContext = React.useMemo(
    () => buildDestinationContext(tripInput.destinationLocation, tripResult?.destination),
    [tripInput.destinationLocation, tripResult?.destination]
  );

  const tabs = ['Overview'];
  if (tripInput.needsItinerary || (tripResult?.itinerary && tripResult.itinerary.length > 0)) tabs.push('Itinerary');
  if (tripInput.needsAccommodation || tripResult?.hotel) tabs.push('Accommodation');
  if (tripInput.needsInsurance) tabs.push('Travel Insurance');
  if (tripInput.needsFlight || tripResult?.visa || (tripResult?.flights && (tripResult.flights.outbound?.length > 0 || tripResult.flights.return?.length > 0))) tabs.push('Visa');

  useEffect(() => {
    if (isOpen) {
      if (initialPlan) {
        setTripResult(initialPlan);
        setSelectedHotel(null);
        setSelectedInsurance(null);
        setLiveEstimatedCost(null);
        setStep('result');
        savePlannerSessionSnapshot(createEmptyPlannerSession(tripInput, initialPlan));
        setActiveTab('Overview');
        setTripInput(prev => ({
          ...prev,
          needsFlight: !!(initialPlan.flights && (initialPlan.flights.outbound?.length > 0 || initialPlan.flights.return?.length > 0)),
          needsAccommodation: !!initialPlan.hotel,
          needsItinerary: !!(initialPlan.itinerary && initialPlan.itinerary.length > 0),
        }));
      } else {
        // Reset state for a fresh generation session
        setStep('input');
        setTripResult(null);
        setSelectedHotel(null);
        setSelectedInsurance(null);
        setLiveEstimatedCost(null);
        clearPlannerSessionSnapshot();
        setActiveTab('Overview');
        setVisaFiles([]);

        // Handle initial destination if provided
        if (initialDestination) {
          setTripInput(prev => ({
            ...prev,
            destinationLocation: initialDestination,
            needsFlight: true,
            needsAccommodation: true,
            needsItinerary: true,
          }));
        } else {
          setTripInput({ 
            departureLocation: null, 
            destinationLocation: null, 
            startDate: '', 
            endDate: '', 
            budget: 200000, 
            travelers: 1, 
            theme: 'Relax',
            needsFlight: true,
            needsAccommodation: true,
            needsItinerary: true
          });
        }
      }
    }
  }, [isOpen, initialPlan, initialDestination]);

  if (!isOpen) return null;

  // ── Feature 2: Apply replacement to local trip result state ──────────────
  const handleApplyReplan = (replacement: ItineraryActivity) => {
    if (!replanTarget || !tripResult) return;
    const { dayIndex, activityIndex } = replanTarget;

    const targetDay = tripResult.itinerary[dayIndex];
    const dayNumber = targetDay?.day ?? dayIndex + 1;

    const updatedActivities = targetDay.activities.map((act, aIdx) =>
      aIdx !== activityIndex ? act : {
        ...replacement,
        // Preserve icon type compatibility
        icon: (replacement.icon === 'food' || replacement.icon === 'travel' ? replacement.icon : 'activity') as 'food' | 'activity' | 'travel',
      }
    );

    const updatedItinerary = tripResult.itinerary.map((day, dIdx) => {
      if (dIdx !== dayIndex) return day;
      return { ...day, activities: updatedActivities };
    });

    const updatedTrip: DreamTripResult = {
      ...tripResult,
      itinerary: updatedItinerary,
    };

    setTripResult(updatedTrip);
    setReplanTarget(null);

    // Notify parent to keep savedPlans updated
    if (onUpdatePlan) {
      onUpdatePlan(updatedTrip);
    }

    // Persist single affected day to database if user is authenticated and trip is saved
    if (userId && tripResult.id) {
      updateItineraryInDatabase(userId, tripResult.id, dayNumber, updatedActivities).catch(err => {
        console.warn('[SmartPlan] Error persisting replanned itinerary to DB:', err);
      });
    }
  };

  const handleGenerate = async () => {
    if (!isLoggedIn) {
      if (onOpenAuthModal) onOpenAuthModal();
      return;
    }

    if (!tripInput.destinationLocation || !tripInput.startDate || !tripInput.endDate) {
      alert("Please specify destination and dates.");
      return;
    }
    setStep('loading');
    try {
      const result = await generateDreamTrip(tripInput, {
        userPreferences,
      });
      setTripResult(result);
      setSelectedHotel(null);
      setLiveEstimatedCost(null);
      setConfirmError(null);
      setStep('result');
    } catch (error) { 
        console.error(error);
        setStep('input'); 
        alert("Generation failed."); 
    }
  };

  const handleVisaFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const newFiles = Array.from(e.target.files);
      setVisaFiles(prev => [...prev, ...newFiles]);
    }
  };

  const removeVisaFile = (index: number) => {
    setVisaFiles(prev => prev.filter((_, i) => i !== index));
  };

  const handleExportPlan = async () => {
    try {
      if (!tripResult) return;
      
      // Capture the map image if available
      let mapImage = null;
      if (routeMapRef.current) {
          try {
            mapImage = await routeMapRef.current.getMapImage();
          } catch (e) {
            console.error("Map capture failed", e);
          }
      }

      const doc = new jsPDF();
    const margin = 20;
    let y = 20;

    // BRAND COLORS
    const PURPLE = [147, 51, 234];
    const INDIGO = [79, 70, 229];
    const SLATE_DARK = [15, 23, 42];
    const SLATE_BODY = [51, 65, 85];
    const SLATE_LIGHT = [148, 163, 184];
    const EMERALD = [16, 185, 129];

    const addBrandHeader = () => {
      doc.setFillColor(PURPLE[0], PURPLE[1], PURPLE[2]);
      doc.rect(0, 0, 210, 45, 'F');
      
      doc.setFontSize(28);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(255, 255, 255);
      doc.text("GOTRIP AI", margin, 25);
      
      doc.setFontSize(11);
      doc.setFont('helvetica', 'normal');
      doc.text("Your Ultimate Travel Dossier", margin, 33);
      y = 60;
    };

    const addPageHeader = (title: string) => {
      doc.setFillColor(PURPLE[0], PURPLE[1], PURPLE[2]);
      doc.rect(0, 0, 210, 30, 'F');
      doc.setFontSize(20);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(255, 255, 255);
      doc.text(title, margin, 20);
      y = 45;
    };

    const addText = (text: string, fontSize = 10, style = 'normal', color = SLATE_BODY, xOffset = 0) => {
      doc.setFontSize(fontSize);
      doc.setFont('helvetica', style);
      doc.setTextColor(color[0], color[1], color[2]);
      const lines = doc.splitTextToSize(text, 170 - xOffset);
      
      if (y + (lines.length * (fontSize * 0.5)) > 275) {
        doc.addPage();
        addPageHeader("CONTINUED");
      }
      
      doc.text(lines, margin + xOffset, y);
      y += (lines.length * (fontSize * 0.5)) + 4;
    };

    const addSectionHeader = (title: string) => {
      y += 4;
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.5);
      doc.line(margin, y, 190, y);
      y += 8;
      doc.setFontSize(14);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(PURPLE[0], PURPLE[1], PURPLE[2]);
      doc.text(title, margin, y);
      y += 8;
    };

    // PAGE 1: TRIP OVERVIEW & HIGHLIGHTS
    addBrandHeader();
    addText(tripResult.destination.toUpperCase(), 24, 'bold', SLATE_DARK);
    
    // From where to where
    const routeText = `${tripInput.departureLocation?.name || 'Your Location'} to ${tripResult.destination}`;
    addText(routeText, 14, 'bold', INDIGO);
    
    addText(`Dates: ${tripResult.dates}`, 11, 'normal', SLATE_BODY);
    addText(`${tripResult.travelers} Travelers • Theme: ${tripInput.theme}`, 11, 'normal', SLATE_LIGHT);
    y += 5;
    
    addSectionHeader("CURATED HIGHLIGHTS");
    tripResult.highlights.forEach((h, i) => {
      doc.setFillColor(245, 243, 255);
      doc.roundedRect(margin - 2, y - 5, 174, 10, 1, 1, 'F');
      addText(`${i + 1}. ${h}`, 11, 'normal', SLATE_BODY, 5);
      y += 2;
    });

    // PAGE 2: FLIGHT LOGISTICS (uses exact selected Duffel offer when available)
    doc.addPage();
    addPageHeader("FLIGHT LOGISTICS");
    const selectedFlightOffer =
      tripResult.flightOffers?.find((o) => o.id === tripResult.selectedOfferId) || null;
    if (selectedFlightOffer) {
      addText("Provider: Duffel Test API (test offer — not a purchased ticket)", 9, 'italic', SLATE_LIGHT);
      addText(`${selectedFlightOffer.airlineName}`, 14, 'bold', SLATE_DARK);
      addText(
        `Total Selected Offer Price: ${selectedFlightOffer.currency} ${selectedFlightOffer.totalAmount.toFixed(2)} (${tripResult.travelers} traveler${tripResult.travelers > 1 ? 's' : ''})`,
        11,
        'bold',
        INDIGO
      );
      y += 2;
      selectedFlightOffer.slices.forEach((slice) => {
        const firstSeg = slice.segments[0];
        addSectionHeader(slice.direction.toUpperCase());
        addText(`${slice.originName} (${slice.originCode})  --->  ${slice.destinationName} (${slice.destinationCode})`, 11, 'bold', SLATE_BODY);
        addText(`Departure: ${slice.departureTime} | Arrival: ${slice.arrivalTime}`, 10, 'normal', SLATE_BODY);
        addText(`Duration: ${slice.duration} | Stops: ${slice.stops === 0 ? 'Non-stop' : slice.stops}${firstSeg?.flightNumber ? ` | Flight: ${firstSeg.flightNumber}` : ''}`, 10, 'normal', SLATE_LIGHT);
        y += 3;
      });
    } else if (
      tripResult.flights?.outbound?.length > 0 ||
      tripResult.flights?.return?.length > 0
    ) {
      ['outbound', 'return'].forEach(type => {
        const f = tripResult.flights[type as keyof typeof tripResult.flights][0];
        if (f) {
          addSectionHeader(type.toUpperCase());
          doc.setFont('helvetica', 'bold');
          addText(`${f.airline} (${f.flightNumber})`, 12, 'bold', SLATE_DARK);
          addText(`${f.origin}  ---->  ${f.destination}`, 11, 'bold', SLATE_BODY);
          addText(`Boarding: ${f.departureTime} | Dropping: ${f.arrivalTime}`, 10, 'normal', SLATE_BODY);
          addText(`Duration: ${f.duration}`, 10, 'normal', SLATE_LIGHT);
          y += 5;
        }
      });
    } else {
      addText("Not selected", 12, 'bold', SLATE_LIGHT);
      addText("No flight offer was selected for this trip plan.", 10, 'normal', SLATE_BODY);
    }

    // PAGE 3: ACCOMMODATION (uses exact selected Hotelbeds hotel & rate when available)
    doc.addPage();
    addPageHeader("ACCOMMODATION");
    if (selectedHotel) {
      addText("Provider: Hotelbeds Test API (selected test rate — not a confirmed booking)", 9, 'italic', SLATE_LIGHT);
      addText(selectedHotel.hotelName, 18, 'bold', SLATE_DARK);
      addText(`Room: ${selectedHotel.roomName}`, 11, 'bold', SLATE_BODY);
      addText(`Board Basis: ${selectedHotel.rate.boardName}`, 10, 'normal', SLATE_BODY);
      addText(`Check-in: ${tripInput.startDate || 'N/A'} | Check-out: ${tripInput.endDate || 'N/A'}`, 10, 'normal', SLATE_BODY);
      addText(`Guests: ${selectedHotel.rate.adults} adult(s), ${selectedHotel.rate.children} child(ren) | Rooms: ${selectedHotel.rate.rooms}`, 10, 'normal', SLATE_BODY);
      addText(
        `Selected Rate: ${selectedHotel.originalCurrency} ${selectedHotel.originalAmount.toFixed(2)} (total stay)${selectedHotel.isVerified ? ' • Verified via CheckRate' : ' • Unverified'}`,
        11,
        'bold',
        INDIGO
      );
      const cancelText =
        selectedHotel.rate.rateClass === 'NRF'
          ? 'Non-refundable'
          : selectedHotel.rate.cancellationPolicies.length > 0
          ? selectedHotel.rate.cancellationPolicies.map((p) => `${selectedHotel.originalCurrency} ${p.amount} from ${p.from}`).join('; ')
          : 'Not provided';
      addText(`Cancellation Policy: ${cancelText}`, 10, 'normal', SLATE_LIGHT);
      addText(`Selection Source: ${selectedHotel.selectionSource === 'ai_recommended' ? 'AI Recommended' : 'Manual Selection'}`, 9, 'italic', SLATE_LIGHT);
    } else {
      addText("Not selected", 12, 'bold', SLATE_LIGHT);
      addText("No accommodation option was selected from Hotelbeds for this trip plan.", 10, 'normal', SLATE_BODY);
    }
    if (liveEstimatedCost !== null) {
      addSectionHeader("ESTIMATED TOTAL COST");
      addText(
        `${userProfile.currency || 'INR'} ${Math.round(liveEstimatedCost).toLocaleString()}`,
        14,
        'bold',
        EMERALD
      );
    }
    y += 5;

    // PAGE 4+: ITINERARY
    doc.addPage();
    addPageHeader("DAILY ITINERARY");
    tripResult.itinerary.forEach(day => {
      if (y > 240) {
        doc.addPage();
        addPageHeader("DAILY ITINERARY (CONTINUED)");
      }
      
      doc.setFillColor(238, 242, 255);
      doc.roundedRect(margin - 2, y - 6, 174, 12, 2, 2, 'F');
      doc.setFontSize(14);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(INDIGO[0], INDIGO[1], INDIGO[2]);
      doc.text(`DAY ${day.day}: ${day.title}`, margin + 2, y + 2);
      y += 10;
      addText(day.date, 10, 'italic', SLATE_LIGHT, 2);
      y += 2;

      day.activities.forEach(act => {
        addText(`[ ${act.time} ]  ${act.name}`, 11, 'bold', SLATE_DARK, 5);
        addText(act.description, 10, 'normal', SLATE_BODY, 15);
        y += 2;
      });
      y += 6;
    });

    // CLOSING GREETING ON LAST PAGE
    if (y > 245) {
      doc.addPage();
      addPageHeader("BEST WISHES");
    } else {
      y += 10;
    }
    doc.setFillColor(245, 243, 255);
    doc.roundedRect(margin - 2, y, 174, 22, 3, 3, 'F');
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(PURPLE[0], PURPLE[1], PURPLE[2]);
    doc.text("Have a safe and happy trip! Take care", 105, y + 14, { align: 'center' });

    // FOOTER & PAGINATION
    const totalPages = (doc as any).internal.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setTextColor(SLATE_LIGHT[0], SLATE_LIGHT[1], SLATE_LIGHT[2]);
      doc.text(`GOTRIP AI TRAVEL DOSSIER | Generated on ${new Date().toLocaleDateString()} | Page ${i} of ${totalPages}`, 105, 285, { align: 'center' });
    }

    doc.save(`GoTripAI_Plan_${tripResult.destination.replace(/\s+/g, '_')}.pdf`);
    } catch (error) {
      console.error("Export Plan failed:", error);
      alert("There was an error generating your PDF. Please try again.");
    }
  };

  const handleViewSegmentOnMap = (segment: any) => {
    if (!tripResult) return;
    const origin = encodeURIComponent(segment.from + (segment.mode !== 'Flight' ? `, ${tripResult.destination}` : ''));
    const destination = encodeURIComponent(segment.to + (segment.mode !== 'Flight' ? `, ${tripResult.destination}` : ''));
    
    let travelmode = 'driving';
    if (segment.mode === 'Walking') travelmode = 'walking';
    if (['Train', 'Bus', 'Flight'].includes(segment.mode)) travelmode = 'transit';

    window.open(`https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}&travelmode=${travelmode}`, '_blank');
  };

  const handleViewTripOnMap = () => {
    if (!tripResult) return;
    
    // We prefer using the Route data if available as it represents the travel path better than just activities
    const route = tripResult.route;
    
    if (!route || route.length === 0) {
      // Fallback to itinerary activities
      const activities = tripResult.itinerary.flatMap(day => day.activities);
      if (activities.length === 0) {
        window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(tripResult.hotel.name + ' ' + tripResult.hotel.address)}`, '_blank');
        return;
      }

      const origin = tripInput.departureLocation 
        ? `${tripInput.departureLocation.lat},${tripInput.departureLocation.lng}`
        : encodeURIComponent(activities[0].name + ', ' + tripResult.destination);

      const destination = encodeURIComponent(tripResult.hotel.name + ' ' + tripResult.hotel.address);

      // Limit waypoints to ensure Google Maps can find them all and load correctly
      // Adding city name to help Google Maps find correct locations
      const waypoints = activities.slice(1, 10).map(act => 
        encodeURIComponent(act.name + ', ' + tripResult.destination)
      ).join('|');

      const url = `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}&waypoints=${waypoints}&travelmode=driving`;
      window.open(url, '_blank');
      return;
    }

    // Better Visualization: Use the actual calculated route segments
    // Origin: The very first starting point
    const origin = encodeURIComponent(route[0].from + (route[0].mode !== 'Flight' ? `, ${tripResult.destination}` : ''));
    
    // Destination: The very last destination point
    const destination = encodeURIComponent(route[route.length - 1].to + (route[route.length - 1].mode !== 'Flight' ? `, ${tripResult.destination}` : ''));

    // Intermediates: Every point in between
    const intermediatePoints = route.slice(0, -1).map(seg => 
      encodeURIComponent(seg.to + (seg.mode !== 'Flight' ? `, ${tripResult.destination}` : ''))
    );
    
    // Google Maps supports up to 9 waypoints in the URL API for many users
    const waypoints = intermediatePoints.slice(0, 9).join('|');

    // Detect primary travel mode
    const hasFlight = route.some(r => r.mode === 'Flight');
    const travelmode = hasFlight ? 'transit' : 'driving';

    const url = `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}&waypoints=${waypoints}&travelmode=${travelmode}`;
    window.open(url, '_blank');
  };

  const navItems = [
      { id: 'planner', label: 'AI Planner', icon: Plane },
      { id: 'city', label: 'AI City Guide', icon: Sparkles },
      { id: 'country', label: 'AI Country Guide', icon: Database }
  ];

  const themeOptions: { id: TripTheme; icon: any }[] = [
    { id: 'Relax', icon: Palmtree }, 
    { id: 'Adventure', icon: Compass }, 
    { id: 'Romantic', icon: Heart }, 
    { id: 'Family', icon: Users },
  ];

  const isVisaRequired = tripResult?.visa?.required;
  const hasUploadedAllDocs = visaFiles.length >= visaDocumentTypes.length;
  const isBookingDisabled = isVisaRequired && !hasUploadedAllDocs;

  return (
    <div className="fixed inset-0 z-[60] overflow-hidden bg-slate-900/95 xl:bg-slate-50 dark:xl:bg-slate-950 backdrop-blur-md xl:backdrop-blur-none flex items-center justify-center p-0 md:p-6 xl:p-0 font-sans">
      <div className="bg-white dark:bg-slate-950 w-full max-w-lg md:max-w-3xl lg:max-w-5xl xl:max-w-none xl:w-screen h-full md:h-[90vh] xl:h-[100dvh] md:rounded-[2rem] xl:rounded-none shadow-[0_20px_80px_rgba(0,0,0,0.4)] xl:shadow-none overflow-hidden flex flex-col animate-scale-up xl:animate-none">
        
        {/* Header Section — Full-width SaaS workspace bar on desktop */}
        <header className="bg-white dark:bg-slate-900 px-5 md:px-6 xl:px-10 h-[64px] xl:h-[72px] flex justify-between items-center border-b border-slate-200/80 dark:border-slate-800 shrink-0 sticky top-0 z-20 gap-4">
            <div className="flex items-center gap-3 shrink-0">
                <div className="bg-white p-1 rounded-xl shadow-sm w-10 h-10 flex items-center justify-center border border-slate-100 dark:border-slate-700">
                    <img 
                      src="https://cdn.phototourl.com/member/2026-09-26-05eff847-7d0c-46b8-b7a0-a986dc4170f0.png" 
                      alt="GoTrip AI Logo" 
                      className="w-8 h-8 object-contain"
                      referrerPolicy="no-referrer"
                    />
                </div>
                <div>
                    <h2 className="text-lg font-black text-slate-900 dark:text-white leading-tight">
                        {activeSection === 'city' ? 'AI City Guide' : activeSection === 'country' ? 'AI Country Guide' : 'GoTrip AI Planner'}
                    </h2>
                    <p className="hidden xl:block text-[11px] font-semibold text-slate-400 dark:text-slate-500 leading-none mt-0.5">
                        GoTrip AI Workspace
                    </p>
                </div>
            </div>

            {/* Centered Desktop Workspace Switcher */}
            <nav aria-label="AI Workspace navigation" className="hidden xl:flex items-center gap-1.5 bg-slate-100/80 dark:bg-slate-800/80 p-1 rounded-2xl border border-slate-200/60 dark:border-slate-700/60">
                {navItems.map(item => (
                    <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveSection(item.id as any)}
                        className={`flex items-center gap-2 px-4 py-2 rounded-xl transition-all font-bold text-xs whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
                            activeSection === item.id 
                            ? item.id === 'country'
                                ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
                                : 'bg-white dark:bg-slate-900 text-[#4F46E5] dark:text-indigo-400 shadow-xs'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                    >
                        <item.icon size={15} strokeWidth={activeSection === item.id ? 2.5 : 2} />
                        {item.label}
                    </button>
                ))}
            </nav>

            <button
                type="button"
                onClick={onClose}
                aria-label="Close workspace"
                className="flex items-center gap-2 px-3 py-2 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40"
            >
                <span className="hidden xl:inline text-xs font-bold">Back</span>
                <X size={22} />
            </button>
        </header>

        {/* Tab Selection (Mobile & Tablet only — moved into header on desktop xl+) */}
        <div className="flex xl:hidden px-4 md:px-6 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 overflow-x-auto no-scrollbar shrink-0 gap-1">
            {navItems.map(item => (
                <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveSection(item.id as any)}
                    className={`flex items-center gap-2 px-4 md:px-5 py-3.5 transition-all font-bold text-[11px] uppercase tracking-wider whitespace-nowrap border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
                        activeSection === item.id 
                        ? `${item.id === 'country' ? 'border-emerald-600 text-emerald-600 bg-emerald-50/40 dark:bg-emerald-950/20' : 'border-[#4F46E5] text-[#4F46E5] bg-indigo-50/40 dark:bg-indigo-950/20'}` 
                        : 'border-transparent text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                >
                    <item.icon size={15} strokeWidth={activeSection === item.id ? 2.5 : 2} />
                    {item.label}
                </button>
            ))}
        </div>

        {/* Dynamic Content Area */}
        <div className="flex-1 min-h-0 overflow-y-auto relative bg-white xl:bg-slate-50/70 dark:bg-slate-950 no-scrollbar overflow-x-hidden">
            {activeSection === 'planner' && (
                <div className="h-full">
                    {step === 'input' && (
                        <div className="p-5 md:px-10 md:py-8 xl:px-12 xl:py-10 space-y-5 md:space-y-6 animate-fade-in max-w-md md:max-w-5xl xl:max-w-6xl mx-auto">
                            <div className="hidden md:flex md:items-end md:justify-between gap-4 pb-1">
                                <div>
                                    <h3 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight">Plan Your Next Trip</h3>
                                    <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">Configure your route, dates, budget, and preferences to generate a tailored itinerary.</p>
                                </div>
                            </div>

                            {/* Row 1: Departure City | Destination */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 md:gap-5">
                                <MapPicker label="Departure City" value={tripInput.departureLocation} onChange={(loc) => setTripInput({...tripInput, departureLocation: loc})} />
                                <MapPicker label="Destination" value={tripInput.destinationLocation} onChange={(loc) => setTripInput({...tripInput, destinationLocation: loc})} />
                            </div>

                            {/* Row 2: Start Date | End Date | Travelers | Budget */}
                            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 md:gap-4 items-end">
                                <div className="space-y-1.5">
                                    <h3 className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest pl-1">Start Date</h3>
                                    <div className="bg-gray-50/70 dark:bg-slate-900 px-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 flex items-center shadow-xs h-[52px] focus-within:ring-2 focus-within:ring-indigo-500/30 focus-within:border-indigo-400 transition-all">
                                        <input 
                                            type="date" 
                                            className="bg-transparent text-sm font-bold text-slate-800 dark:text-slate-200 outline-none w-full cursor-pointer" 
                                            value={tripInput.startDate} 
                                            onChange={(e) => setTripInput({...tripInput, startDate: e.target.value})} 
                                        />
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <h3 className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest pl-1">End Date</h3>
                                    <div className="bg-gray-50/70 dark:bg-slate-900 px-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 flex items-center shadow-xs h-[52px] focus-within:ring-2 focus-within:ring-indigo-500/30 focus-within:border-indigo-400 transition-all">
                                        <input 
                                            type="date" 
                                            className="bg-transparent text-sm font-bold text-slate-800 dark:text-slate-200 outline-none w-full cursor-pointer" 
                                            value={tripInput.endDate} 
                                            onChange={(e) => setTripInput({...tripInput, endDate: e.target.value})} 
                                        />
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <h3 className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest pl-1">Travelers</h3>
                                    <div className="relative">
                                        <Users className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                                        <select 
                                            className="w-full pl-10 pr-8 bg-gray-50/70 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 rounded-2xl outline-none text-sm font-bold text-slate-800 dark:text-slate-200 appearance-none shadow-xs h-[52px] focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-400 transition-all" 
                                            value={tripInput.travelers} 
                                            onChange={(e) => setTripInput({...tripInput, travelers: parseInt(e.target.value)})}
                                        >
                                            {[1,2,3,4,5,6].map(n => <option key={n} value={n}>{n} Traveler{n > 1 ? 's' : ''}</option>)}
                                        </select>
                                        <ChevronDown className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={14} />
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <h3 className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest pl-1">Budget</h3>
                                    <div className="relative">
                                        <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#4F46E5] font-black text-sm">{currency.symbol}</div>
                                        <input 
                                            type="number" 
                                            className="w-full pl-8 pr-11 bg-gray-50/70 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 rounded-2xl outline-none text-sm font-black text-slate-800 dark:text-slate-200 shadow-xs h-[52px] focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-400 transition-all" 
                                            value={tripInput.budget || ''} 
                                            onChange={(e) => setTripInput({...tripInput, budget: parseInt(e.target.value) || 0})} 
                                        />
                                        <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex flex-col gap-0.5">
                                            <button type="button" onClick={() => setTripInput(prev => ({...prev, budget: prev.budget + 500}))} className="p-0.5 bg-white dark:bg-slate-800 rounded text-slate-400 hover:text-indigo-600 shadow-xs border border-slate-200/70 dark:border-slate-700 transition-colors"><Plus size={10} /></button>
                                            <button type="button" onClick={() => setTripInput(prev => ({...prev, budget: Math.max(0, prev.budget - 500)}))} className="p-0.5 bg-white dark:bg-slate-800 rounded text-slate-400 hover:text-red-500 shadow-xs border border-slate-200/70 dark:border-slate-700 transition-colors"><Minus size={10} /></button>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Row 3: Trip Theme Cards */}
                            <div className="space-y-2">
                                <h3 className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest pl-1">Trip Theme</h3>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 md:gap-4">
                                    {themeOptions.map((opt) => (
                                        <button 
                                            type="button"
                                            key={opt.id} 
                                            onClick={() => setTripInput({...tripInput, theme: opt.id})} 
                                            className={`py-3.5 px-3 rounded-2xl border-2 transition-all flex flex-col items-center justify-center gap-1.5 h-[78px] md:h-[90px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${tripInput.theme === opt.id ? 'bg-[#EEF2FF] dark:bg-indigo-950/50 border-[#4F46E5] text-[#4F46E5] dark:text-indigo-300 shadow-sm' : 'bg-gray-50/70 dark:bg-slate-900 border-slate-200/70 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:border-indigo-200 dark:hover:border-slate-700 hover:bg-white dark:hover:bg-slate-800/80'}`}
                                        >
                                            <opt.icon size={22} strokeWidth={opt.id === tripInput.theme ? 2.5 : 2} />
                                            <span className="text-[10px] md:text-xs font-black uppercase tracking-wide">{opt.id}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Row 4: Travel Needs */}
                            <div className="space-y-2">
                                <h3 className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest pl-1">Travel Needs</h3>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                    {[
                                        { key: 'needsItinerary', label: 'Itinerary' },
                                        { key: 'needsFlight', label: 'Book Flight' },
                                        { key: 'needsAccommodation', label: 'Book Accommodation' },
                                        { key: 'needsInsurance', label: 'Travel Insurance' },
                                    ].map((item) => {
                                        const checked = Boolean((tripInput as any)[item.key]);
                                        return (
                                            <button
                                                type="button"
                                                key={item.key}
                                                onClick={() => setTripInput(prev => ({ ...prev, [item.key]: !(prev as any)[item.key] }))}
                                                className={`flex items-center gap-3 px-4 py-3.5 rounded-2xl border transition-all text-left h-[54px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
                                                    checked
                                                        ? 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-300 dark:border-indigo-700 text-slate-900 dark:text-white shadow-xs'
                                                        : 'bg-gray-50/70 dark:bg-slate-900 border-slate-200/70 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                                                }`}
                                            >
                                                <div className={`w-5 h-5 rounded-md border-2 flex items-center justify-center transition-all shrink-0 ${checked ? 'bg-[#4F46E5] border-[#4F46E5]' : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600'}`}>
                                                    {checked && <Check size={13} className="text-white" strokeWidth={4} />}
                                                </div>
                                                <span className="font-bold text-sm">{item.label}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Primary CTA */}
                            <div className="pt-2 md:flex md:justify-end">
                                <button 
                                    type="button"
                                    onClick={handleGenerate} 
                                    className="w-full md:w-auto md:min-w-[220px] md:px-10 h-[54px] bg-[#9333EA] hover:bg-purple-700 text-white rounded-2xl font-black text-base shadow-lg shadow-purple-500/20 transition-all hover:shadow-xl hover:shadow-purple-500/25 active:scale-[0.98] flex items-center justify-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/50"
                                >
                                    <Sparkles size={20} className="fill-current" /> Generate Plan
                                </button>
                            </div>
                        </div>
                    )}

                    {step === 'loading' && (
                        <div className="flex flex-col items-center justify-center h-full space-y-8 animate-fade-in bg-slate-50 dark:bg-slate-950">
                            <div className="relative">
                                <div className="w-32 h-32 border-[6px] border-blue-50 dark:border-slate-800 rounded-full"></div>
                                <div className="absolute top-0 left-0 w-32 h-32 border-[6px] border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
                                <Compass className="absolute inset-0 m-auto text-indigo-600 animate-pulse" size={48} />
                            </div>
                            <div className="text-center space-y-1">
                                <h3 className="text-2xl font-black text-slate-900 dark:text-white tracking-tighter">Analyzing Destinations</h3>
                                <p className="text-[#94A3B8] font-black uppercase tracking-[0.3em] text-[10px]">Accessing global travel servers...</p>
                            </div>
                        </div>
                    )}

                    {step === 'result' && tripResult && (
                        <div className="flex flex-col h-full animate-fade-in bg-white dark:bg-slate-950">
                            <div className="px-6 pt-4 pb-0 shrink-0 border-b border-slate-100 dark:border-slate-800">
                                <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-2 mb-3">
                                    <div className="flex flex-col gap-1">
                                        <div className="flex items-center gap-2.5 flex-wrap">
                                            <h1 className="text-2xl md:text-3xl font-black text-[#0F172A] dark:text-white tracking-tighter leading-tight">{tripResult.destination}</h1>
                                            <span className="px-2.5 py-1 bg-[#EEF2FF] dark:bg-indigo-950/60 text-[#4F46E5] dark:text-indigo-300 rounded-md text-[9px] font-black uppercase tracking-wider">{tripInput.theme} TRIP</span>
                                        </div>
                                        <p className="text-sm font-bold text-[#64748B] dark:text-slate-400">{tripResult.dates} • {tripResult.travelers} Travelers</p>
                                    </div>
                                    <div className="flex flex-col md:items-end gap-0">
                                        <p className="text-[10px] text-[#94A3B8] font-black uppercase tracking-widest">TOTAL EST. COST</p>
                                        <p className="text-3xl md:text-4xl font-black text-[#10B981] leading-none">
                                            {liveEstimatedCost !== null
                                                ? formatExactCurrency(liveEstimatedCost, userProfile.currency || 'INR')
                                                : formatCurrency(tripResult.totalEstimatedCost, userProfile.currency)}
                                        </p>
                                    </div>
                                </div>
                                <div className="flex gap-5 overflow-x-auto no-scrollbar">
                                    {tabs.map(tab => (
                                        <button 
                                          key={tab} 
                                          onClick={() => setActiveTab(tab)} 
                                          className={`pb-3 text-sm font-black transition-all whitespace-nowrap border-b-2 ${activeTab === tab ? 'border-[#4F46E5] text-[#4F46E5]' : 'border-transparent text-[#94A3B8] hover:text-[#64748B]'}`}
                                        >
                                          {tab}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            
                            <div className="flex-1 p-0 bg-slate-50 dark:bg-slate-900/30 overflow-y-auto no-scrollbar overflow-x-hidden relative">
                                 {/* Keep ALL planner tabs mounted while workspace is open to preserve flight/hotel results, CheckRate, & selections */}
                                 <div className="h-full w-full">
                                     <div className={activeTab === 'Overview' ? 'block' : 'hidden'}>
                                    <div className="max-w-6xl mx-auto space-y-5 animate-fade-in pb-24 p-4 md:p-6">
                                        {/* Action Buttons Section (moved to top of Overview) */}
                                        {confirmError && (
                                            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-xs font-bold text-red-700 dark:text-red-300">
                                                {confirmError}
                                            </div>
                                        )}
                                        <div className="space-y-2">
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                {/* Confirm and Book Button — saves trip explicitly as 'confirmed' */}
                                                {tripResult.status === 'confirmed' || tripResult.status === 'saved' ? (
                                                    <button
                                                        type="button"
                                                        onClick={onClose}
                                                        className="w-full h-[55px] bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black text-base shadow-lg transition-all flex items-center justify-center gap-2.5"
                                                    >
                                                        <CheckCircle size={20} /> Plan Saved in My Plans
                                                    </button>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        disabled={isConfirming}
                                                        onClick={handleConfirmTrip}
                                                        className="w-full h-[55px] bg-[#9333EA] hover:bg-purple-700 disabled:opacity-60 text-white rounded-2xl font-black text-lg shadow-xl shadow-purple-500/25 transition-all hover:scale-[1.01] active:scale-[0.98] flex items-center justify-center gap-3"
                                                    >
                                                        {isConfirming ? (
                                                            <>
                                                                <Loader2 size={20} className="animate-spin" /> Saving Trip Plan...
                                                            </>
                                                        ) : (
                                                            <>
                                                                <Sparkles size={22} className="fill-current" /> Confirm and Book
                                                            </>
                                                        )}
                                                    </button>
                                                )}
                                                
                                                {/* Export Plan Button */}
                                                <button 
                                                    type="button"
                                                    onClick={handleExportPlan} 
                                                    className="w-full h-[55px] bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white rounded-2xl font-black text-lg shadow-lg transition-all hover:scale-[1.01] active:scale-[0.98] flex items-center justify-center gap-3"
                                                >
                                                    <FileText size={22} /> Export Plan
                                                </button>
                                            </div>
                                            <p className="text-[11px] text-center text-slate-400 dark:text-slate-500">
                                                Confirming saves this trip plan to My Plans in GoTrip AI. No external flight/hotel bookings or payments are made.
                                            </p>
                                        </div>

                                        {/* Phase 3, Stage 5: Intelligent Budget Breakdown */}
                                        <BudgetBreakdownCard
                                            targetCurrency={userProfile.currency || 'INR'}
                                            plannedBudget={tripInput.budget}
                                            tripDays={Math.max(1, tripResult.itinerary?.length || 1)}
                                            travelers={tripInput.travelers || tripResult.travelers || 1}
                                            itinerary={tripResult.itinerary || []}
                                            selectedFlightOffer={
                                                tripResult.flightOffers?.find(
                                                    (o) => o.id === tripResult.selectedOfferId
                                                ) || null
                                            }
                                            selectedHotelRate={
                                                selectedHotel
                                                    ? {
                                                          hotelName: selectedHotel.hotelName,
                                                          rate: selectedHotel.rate,
                                                          isVerified: selectedHotel.isVerified,
                                                      }
                                                    : null
                                            }
                                            estimatedHotelPerNight={
                                                selectedHotel
                                                    ? null
                                                    : tripResult.hotel?.pricePerNight
                                                    ? { amount: tripResult.hotel.pricePerNight, currency: 'USD' }
                                                    : null
                                            }
                                            onTotalCostChange={(total) => setLiveEstimatedCost(total)}
                                        />

                                            {(tripInput.needsFlight || (tripResult.flightOffers && tripResult.flightOffers.length > 0)) && (
                                                <FlightSummaryCard
                                                    originLocationName={originContext?.displayName || rawOriginName}
                                                    originContext={originContext}
                                                    destinationLocationName={destinationContext?.displayName || tripResult.destination}
                                                    destinationContext={destinationContext}
                                                    departureDate={tripInput.startDate}
                                                    returnDate={tripInput.endDate}
                                                    travelers={tripInput.travelers || tripResult.travelers || 1}
                                                    targetCurrency={userProfile.currency || 'INR'}
                                                    initialOffers={tripResult.flightOffers}
                                                    selectedOfferId={tripResult.selectedOfferId}
                                                    onOffersLoaded={(loadedOffers: FlightOffer[]) => {
                                                        setTripResult(prev => prev ? { ...prev, flightOffers: loadedOffers } : prev);
                                                    }}
                                                    onSelectOffer={(offer: FlightOffer) => {
                                                        const mapped = mapOfferToFlightOptions(offer);
                                                        setTripResult(prev => {
                                                            if (!prev) return prev;
                                                            const updated: DreamTripResult = {
                                                                ...prev,
                                                                selectedOfferId: offer.id,
                                                                flights: mapped,
                                                            };
                                                            if (onUpdatePlan) onUpdatePlan(updated);
                                                            return updated;
                                                        });
                                                    }}
                                                />
                                            )}
                                    </div>
                                    </div>

                                <div className={activeTab === 'Itinerary' ? 'block' : 'hidden'}>
                                    <div className="max-w-6xl mx-auto pb-24 p-4 md:p-6">
                                        <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6 items-start">
                                        <div className="space-y-4 min-w-0">
                                        {/* Feature 4: Planned vs Actual summary pill banner */}
                                        <div className="flex items-center justify-between p-3.5 bg-gradient-to-r from-emerald-500/10 via-indigo-500/10 to-purple-500/10 border border-emerald-500/20 dark:border-emerald-500/30 rounded-2xl">
                                            <div className="flex items-center gap-2">
                                                <div className="p-1.5 bg-emerald-500 text-white rounded-lg">
                                                    <Clock size={16} />
                                                </div>
                                                <div>
                                                    <h5 className="text-xs font-black text-slate-900 dark:text-white leading-tight">Planned vs Actual Trip Tracking</h5>
                                                    <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">Record what actually happened during your travel</p>
                                                </div>
                                            </div>
                                            <button
                                                onClick={() => setIsSummaryModalOpen(true)}
                                                className="px-3 py-1.5 bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700/60 rounded-xl text-xs font-bold hover:bg-emerald-50 dark:hover:bg-emerald-900/30 transition-all shadow-xs shrink-0"
                                            >
                                                View Summary
                                            </button>
                                        </div>

                                        {(tripResult.itinerary || []).map((day, i) => (
                                            <div key={i} className="bg-white dark:bg-slate-800 p-4 rounded-[1.5rem] border border-slate-100 dark:border-slate-700 shadow-sm">
                                                <div className="flex justify-between items-center mb-4 pb-2 border-b border-slate-50 dark:border-slate-700">
                                                    <div>
                                                        <h4 className="text-lg font-black text-slate-900 dark:text-white">Day {day.day}: {day.title}</h4>
                                                        <p className="text-[11px] font-bold text-[#4F46E5] uppercase mt-0.5">{day.date}</p>
                                                    </div>
                                                    <div className="bg-[#EEF2FF] p-2.5 rounded-xl text-[#4F46E5]"><Calendar size={20} /></div>
                                                </div>
                                                <div className="space-y-3">
                                                    {(day.activities || []).map((act, j) => {
                                                        const isReplanned = !!(act as any).isReplanned;
                                                        return (
                                                            <div key={`${day.day || i}-${j}`} className={`flex gap-3 p-4 rounded-[1.25rem] relative transition-all ${isReplanned ? 'bg-emerald-50/70 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800/60 shadow-sm' : 'bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800'}`}>
                                                                {/* Time column — fixed width, never shrinks */}
                                                                <div className="text-[#4F46E5] font-black text-[10px] uppercase tracking-widest pt-1 w-[52px] shrink-0">{act.time}</div>

                                                                {/* Content column — takes all remaining space */}
                                                                <div className="flex-1 min-w-0">
                                                                    {/* Row 1: Activity name + replanned badge */}
                                                                    <div className="flex items-center gap-2 flex-wrap mb-0.5">
                                                                        <p className="font-black text-sm text-[#1E293B] dark:text-white leading-snug">{act.name}</p>
                                                                        {isReplanned && (
                                                                            <span className="inline-block text-[9px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-widest bg-emerald-100 dark:bg-emerald-900/40 px-2 py-0.5 rounded-md">
                                                                                ✓ Replanned
                                                                            </span>
                                                                        )}
                                                                    </div>

                                                                    {/* Row 2: Description — full width, no button competition */}
                                                                    <p className="text-xs text-[#64748B] dark:text-slate-400 font-medium leading-relaxed mt-0.5 mb-2">{act.description}</p>

                                                                    {/* Row 3: Action toolbar — own row, buttons right-aligned */}
                                                                    <div className="flex items-center gap-1.5 flex-wrap justify-end pt-2 border-t border-slate-100 dark:border-slate-800/60">
                                                                        {/* Feature 4: Record Actual Travel button */}
                                                                        <button
                                                                            onClick={() => setActualTarget({
                                                                                activity: act,
                                                                                activityIndex: j,
                                                                                dayIndex: i,
                                                                                dayNumber: day.day || (i + 1),
                                                                            })}
                                                                            className={`whitespace-nowrap inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-xl transition-all shadow-xs hover:scale-[1.02] active:scale-[0.98] border ${
                                                                                act.actualExecution
                                                                                    ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-900/25 border-emerald-300 dark:border-emerald-700'
                                                                                    : 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-900/25 border-indigo-200 dark:border-indigo-700/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/50'
                                                                            }`}
                                                                            title="Record actual arrival, duration and status"
                                                                        >
                                                                            <CheckCircle size={13} className={act.actualExecution ? 'text-emerald-600 dark:text-emerald-400' : 'text-indigo-600 dark:text-indigo-400'} />
                                                                            <span>{act.actualExecution ? 'Actual ✓' : 'Record Actual'}</span>
                                                                        </button>

                                                                        {/* Feature 3: Why this? action button */}
                                                                        <button
                                                                            onClick={() => handleOpenExplanation(act, day.day || (i + 1), day.title)}
                                                                            className="whitespace-nowrap inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-900/25 hover:bg-blue-100 dark:hover:bg-blue-900/50 border border-blue-200 dark:border-blue-700/60 rounded-xl transition-all shadow-xs hover:scale-[1.02] active:scale-[0.98]"
                                                                            title="Understand why this activity was recommended"
                                                                        >
                                                                            <Sparkles size={13} className="text-blue-600 dark:text-blue-400" />
                                                                            <span>Why this?</span>
                                                                        </button>

                                                                        {/* Feature 2: Always-visible Replan action button */}
                                                                        <button
                                                                            onClick={() => setReplanTarget({
                                                                                activity: act as ItineraryActivity,
                                                                                activityIndex: j,
                                                                                dayIndex: i,
                                                                            })}
                                                                            className="whitespace-nowrap inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/25 hover:bg-amber-100 dark:hover:bg-amber-900/50 border border-amber-200 dark:border-amber-700/60 rounded-xl transition-all shadow-sm hover:scale-[1.02] active:scale-[0.98]"
                                                                            title="Can't visit this stop? Click to replan with AI"
                                                                        >
                                                                            <RefreshCw size={13} className="text-amber-600 dark:text-amber-400" />
                                                                            <span>Replan</span>
                                                                        </button>
                                                                    </div>

                                                                    {/* Feature 4: Compact Actual execution preview — below toolbar, only when recorded */}
                                                                    {act.actualExecution && (
                                                                        <div className="mt-2 pt-2 border-t border-slate-200/60 dark:border-slate-800/80 flex items-center justify-between flex-wrap gap-2 text-[11px] font-bold">
                                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                                <span className={`px-2 py-0.5 rounded-md uppercase tracking-wider text-[9px] ${
                                                                                    act.actualExecution.status === 'completed'
                                                                                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                                                                        : act.actualExecution.status === 'skipped'
                                                                                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                                                                        : 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                                                                                }`}>
                                                                                    {act.actualExecution.status.replace('_', ' ')}
                                                                                </span>
                                                                                {act.actualExecution.actualStartTime && (
                                                                                    <span className="text-slate-600 dark:text-slate-300">
                                                                                        Actual: {act.actualExecution.actualStartTime}
                                                                                        {act.actualExecution.actualEndTime ? ` – ${act.actualExecution.actualEndTime}` : ''}
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                            <div className="flex items-center gap-2 text-slate-500 flex-wrap">
                                                                                {act.actualExecution.delayMinutes !== undefined && (
                                                                                    <span className={act.actualExecution.delayMinutes > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}>
                                                                                        Delay: {act.actualExecution.delayMinutes > 0 ? `+${act.actualExecution.delayMinutes}` : act.actualExecution.delayMinutes}m
                                                                                    </span>
                                                                                )}
                                                                                {act.actualExecution.actualDurationMinutes !== undefined && (
                                                                                    <span>
                                                                                        {act.actualExecution.actualDurationMinutes}m dur
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        ))}
                                        </div>

                                        {/* Desktop Sticky Trip Summary Sidebar */}
                                        <aside className="hidden lg:block sticky top-4 space-y-4">
                                            <div className="bg-white dark:bg-slate-800 p-5 rounded-[1.5rem] border border-slate-100 dark:border-slate-700 shadow-sm space-y-4">
                                                <h4 className="text-xs font-black uppercase tracking-widest text-slate-400">Trip Summary</h4>
                                                <div className="space-y-2.5 text-xs">
                                                    <div className="flex justify-between items-center">
                                                        <span className="text-slate-500 dark:text-slate-400 font-medium">Destination</span>
                                                        <span className="font-black text-slate-900 dark:text-white truncate max-w-[140px]">{tripResult.destination}</span>
                                                    </div>
                                                    <div className="flex justify-between items-center">
                                                        <span className="text-slate-500 dark:text-slate-400 font-medium">Days</span>
                                                        <span className="font-black text-slate-900 dark:text-white">{(tripResult.itinerary || []).length}</span>
                                                    </div>
                                                    <div className="flex justify-between items-center">
                                                        <span className="text-slate-500 dark:text-slate-400 font-medium">Activities</span>
                                                        <span className="font-black text-slate-900 dark:text-white">
                                                            {(tripResult.itinerary || []).reduce((acc, d) => acc + (d.activities?.length || 0), 0)}
                                                        </span>
                                                    </div>
                                                    <div className="flex justify-between items-center">
                                                        <span className="text-slate-500 dark:text-slate-400 font-medium">Travelers</span>
                                                        <span className="font-black text-slate-900 dark:text-white">{tripResult.travelers}</span>
                                                    </div>
                                                    <div className="pt-2.5 border-t border-slate-100 dark:border-slate-700 flex justify-between items-center">
                                                        <span className="text-slate-500 dark:text-slate-400 font-bold">Est. Cost</span>
                                                        <span className="font-black text-emerald-600 dark:text-emerald-400 text-sm">
                                                            {liveEstimatedCost !== null
                                                                ? formatExactCurrency(liveEstimatedCost, userProfile.currency || 'INR')
                                                                : formatCurrency(tripResult.totalEstimatedCost, userProfile.currency)}
                                                        </span>
                                                    </div>
                                                </div>
                                                <button
                                                    onClick={() => setIsSummaryModalOpen(true)}
                                                    className="w-full py-2.5 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs font-black transition-colors"
                                                >
                                                    Planned vs Actual Report
                                                </button>
                                            </div>
                                        </aside>
                                        </div>
                                    </div>
                                    </div>

                                <div className={activeTab === 'Accommodation' ? 'block' : 'hidden'}>
                                    <div className="animate-fade-in bg-slate-50 dark:bg-slate-950 max-w-6xl mx-auto p-0 md:p-4">
                                        <HotelAvailabilityCard
                                            departureCity={originContext?.displayName || rawOriginName}
                                            destinationName={destinationContext?.displayName || tripResult.destination}
                                            destinationContext={destinationContext}
                                            checkInDate={tripInput.startDate}
                                            checkOutDate={tripInput.endDate}
                                            travelers={tripInput.travelers || tripResult.travelers || 1}
                                            targetCurrency={userProfile.currency || 'INR'}
                                            userPreferences={userPreferences}
                                            learnedPreferences={learnedPreferences}
                                            tripTheme={tripInput.theme}
                                            plannedBudget={tripInput.budget}
                                            selectedFlightCostInTargetCurrency={null}
                                            itinerary={tripResult.itinerary || []}
                                            selectedHotel={selectedHotel}
                                            onSelectHotel={setSelectedHotel}
                                        />
                                    </div>
                                    </div>

                                <div className={activeTab === 'Travel Insurance' ? 'block' : 'hidden'}>
                                    <div className="animate-fade-in bg-slate-50 dark:bg-slate-950 max-w-6xl mx-auto p-0 md:p-4">
                                        <TravelInsuranceCard
                                            destinationName={destinationContext?.displayName || tripResult.destination}
                                            destinationCountry={destinationContext?.countryName}
                                            departureDate={tripInput.startDate}
                                            returnDate={tripInput.endDate}
                                            travelers={tripInput.travelers || tripResult.travelers || 1}
                                            tripTheme={tripInput.theme}
                                            targetCurrency={userProfile.currency || 'INR'}
                                            selectedQuote={selectedInsurance}
                                            onSelectQuote={setSelectedInsurance}
                                        />
                                    </div>
                                    </div>

                                <div className={activeTab === 'Visa' ? 'block' : 'hidden'}>
                                    <div className="max-w-3xl mx-auto space-y-5 pb-24 p-6">
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                            {visaDocumentTypes.map((doc, idx) => {
                                                const isThisTypeUploaded = visaFiles.length > idx;
                                                return (
                                                    <div key={idx} className="flex items-center justify-between p-3.5 bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700 rounded-2xl shadow-sm transition-all hover:border-blue-100 group">
                                                        <div className="flex items-center gap-4">
                                                            <div className={`w-11 h-11 ${doc.bg} dark:bg-slate-700 rounded-xl flex items-center justify-center ${doc.color} shadow-sm`}>
                                                                {isThisTypeUploaded ? <Check size={22} className="text-emerald-500" /> : <doc.icon size={22} />}
                                                            </div>
                                                            <span className="font-bold text-slate-800 dark:text-slate-200 text-base">{doc.label}</span>
                                                        </div>
                                                        <button 
                                                            onClick={() => visaFileInputRef.current?.click()}
                                                            className="flex items-center gap-1.5 px-5 py-2 bg-blue-50/50 dark:bg-blue-900/10 text-blue-600 dark:text-blue-400 rounded-xl font-bold text-sm hover:bg-blue-600 hover:text-white transition-all active:scale-95 border border-blue-50 dark:border-blue-900/30"
                                                        >
                                                            {isThisTypeUploaded ? 'Uploaded' : 'Upload'} <Upload size={16} />
                                                        </button>
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        <div className="mt-6 pt-4">
                                            <input 
                                              type="file" 
                                              multiple 
                                              ref={visaFileInputRef}
                                              className="hidden" 
                                              onChange={handleVisaFileChange}
                                            />
                                            <button 
                                              onClick={() => visaFileInputRef.current?.click()}
                                              className="w-full h-[55px] bg-[#9333EA] text-white rounded-2xl font-black text-lg shadow-xl shadow-purple-500/25 transition-all hover:scale-[1.01] active:scale-[0.98] flex items-center justify-center gap-3"
                                            >
                                              <FileText size={24} /> Upload All Documents
                                            </button>
                                        </div>

                                        {visaFiles.length > 0 && (
                                            <div className="mt-8 space-y-2 animate-fade-in">
                                                <h5 className="text-[10px] font-black text-gray-400 uppercase tracking-widest px-1">Selected Files</h5>
                                                {visaFiles.map((file, idx) => (
                                                    <div key={idx} className="flex items-center justify-between p-3 bg-gray-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-700 rounded-xl">
                                                        <div className="flex items-center gap-3 min-w-0">
                                                            <div className="w-8 h-8 bg-white dark:bg-slate-700 rounded-lg flex items-center justify-center text-gray-500 shrink-0">
                                                                <File size={16} />
                                                            </div>
                                                            <p className="text-xs font-bold text-slate-700 dark:text-white truncate">{file.name}</p>
                                                        </div>
                                                        <button 
                                                            onClick={() => removeVisaFile(idx)}
                                                            className="p-1.5 text-gray-400 hover:text-red-500 transition-colors"
                                                        >
                                                            <Trash2 size={16} />
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        )}

        {activeSection === 'city' && (
                <div className="p-4 md:p-6 xl:p-10 min-h-full animate-fade-in bg-slate-50/60 dark:bg-slate-950 no-scrollbar max-w-[1600px] mx-auto w-full">
                    <CityGuideSection onAddToWishlist={onAddToWishlist} onRemoveFromWishlist={onRemoveFromWishlist} itinerary={itinerary} />
                </div>
            )}

            {activeSection === 'country' && (
                <div className="p-4 md:p-6 xl:p-10 min-h-full animate-fade-in bg-slate-50/60 dark:bg-slate-950 no-scrollbar max-w-[1600px] mx-auto w-full">
                    <CountryGuideSection onAddToWishlist={onAddToWishlist} onRemoveFromWishlist={onRemoveFromWishlist} itinerary={itinerary} />
                </div>
            )}
        </div>
      </div>

      {/* Feature 2: Dynamic Trip Replanning Modal */}
      {replanTarget && tripResult && (
        <ReplanModal
          isOpen={!!replanTarget}
          onClose={() => setReplanTarget(null)}
          activity={replanTarget.activity}
          activityIndex={replanTarget.activityIndex}
          dayNumber={tripResult.itinerary[replanTarget.dayIndex]?.day ?? replanTarget.dayIndex + 1}
          dayActivities={(tripResult.itinerary[replanTarget.dayIndex]?.activities as ItineraryActivity[]) ?? []}
          destination={tripResult.destination}
          dates={tripResult.dates}
          budget={tripInput.budget || tripResult.totalEstimatedCost}
          theme={tripInput.theme}
          userPreferences={userPreferences}
          learnedBehavior={tripResult ? aggregateUserBehavior([tripResult]) : null}
          userId={userId}
          onApply={handleApplyReplan}
          currencySymbol={currency.symbol}
        />
      )}

      {/* Feature 3: Explainable AI Recommendations Modal */}
      {explanationTarget && (
        <ExplanationModal
          isOpen={!!explanationTarget}
          onClose={() => setExplanationTarget(null)}
          itemName={explanationTarget.activity.name}
          itemIcon={explanationTarget.activity.icon}
          explanation={explanationTarget.explanation}
          title={explanationTarget.activity.isReplanned ? "Why this replacement?" : "Why this was recommended"}
        />
      )}

      {/* Feature 4: Record Actual Activity Execution Modal */}
      {actualTarget && tripResult && (
        <RecordActualModal
          isOpen={!!actualTarget}
          onClose={() => setActualTarget(null)}
          activityName={actualTarget.activity.name}
          plannedTime={actualTarget.activity.time}
          currentExecution={actualTarget.activity.actualExecution}
          onSave={handleSaveActualExecution}
        />
      )}

      {/* Feature 4: Planned vs Actual Trip Execution Summary Modal */}
      {isSummaryModalOpen && tripResult && (
        <TripExecutionSummaryModal
          isOpen={isSummaryModalOpen}
          onClose={() => setIsSummaryModalOpen(false)}
          trip={tripResult}
        />
      )}
    </div>
  );
};
