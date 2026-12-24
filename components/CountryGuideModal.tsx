import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Sparkles, Globe, Loader2, Heart, Clock, Sun, Users, Database, FileJson, AlertCircle, ExternalLink, Star, MapPin, Check, List, FileCode, Navigation, Map as MapIcon, Trash2 } from 'lucide-react';
import { AIService } from '../services/ai/aiService';
import { GeneratedPlace, Attraction } from '../types';
import { MOCK_DB } from '../services/data';

interface CountryGuideProps {
  isOpen: boolean;
  onClose: () => void;
  onAddToWishlist: (attraction: Attraction | Attraction[]) => void;
  onRemoveFromWishlist: (id: string | string[]) => void;
  itinerary: Attraction[];
  language?: string;
}

// In-memory geocode cache to eliminate duplicate network calls
const countryCoordsCache = new Map<string, { lat: number; lng: number }>();

const getFallbackCountryPlaces = (countryName: string): GeneratedPlace[] => {
  const normCountry = countryName.trim().toLowerCase();
  
  // Find cities matching this country
  const matchingCities = MOCK_DB.cities.filter(c => 
    c.country.toLowerCase().includes(normCountry) || normCountry.includes(c.country.toLowerCase())
  );

  const places: GeneratedPlace[] = [];
  matchingCities.forEach(city => {
    const cityAttrs = MOCK_DB.attractions.filter(a => a.cityId === city.id);
    cityAttrs.forEach(a => {
      places.push({
        name: a.name,
        category: a.category,
        short_description: a.description,
        approx_visit_time_hours: "2",
        best_time_to_visit: a.hours || "09:00 AM - 05:00 PM",
        ideal_for: "Tourists, Families",
        nearby_area: city.name,
        latitude: 0,
        longitude: 0,
        lat: 0,
        lng: 0,
        rating: a.rating,
        mapUri: a.website || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(a.name + ' ' + city.name)}`
      });
    });
  });

  return places;
};

export const CountryGuideSection: React.FC<any> = ({ onAddToWishlist, onRemoveFromWishlist, itinerary, language = 'English' }) => {
  const [country, setCountry] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingPhase, setLoadingPhase] = useState('Connecting to AI global explorer...');
  const [places, setPlaces] = useState<GeneratedPlace[]>([]);
  const [error, setError] = useState('');
  const [userPos, setUserPos] = useState<{lat: number, lng: number} | null>(null);

  const placesRef = useRef<GeneratedPlace[]>([]);
  useEffect(() => {
    placesRef.current = places;
  }, [places]);

  // Dynamic phase transitions during loading
  useEffect(() => {
    if (!loading) return;
    setLoadingPhase('Connecting to AI global explorer...');
    const t1 = setTimeout(() => {
      setLoadingPhase(`Curating top destinations & landmarks across ${country || 'country'}...`);
    }, 2000);
    const t2 = setTimeout(() => {
      setLoadingPhase('Structuring destination catalog & calculating routes...');
    }, 5000);
    const t3 = setTimeout(() => {
      setLoadingPhase('Finalizing your curated country database...');
    }, 8500);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [loading, country]);

  useEffect(() => {
    if (!navigator.geolocation) return;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const newPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserPos((prev) => {
          if (!prev) return newPos;
          const diff = calculateDistance(prev.lat, prev.lng, newPos.lat, newPos.lng);
          if (diff > 0.1) { // 100 meters significance for country guides
            return newPos;
          }
          return prev;
        });
      },
      (err) => console.log("Location watch error:", err),
      { enableHighAccuracy: true, timeout: 10000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, []);

  const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const R = 6371; // km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
  };

  const getCountryCenterCoordinates = async (countryName: string): Promise<{lat: number, lng: number} | null> => {
    const cacheKey = countryName.trim().toLowerCase();
    if (countryCoordsCache.has(cacheKey)) {
      return countryCoordsCache.get(cacheKey)!;
    }

    // Pre-seed known country coordinates to eliminate network lag
    const PRESEEDED_COUNTRIES: Record<string, { lat: number, lng: number }> = {
      'india': { lat: 20.5937, lng: 78.9629 },
      'united states': { lat: 37.0902, lng: -95.7129 },
      'usa': { lat: 37.0902, lng: -95.7129 },
      'france': { lat: 46.2276, lng: 2.2137 },
      'japan': { lat: 36.2048, lng: 138.2529 },
      'united arab emirates': { lat: 23.4241, lng: 53.8478 },
      'uae': { lat: 23.4241, lng: 53.8478 },
      'italy': { lat: 41.8719, lng: 12.5674 },
      'united kingdom': { lat: 55.3781, lng: -3.4360 },
      'uk': { lat: 55.3781, lng: -3.4360 },
      'australia': { lat: -25.2744, lng: 133.7751 },
      'spain': { lat: 40.4637, lng: -3.7492 }
    };

    if (PRESEEDED_COUNTRIES[cacheKey]) {
      const coords = PRESEEDED_COUNTRIES[cacheKey];
      countryCoordsCache.set(cacheKey, coords);
      return coords;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);

    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(countryName)}&limit=1`,
        { signal: controller.signal }
      );
      if (!response.ok) return null;
      const data = await response.json();
      if (data && data.length > 0) {
        const coords = {
          lat: parseFloat(data[0].lat),
          lng: parseFloat(data[0].lon)
        };
        countryCoordsCache.set(cacheKey, coords);
        return coords;
      }
    } catch (err) {
      console.warn("Geocoding country center timed out or failed:", err);
    } finally {
      clearTimeout(timeoutId);
    }
    return null;
  };

  const estimateTravelTime = (distanceKm: number): string => {
    const hours = distanceKm / 75;
    const totalMinutes = Math.max(5, Math.round(hours * 60));
    if (totalMinutes < 60) {
      return `${totalMinutes} mins`;
    } else {
      const h = Math.floor(totalMinutes / 60);
      const m = totalMinutes % 60;
      return m > 0 ? `${h} hrs ${m} mins` : `${h} hrs`;
    }
  };

  const updateDistancesAndSort = async (currentPlaces: GeneratedPlace[], customPos?: {lat: number, lng: number}) => {
    if (currentPlaces.length === 0) return;

    let targetPos = customPos || userPos;

    if (!targetPos && country) {
      const fallback = await getCountryCenterCoordinates(country);
      if (fallback) {
        targetPos = fallback;
      }
    }

    if (!targetPos) {
      setPlaces(currentPlaces);
      return;
    }

    const validPlaces = currentPlaces.filter(p => {
      const pLat = p.latitude !== undefined ? p.latitude : p.lat;
      const pLng = p.longitude !== undefined ? p.longitude : p.lng;
      return pLat !== undefined && pLng !== undefined && !isNaN(pLat) && !isNaN(pLng);
    });

    const calculated = (validPlaces.length > 0 ? validPlaces : currentPlaces).map(p => {
      const pLat = p.latitude !== undefined ? p.latitude : (p.lat || targetPos!.lat);
      const pLng = p.longitude !== undefined ? p.longitude : (p.lng || targetPos!.lng);
      
      const distance = calculateDistance(targetPos!.lat, targetPos!.lng, pLat, pLng);
      const estimatedTravelTime = estimateTravelTime(distance);
      
      return {
        ...p,
        lat: pLat,
        lng: pLng,
        latitude: pLat,
        longitude: pLng,
        distance,
        estimatedTravelTime,
        distanceText: `${distance.toFixed(1)} km`,
        travelTime: estimatedTravelTime
      };
    });

    calculated.sort((a, b) => (a.distance || 0) - (b.distance || 0));

    setPlaces(calculated);
  };

  useEffect(() => {
    if (placesRef.current.length > 0 && userPos) {
      updateDistancesAndSort(placesRef.current);
    }
  }, [userPos]);

  useEffect(() => {
    if (placesRef.current.length === 0) return;

    const handler = setTimeout(() => {
      updateDistancesAndSort(placesRef.current);
    }, 500);

    return () => {
      clearTimeout(handler);
    };
  }, [country]);

  const getCategoryImage = (category: string) => {
    const cat = category.toLowerCase();
    if (cat.includes('museum') || cat.includes('history')) return 'https://images.unsplash.com/photo-1566127444979-b3d2b654e3d7?auto=format&fit=crop&w=400&q=80';
    if (cat.includes('nature') || cat.includes('park') || cat.includes('wildlife')) return 'https://images.unsplash.com/photo-1441974231531-c6227db76b6e?auto=format&fit=crop&w=400&q=80';
    return 'https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?auto=format&fit=crop&w=400&q=80';
  };

  const createAttractionFromPlace = (place: GeneratedPlace, index: number): Attraction => {
    return {
        id: `gen_country_${Date.now()}_${index}_${Math.random().toString(36).substr(2, 5)}`,
        cityId: `gen_${country.toLowerCase()}_db`,
        name: place.name,
        category: place.category,
        rating: place.rating || 4.5,
        price: 'N/A',
        priceValue: 0,
        image: getCategoryImage(place.category),
        gallery: [],
        description: place.short_description,
        hours: 'Variable',
        address: place.address || `${place.nearby_area}, ${country}`,
        website: '',
        mapUri: place.mapUri
    };
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!country || loading) return;
    setLoading(true);
    setError('');

    try {
      // Parallelize AI generation with geocoding to eliminate sequential lag
      const coordsPromise = userPos ? Promise.resolve(userPos) : getCountryCenterCoordinates(country);
      const aiPromise = AIService.generateCountryDatabase(country, language).catch(err => {
        console.warn("[CountryGuide] Remote AI call error, checking instant local catalog:", err);
        const fallback = getFallbackCountryPlaces(country);
        if (fallback.length > 0) {
          return fallback;
        }
        throw err;
      });

      const [results, centerPos] = await Promise.all([aiPromise, coordsPromise]);

      if (!results || results.length === 0) {
        setError('Could not generate country database. Please try again.');
      } else {
        await updateDistancesAndSort(results, centerPos || undefined);
      }
    } catch (err: any) {
      setError(err?.userMessage || 'An error occurred while generating country database. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleWishlist = (place: GeneratedPlace, index = 0) => {
    const existingItem = itinerary.find(i => i.name === place.name);
    if (existingItem) {
        onRemoveFromWishlist(existingItem.id);
    } else {
        onAddToWishlist(createAttractionFromPlace(place, index));
    }
  };

  const areAllAdded = places.length > 0 && places.every(p => itinerary.some(i => i.name === p.name));

  const handleToggleAll = () => {
    if (areAllAdded) {
      const idsToRemove = itinerary.filter(i => places.some(p => p.name === i.name)).map(i => i.id);
      onRemoveFromWishlist(idsToRemove);
    } else {
      const newItems = places.filter(p => !itinerary.some(i => i.name === p.name)).map((p, i) => createAttractionFromPlace(p, i));
      if (newItems.length > 0) onAddToWishlist(newItems);
    }
  };

  const handleViewOnMap = () => {
    if (places.length === 0) return;
    
    // Origin is user position or country center (mocked as country name)
    const origin = userPos ? `${userPos.lat},${userPos.lng}` : encodeURIComponent(country);
    
    // Destination is the last place
    const lastPlace = places[places.length - 1];
    const destination = `${lastPlace.lat},${lastPlace.lng}`;
    
    // Waypoints are all places except the last one
    const waypoints = places.slice(0, -1)
      .map(p => `${p.lat},${p.lng}`)
      .join('|');
    
    const url = `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}&waypoints=${encodeURIComponent(waypoints)}&travelmode=driving`;
    window.open(url, '_blank');
  };

  return (
    <div className="flex flex-col h-full font-sans">
        <form onSubmit={handleGenerate} className="mb-5 max-w-3xl mx-auto w-full">
            <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                    <Globe className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={20} />
                    <input required value={country} onChange={(e) => setCountry(e.target.value)} placeholder="Country Name" className="w-full pl-10 pr-4 py-3 bg-white dark:bg-slate-800 border border-gray-200/80 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-emerald-500 text-slate-900 dark:text-white font-black text-base shadow-sm transition-all placeholder:font-bold" />
                </div>
                <button type="submit" disabled={loading} className="sm:w-auto px-6 py-3 bg-[#059669] hover:bg-emerald-700 text-white rounded-xl font-black text-sm shadow-lg shadow-emerald-500/25 transition-all hover:scale-[1.01] active:scale-[0.98] flex items-center justify-center gap-2 tracking-tight whitespace-nowrap">
                    {loading ? <Loader2 className="animate-spin" size={18} /> : <Sparkles size={18} />} Generate Country Guide
                </button>
            </div>
        </form>

        {error && (
            <div className="mb-4 p-3.5 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-2xl flex items-center justify-between gap-3 text-red-700 dark:text-red-300 text-xs font-bold animate-fade-in max-w-xl mx-auto w-full">
                <div className="flex items-center gap-2">
                    <AlertCircle size={16} className="shrink-0 text-red-600 dark:text-red-400" />
                    <span>{error}</span>
                </div>
                <button onClick={() => setError('')} className="text-red-400 hover:text-red-600 dark:hover:text-red-200 p-1">
                    <X size={14} />
                </button>
            </div>
        )}

        {loading ? (
            <div className="flex flex-col items-center justify-center py-12 space-y-4">
                <Loader2 className="w-10 h-10 text-emerald-600 animate-spin" />
                <p className="text-gray-600 dark:text-gray-300 font-bold uppercase tracking-wider text-[11px] animate-pulse text-center max-w-xs">
                    {loadingPhase}
                </p>
            </div>
        ) : places.length > 0 ? (
            <div className="animate-fade-in space-y-3 pb-8">
                <div className="grid grid-cols-2 gap-3">
                    <button onClick={handleToggleAll} className={`w-full h-[45px] rounded-xl font-black text-sm border transition-all active:scale-95 shadow-sm flex items-center justify-center gap-2 ${areAllAdded ? 'bg-pink-50 border-pink-200 text-pink-600' : 'bg-blue-50 dark:bg-blue-900/10 text-[#2563EB] dark:text-blue-400 border-blue-100 dark:border-blue-800'}`}>
                        {areAllAdded ? <Trash2 size={14} /> : <Check size={14} />} {areAllAdded ? 'Remove All' : 'Add All'}
                    </button>
                    <button onClick={handleViewOnMap} className="w-full h-[45px] rounded-xl font-black text-sm border bg-blue-50 dark:bg-blue-900/10 text-[#2563EB] dark:text-blue-400 border-blue-100 dark:border-blue-800 transition-all active:scale-95 shadow-sm flex items-center justify-center gap-2">
                        <MapIcon size={14} /> Map
                    </button>
                </div>

                <div className="flex items-center justify-between pt-2">
                    <div className="flex items-center gap-2">
                        <FileCode className="text-[#059669]" size={20} />
                        <h3 className="text-lg font-black text-slate-900 dark:text-white uppercase">Top Places in {country}</h3>
                    </div>
                    <div className="px-3 py-1 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-700 rounded-full flex items-center gap-1.5">
                        <span className="text-xs font-black text-slate-400">{places.length}</span>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-tight">records</span>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-4 lg:gap-5">
                    {places.map((place, idx) => {
                        const isAdded = itinerary.some(i => i.name === place.name);
                        return (
                            <div key={idx} className="bg-white dark:bg-slate-800 p-4 rounded-[1.25rem] border border-gray-50 dark:border-slate-700 shadow-sm hover:shadow-md transition-all group relative overflow-hidden">
                                <button onClick={(e) => { e.stopPropagation(); handleToggleWishlist(place, idx); }} className={`absolute top-3 right-3 p-2 rounded-full transition-all shrink-0 shadow-md z-10 ${isAdded ? 'bg-pink-100 text-pink-600' : 'bg-white dark:bg-slate-700 text-gray-300 hover:text-pink-500 hover:scale-110'}`}><Heart size={14} className={isAdded ? "fill-current" : ""} /></button>
                                <div className="mb-1.5"><span className="px-2.5 py-0.5 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200 rounded-lg text-[9px] font-black uppercase tracking-wider">{place.category}</span></div>
                                <h3 className="text-xl font-black text-[#0F172A] dark:text-white mb-0.5 group-hover:text-blue-600 transition-colors tracking-tight cursor-pointer" onClick={() => window.open(place.mapUri, '_blank')}>{place.name}</h3>
                                <div className="flex items-center gap-1 mb-2"><span className="text-xs font-black text-slate-900 dark:text-slate-100">{place.rating || '4.5'}</span><div className="flex gap-0.5">{[1, 2, 3, 4, 5].map(star => <Star key={star} size={12} className={star <= (place.rating || 4.5) ? "fill-yellow-400 text-yellow-400" : "text-gray-200 dark:text-slate-600"} />)}</div></div>
                                <p className="text-xs text-[#475569] dark:text-gray-300 mb-3 font-medium leading-normal line-clamp-2">{place.short_description}</p>
                                <div className="bg-[#ECFDF5] dark:bg-emerald-900/10 px-3 py-2 rounded-xl flex items-center gap-2.5 mb-1.5 border border-emerald-50 dark:border-emerald-800/20"><Navigation size={14} className="text-[#10B981] rotate-45" /><span className="font-black text-sm text-[#059669] dark:text-emerald-400 tracking-tight">{place.distanceText || '0 km'} • {place.travelTime || 'Now'}</span></div>
                                <div className="flex items-center gap-2 text-[10px] font-bold text-[#94A3B8] dark:text-slate-500"><MapPin size={12} /><span className="truncate">{place.address}</span></div>
                            </div>
                        );
                    })}
                </div>
            </div>
        ) : (
            <div className="flex flex-col items-center justify-center py-16 opacity-40 h-full">
                <Database className="w-12 h-12 text-gray-300 dark:text-gray-600 mb-4" />
                <p className="text-gray-400 font-black uppercase tracking-[0.2em] text-[9px] text-center">Search for a country to explore top destinations</p>
            </div>
        )}
    </div>
  );
};

export const CountryGuideModal: React.FC<CountryGuideProps> = ({ isOpen, onClose, ...props }) => {
    if (!isOpen) return null;
    return createPortal(
        <div className="fixed inset-0 z-[100] bg-slate-900/90 xl:bg-slate-50 dark:xl:bg-slate-950 backdrop-blur-md xl:backdrop-blur-none flex items-center justify-center p-2 md:p-6 xl:p-0 font-sans">
            <div className="bg-white dark:bg-slate-950 w-full max-w-xl md:max-w-3xl lg:max-w-5xl xl:max-w-none xl:w-screen h-[88vh] xl:h-[100dvh] rounded-3xl xl:rounded-none shadow-2xl xl:shadow-none flex flex-col overflow-hidden animate-scale-up xl:animate-none">
                <header className="px-5 md:px-6 xl:px-10 h-[64px] xl:h-[72px] border-b border-slate-200/80 dark:border-slate-800 flex justify-between items-center bg-white dark:bg-slate-900 shrink-0 sticky top-0 z-20">
                    <div className="flex items-center gap-3">
                        <div className="bg-white p-1 rounded-xl shadow-sm w-10 h-10 flex items-center justify-center border border-slate-100 dark:border-slate-700">
                            <img
                                src="https://cdn.phototourl.com/member/2026-09-26-05eff847-7d0c-46b8-b7a0-a986dc4170f0.png"
                                alt="GoTrip AI Logo"
                                className="w-8 h-8 object-contain"
                                referrerPolicy="no-referrer"
                            />
                        </div>
                        <div>
                            <h2 className="text-lg font-black text-slate-900 dark:text-white leading-tight">AI Country Guide</h2>
                            <p className="hidden xl:block text-[11px] font-semibold text-slate-400 dark:text-slate-500 leading-none mt-0.5">Explore a Country</p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close AI Country Guide"
                        className="flex items-center gap-2 px-3 py-2 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                        <span className="hidden xl:inline text-xs font-bold">Back</span>
                        <X size={22} />
                    </button>
                </header>
                <div className="flex-1 min-h-0 overflow-y-auto p-4 md:p-6 xl:p-10 bg-slate-50 dark:bg-slate-950 no-scrollbar overflow-x-hidden">
                    <div className="max-w-[1600px] mx-auto w-full">
                        <CountryGuideSection {...props} />
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
};