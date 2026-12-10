import { useEffect, useRef, useState } from "react";

import { MapPin, LoaderCircle, AlertCircle } from "lucide-react";

import { loadGoogleMaps } from "../../utils/googleMaps";

import "./ChargerLocationMap.css";

// Default map center without selecting a charger location
const INDIA_CENTER = {
  lat: 22.5937,
  lng: 78.9629,
};

// Validate fixed charger coordinates
const isValidLocation = (value) =>
  Array.isArray(value) &&
  value.length === 2 &&
  value.every(Number.isFinite) &&
  value[0] >= -180 &&
  value[0] <= 180 &&
  value[1] >= -90 &&
  value[1] <= 90;

// Convert MongoDB GeoJSON coordinates into Google Maps format
const toGooglePosition = (coordinates) => ({
  lat: coordinates[1],
  lng: coordinates[0],
});

const ChargerLocationMap = ({ value = null }) => {
  const containerRef = useRef(null);

  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const librariesRef = useRef(null);

  const initialLocation = useRef(value);

  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState("");

  // Initialize Google Maps when the component mounts
  useEffect(() => {
    let cancelled = false;

    const container = containerRef.current;

    const initializeMap = async () => {
      try {
        const libraries = await loadGoogleMaps();

        if (cancelled || !container) {
          return;
        }

        librariesRef.current = libraries;

        const hasLocation = isValidLocation(initialLocation.current);

        const map = new libraries.Map(container, {
          center: hasLocation
            ? toGooglePosition(initialLocation.current)
            : INDIA_CENTER,

          zoom: hasLocation ? 16 : 5,

          mapId: libraries.mapId,

          colorScheme: "DARK",

          streetViewControl: false,

          fullscreenControl: true,

          mapTypeControl: true,

          zoomControl: true,

          rotateControl: false,

          clickableIcons: false,

          gestureHandling: "cooperative",

          minZoom: 3,

          backgroundColor: "#101B17",
        });

        mapRef.current = map;

        setMapReady(true);
      } catch {
        if (!cancelled) {
          setMapError(
            "Unable to load Google Maps. Check your API configuration and internet connection.",
          );
        }
      }
    };

    initializeMap();

    // Release map resources when the component unmounts
    return () => {
      cancelled = true;

      if (markerRef.current) {
        markerRef.current.map = null;
        markerRef.current = null;
      }

      if (mapRef.current) {
        window.google?.maps?.event.clearInstanceListeners(mapRef.current);
      }

      mapRef.current = null;
      librariesRef.current = null;

      container?.replaceChildren();
    };
  }, []);

  // Synchronize the charger marker with registered coordinates
  useEffect(() => {
    const map = mapRef.current;
    const libraries = librariesRef.current;

    if (!mapReady || !map || !libraries) {
      return;
    }

    if (!isValidLocation(value)) {
      if (markerRef.current) {
        markerRef.current.map = null;
        markerRef.current = null;
      }

      map.setCenter(INDIA_CENTER);
      map.setZoom(5);

      return;
    }

    const position = toGooglePosition(value);

    if (!markerRef.current) {
      // Create WattHood's custom Electric Forest marker
      const pin = new libraries.PinElement({
        background: "#38E88A",
        borderColor: "#24C875",
        glyphColor: "#080D0B",
        glyphText: "EV",
        scale: 1.2,
      });

      const marker = new libraries.AdvancedMarkerElement({
        map,
        position,
        title: "WattHood EV Charger",
      });

      marker.append(pin);

      markerRef.current = marker;
    } else {
      markerRef.current.position = position;
    }

    // Keep the registered charger visible on the map
    map.setCenter(position);
    map.setZoom(16);
  }, [value, mapReady]);

  return (
    <section className="wh-charger-location-map">
      <div className="wh-charger-map-header">
        <div className="wh-charger-map-icon">
          <MapPin size={22} />
        </div>

        <div>
          <h3>Charger installation location</h3>

          <p>View the registered location of your charging equipment.</p>
        </div>
      </div>

      <div className="wh-charger-map-wrapper">
        <div
          ref={containerRef}
          className="wh-charger-map-container"
          aria-label="Charger installation map"
        />

        {!mapReady && !mapError && (
          <div className="wh-charger-map-loading" role="status">
            <LoaderCircle size={30} />

            <span>Loading Google Maps...</span>
          </div>
        )}
      </div>

      {mapError && (
        <div className="wh-charger-map-error" role="alert">
          <AlertCircle size={18} />

          <span>{mapError}</span>
        </div>
      )}

      {isValidLocation(value) && (
        <div className="wh-charger-map-coordinates">
          <div>
            <span>Latitude</span>

            <strong>{value[1].toFixed(6)}</strong>
          </div>

          <div>
            <span>Longitude</span>

            <strong>{value[0].toFixed(6)}</strong>
          </div>
        </div>
      )}

      <p className="wh-charger-map-notice">
        This map represents the fixed charger installation location, not the
        host's live phone location.
      </p>
    </section>
  );
};

export default ChargerLocationMap;
