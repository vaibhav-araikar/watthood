import { setOptions, importLibrary } from "@googlemaps/js-api-loader";

const API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim();

const MAP_ID = import.meta.env.VITE_GOOGLE_MAPS_MAP_ID?.trim();

let mapsPromise = null;

// Load Google Maps only once across the application
export const loadGoogleMaps = () => {
  if (!API_KEY) {
    return Promise.reject(new Error("Google Maps API key is missing."));
  }

  if (import.meta.env.PROD && (!MAP_ID || MAP_ID === "DEMO_MAP_ID")) {
    return Promise.reject(new Error("Production Google Maps ID is missing."));
  }

  if (!mapsPromise) {
    // Configure the Google Maps JavaScript API
    setOptions({
      key: API_KEY,
      v: "weekly",
      language: "en",
      region: "IN",
    });

    // Load only the libraries required by WattHood
    mapsPromise = Promise.all([
      importLibrary("maps"),
      importLibrary("marker"),
    ]).then(([maps, marker]) => ({
      Map: maps.Map,
      AdvancedMarkerElement: marker.AdvancedMarkerElement,
      PinElement: marker.PinElement,
      mapId: MAP_ID || "DEMO_MAP_ID",
    }));
  }

  return mapsPromise;
};
