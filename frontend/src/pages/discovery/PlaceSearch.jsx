import { useEffect, useRef, useState } from "react";
import { loadGoogleMaps } from "../../utils/googleMaps.js";
export default function PlaceSearch({ onLocation }) {
  const container = useRef(null), action = useRef(onLocation);
  const [status, setStatus] = useState("Loading place search…");
  useEffect(() => { action.current = onLocation; }, [onLocation]);
  useEffect(() => {
    let cancelled = false, widget, version = 0;
    const element = container.current;
    async function select(event) {
      const current = ++version;
      try {
        const place = event.placePrediction.toPlace();
        await place.fetchFields({ fields: ["location", "formattedAddress"] });
        if (!cancelled && current === version && place.location) {
          action.current({lat: place.location.lat(), lng: place.location.lng()}, place.formattedAddress || "Selected place");
          setStatus("");
        }
      } catch { if (!cancelled && current === version) setStatus("Place unavailable. Use GPS or the map."); }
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
    return () => { cancelled = true; version++; widget?.removeEventListener("gmp-select", select); widget?.removeEventListener("gmp-error", failed); widget?.remove(); };
  }, []);
  return <div className="wh-discovery-place"><div ref={container} />{status && <p role="status">{status}</p>}</div>;
}
