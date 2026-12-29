import { useEffect, useRef, useState } from "react";
import { loadGoogleMaps } from "../../utils/googleMaps.js";
export default function PlaceSearch({ onStart }) {
  const container = useRef(null), action = useRef(onStart);
  const [status, setStatus] = useState("Loading place search…");
  useEffect(() => { action.current = onStart; }, [onStart]);
  useEffect(() => {
    let cancelled = false, widget, timer, version = 0;
    const element = container.current;
    async function select(event) {
      const current = ++version;
      const finish = action.current();
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (cancelled || current !== version) return;
        version++;
        finish(null, "Place search timed out. Try the map or manual coordinates.");
      }, 12000);
      try {
        const place = event.placePrediction.toPlace();
        await place.fetchFields({ fields: ["location", "formattedAddress"] });
        if (cancelled || current !== version) return;
        if (!place.location) throw new Error("Missing place location");
        finish({lat: place.location.lat(), lng: place.location.lng()}, place.formattedAddress || "Selected place");
        setStatus("");
      } catch {
        if (!cancelled && current === version) finish(null, "Place unavailable. Use GPS or the map.");
      } finally {
        if (current === version) clearTimeout(timer);
      }
    }
    function failed() { if (!cancelled) setStatus("Place search unavailable. Use GPS or the map."); }
    loadGoogleMaps().then(() => window.google.maps.importLibrary("places")).then(({PlaceAutocompleteElement}) => {
      if (cancelled) return;
      widget = new PlaceAutocompleteElement({includedRegionCodes: ["in"]});
      widget.setAttribute("aria-label", "Search for a location in India");
      widget.addEventListener("gmp-select", select);
      widget.addEventListener("gmp-error", failed);
      element.append(widget); setStatus("");
    }).catch(failed);
    return () => { cancelled = true; version++; clearTimeout(timer); widget?.removeEventListener("gmp-select", select); widget?.removeEventListener("gmp-error", failed); widget?.remove(); };
  }, []);
  return <div className="wh-discovery-place"><div ref={container} />{status && <p role="status">{status}</p>}</div>;
}
