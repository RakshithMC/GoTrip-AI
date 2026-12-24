import { AIService } from './ai/aiService';
import { ChatMessage, Source, GeneratedPlace } from '../types';

/**
 * GoTrip AI — Gemini Service Adapter
 *
 * Routes all AI requests through the centralized AIService (which communicates
 * with authenticated Supabase Edge Functions gemini-chat and gemini-plan).
 *
 * NOTE: Never initializes GoogleGenAI directly in the browser to avoid Node.js
 * process.env dependencies and API key leakage.
 */

export const generateAttractionSummary = async (
  attractionName: string,
  cityName: string,
  language: string = 'English'
): Promise<string> => {
  try {
    return await AIService.generateAttractionSummary(attractionName, cityName, language);
  } catch (error) {
    console.error("Gemini Summary Error:", error);
    return "AI is taking a break. Try again later!";
  }
};

export const generateCityGuide = async (
  city: string,
  country: string,
  language: string = 'English'
): Promise<GeneratedPlace[]> => {
  try {
    const places = await AIService.generateCityGuide(city, country, language);
    return (places || []).map((p: any) => ({
      ...p,
      lat: p.latitude || p.lat,
      lng: p.longitude || p.lng,
    }));
  } catch (error) {
    console.error("City Guide Generation Error:", error);
    return [];
  }
};

export const generateCountryDatabase = async (
  country: string,
  language: string = 'English'
): Promise<GeneratedPlace[]> => {
  try {
    const places = await AIService.generateCountryDatabase(country, language);
    return (places || []).map((p: any) => ({
      ...p,
      nearby_area: p.nearby_area || p.area_or_neighbourhood || 'Unknown',
      lat: p.latitude || p.lat,
      lng: p.longitude || p.lng,
    }));
  } catch (error) {
    console.error("Country DB Generation Error:", error);
    return [];
  }
};

export const getTravelChatResponse = async (
  history: ChatMessage[],
  userMessage: string,
  imageBase64?: string,
  location?: { lat: number; lng: number },
  language: string = 'English'
): Promise<{ text: string; sources: Source[]; relatedQuestions: string[] }> => {
  try {
    return await AIService.getTravelChatResponse(
      history,
      userMessage,
      imageBase64,
      location,
      language
    );
  } catch (error) {
    console.error("Gemini Chat Error:", error);
    return { text: "Error connecting to AI.", sources: [], relatedQuestions: [] };
  }
};

export const getTravelChatStream = async (
  history: ChatMessage[],
  userMessage: string,
  imageBase64?: string,
  location?: { lat: number; lng: number },
  language: string = 'English',
  _onChunk?: (text: string) => void
): Promise<{ text: string; sources: Source[]; relatedQuestions: string[] }> => {
  return await getTravelChatResponse(history, userMessage, imageBase64, location, language);
};

export const generateDayTripItinerary = async (
  city: string,
  places: any,
  language: string = 'English'
): Promise<{ time: string; placeName: string; activity: string }[]> => {
  try {
    const list = await AIService.generateDayTripItinerary(city, places, language);
    return (list || []).map((item: any) => ({
      time: item.time || '09:00 AM',
      placeName: item.placeName || item.name || 'Attraction',
      activity: item.activity || item.description || item.short_description || 'Visit and explore.',
    }));
  } catch (error) {
    console.error("Day Trip Itinerary Error:", error);
    return [];
  }
};

/**
 * Open Source Routing Machine (OSRM) driving route computation.
 * Pure HTTP client request — does not require Gemini or Node.js environment.
 */
export const fetchRouteData = async (
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number }
): Promise<{ distanceText: string; durationText: string; distanceValue: number } | null> => {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${origin.lng},${origin.lat};${destination.lng},${destination.lat}?overview=false`;
    const response = await fetch(url);
    if (!response.ok) return null;
    const data = await response.json();
    if (data.code === 'Ok' && data.routes?.[0]) {
      const route = data.routes[0];
      const durMins = Math.round((route.duration / 60) * 1.5);
      const h = Math.floor(durMins / 60);
      const m = durMins % 60;
      return {
        distanceText: `${(route.distance / 1000).toFixed(1)} km`,
        durationText: h > 0 ? `${h} hr ${m} min` : `${m} min`,
        distanceValue: route.distance,
      };
    }
    return null;
  } catch (error) {
    return null;
  }
};
