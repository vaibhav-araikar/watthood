import { useEffect, useRef, useState } from "react";
import { loadGoogleMaps } from "../../utils/googleMaps.js";
import { publicPosition } from "../../utils/discovery.js";
const INDIA = { lat: 22.5937, lng: 78.9629 };
export default function DiscoveryMap({
  center,
  chargers,
  selectedId,
  onSelect,
  onLocation,
  onSearchArea,
  busy,
}) {
  const container = useRef(null),
    map = useRef(null),
    libs = useRef(null);
  const actions = useRef({ onSelect, onLocation });
  const [ready, setReady] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    actions.current = { onSelect, onLocation };
  }, [onSelect, onLocation]);
  useEffect(() => {
    let cancelled = false;
    const element = container.current;
    let click;
    loadGoogleMaps()
      .then((libraries) => {
        if (cancelled || !element) return;
        libs.current = libraries;
        map.current = new libraries.Map(element, {
          center: INDIA,
          zoom: 5,
          mapId: libraries.mapId,
          colorScheme: "DARK",
          streetViewControl: false,
          mapTypeControl: false,
          rotateControl: false,
          clickableIcons: false,
          gestureHandling: "cooperative",
          backgroundColor: "#101B17",
        });
        click = map.current.addListener("click", (event) => {
          if (event.latLng)
            actions.current.onLocation({
              lat: event.latLng.lat(),
              lng: event.latLng.lng(),
            });
        });
        setReady(true);
      })
      .catch(() => {
        if (!cancelled)
          setError(
            "Map unavailable. Use your location or enter coordinates to see the list.",
          );
      });
    return () => {
      cancelled = true;
      click?.remove();
      if (map.current)
        window.google?.maps?.event.clearInstanceListeners(map.current);
      map.current = null;
      libs.current = null;
      element?.replaceChildren();
    };
  }, []);
  useEffect(() => {
    if (ready && center && map.current) {
      map.current.setCenter(center);
      map.current.setZoom(12);
    }
  }, [center, ready]);
  useEffect(() => {
    if (!ready || !center || !map.current || !libs.current) return;
    const pin = new libs.current.PinElement({
      background: "#FFFFFF",
      borderColor: "#38E88A",
      glyphColor: "#080D0B",
      glyphText: "•",
    });
    const marker = new libs.current.AdvancedMarkerElement({
      map: map.current,
      position: center,
      title: "Selected search location",
      zIndex: 200,
    });
    marker.append(pin);
    return () => {
      marker.map = null;
    };
  }, [ready, center]);
  useEffect(() => {
    if (!ready || !map.current || !libs.current) return;
    const markers = [],
      listeners = [];
    // Multiple chargers can share a privacy grid cell. The list remains individually selectable.
    const ordered = [...chargers].sort(
      (a, b) => Number(a._id === selectedId) - Number(b._id === selectedId),
    );
    for (const charger of ordered) {
      const position = publicPosition(charger);
      if (!position) continue;
      const selected = charger._id === selectedId;
      const pin = new libs.current.PinElement({
        background: selected ? "#92F5BC" : "#38E88A",
        borderColor: "#24C875",
        glyphColor: "#080D0B",
        glyphText: "EV",
        scale: selected ? 1.25 : 1,
      });
      const marker = new libs.current.AdvancedMarkerElement({
        map: map.current,
        position,
        title: `Approximate ${charger.chargingType?.toUpperCase()} charger location`,
        zIndex: selected ? 100 : 1,
      });
      marker.append(pin);
      markers.push(marker);
      listeners.push(
        marker.addListener("click", () =>
          actions.current.onSelect(charger._id),
        ),
      );
    }
    return () => {
      listeners.forEach((l) => l.remove());
      markers.forEach((m) => {
        m.map = null;
      });
    };
  }, [chargers, selectedId, ready]);
  useEffect(() => {
    if (ready && selectedId && map.current) {
      const p = publicPosition(chargers.find((c) => c._id === selectedId));
      if (p) map.current.panTo(p);
    }
  }, [selectedId, chargers, ready]);
  return (
    <section className="wh-discovery-map" aria-label="Charger map">
      {!error && <>
      <button
        type="button"
        className="wh-discovery-area"
        disabled={!ready || busy}
        onClick={() => {
          const p = map.current?.getCenter();
          if (p) onSearchArea({ lat: p.lat(), lng: p.lng() });
        }}
      >
        Search this area
      </button>
      <div
        ref={container}
        className="wh-discovery-canvas"
        aria-label="Approximate charger map"
      />
      </>}
      {!ready && (
        <p role={error ? "alert" : "status"}>
          {error || "Loading Google Maps…"}
        </p>
      )}
      {ready && <p>Tap a point or move the map and search this area. Pins show approximate locations.</p>}
    </section>
  );
}
