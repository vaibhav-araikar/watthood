import { useEffect, useRef, useState } from "react";

import { LocateFixed, MapPin, Search, LoaderCircle } from "lucide-react";

import { importLibrary } from "@googlemaps/js-api-loader";

import { loadGoogleMaps } from "../../utils/googleMaps.js";

import ChargerLocationMap from "./ChargerLocationMap.jsx";

import "./ChargerLocationPicker.css";

// Maximum acceptable reported location uncertainty
const MAX_ACCURACY_METRES = 100;

// Validate geographic coordinates
const getCoordinates = (coordinates) => {
  if (!coordinates.longitude.trim() || !coordinates.latitude.trim()) {
    return null;
  }

  const longitude = Number(coordinates.longitude);
  const latitude = Number(coordinates.latitude);

  if (
    !Number.isFinite(longitude) ||
    !Number.isFinite(latitude) ||
    longitude < -180 ||
    longitude > 180 ||
    latitude < -90 ||
    latitude > 90
  ) {
    return null;
  }

  return [longitude, latitude];
};

const ChargerLocationPicker = ({
  coordinates,
  onChange,
  onConfirm,
  onCancel,
  busy,
}) => {
  const searchRef = useRef(null);
  const mountedRef = useRef(false);
  const gpsRequestRef = useRef(0);

  const [searchOpen, setSearchOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [preview, setPreview] = useState(null);
  const [accuracy, setAccuracy] = useState(null);
  const [error, setError] = useState("");
  const [manual, setManual] = useState(false);
  const [confirmedOnSite, setConfirmedOnSite] = useState(false);

  const selectedLocation = getCoordinates(coordinates);

  // Ignore asynchronous results after leaving the picker
  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      gpsRequestRef.current++;
    };
  }, []);

  // Initialize Google Places address search
  useEffect(() => {
    if (!searchOpen) {
      return;
    }

    let cancelled = false;
    let autocomplete;
    let selectionHandler;
    let selectionId = 0;

    const container = searchRef.current;

    const initializeSearch = async () => {
      try {
        await loadGoogleMaps();

        const { PlaceAutocompleteElement } = await importLibrary("places");

        if (cancelled || !container) {
          return;
        }

        autocomplete = new PlaceAutocompleteElement({
          includedRegionCodes: ["in"],
        });

        autocomplete.setAttribute("aria-label", "Search address or landmark");

        autocomplete.style.width = "100%";

        selectionHandler = async (event) => {
          const id = ++selectionId;

          try {
            const place = event.placePrediction.toPlace();

            await place.fetchFields({
              fields: ["location"],
            });

            if (cancelled || id !== selectionId || !place.location) {
              return;
            }

            // Google search coordinates are preview-only
            setPreview([place.location.lng(), place.location.lat()]);
            setManual(true);
            setAccuracy(null);

            setConfirmedOnSite(false);
            setError("");
          } catch {
            if (!cancelled && id === selectionId) {
              setError("Unable to retrieve this location.");
            }
          }
        };

        autocomplete.addEventListener("gmp-select", selectionHandler);

        container.appendChild(autocomplete);
      } catch {
        if (!cancelled) {
          setError(
            "Address search is unavailable. You can still use your current location.",
          );
        }
      }
    };

    initializeSearch();

    return () => {
      cancelled = true;

      autocomplete?.removeEventListener("gmp-select", selectionHandler);

      autocomplete?.remove();
    };
  }, [searchOpen]);

  // Capture the device's current location
  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      setError("Location services are unavailable on this device.");

      return;
    }

    const requestId = ++gpsRequestRef.current;

    setLocating(true);
    setSearchOpen(false);
    setConfirmedOnSite(false);
    setError("");

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!mountedRef.current || requestId !== gpsRequestRef.current) {
          return;
        }

        setLocating(false);

        const locationAccuracy = coords.accuracy;

        setAccuracy(locationAccuracy);

        // Show the detected position even when it cannot be registered.

        if (
          !Number.isFinite(locationAccuracy) ||
          locationAccuracy > MAX_ACCURACY_METRES
        ) {
          setPreview([coords.longitude, coords.latitude]);
          setManual(true);
          setError(
            "GPS uncertainty exceeds 100 metres. Retry GPS or enter independently measured coordinates below.",
          );

          return;
        }

        // Save only independently captured device coordinates
        onChange({
          longitude: coords.longitude.toFixed(6),
          latitude: coords.latitude.toFixed(6),
        });

        setPreview(null);
        setManual(false);
      },

      (locationError) => {
        if (!mountedRef.current || requestId !== gpsRequestRef.current) {
          return;
        }

        setLocating(false);

        const messages = {
          1: "Location permission denied. Allow location access and try again.",
          2: "Your current location could not be detected.",
          3: "Location request timed out. Please try again.",
        };

        setError(
          messages[locationError.code] ||
            "Unable to retrieve your current location.",
        );
      },

      {
        enableHighAccuracy: true,
        timeout: 20000,
        maximumAge: 0,
      },
    );
  };

  // Preview a map selection without replacing saved coordinates
  const selectMapLocation = (location) => {
    if (busy || locating) {
      return;
    }

    setSearchOpen(false);
    setPreview(location);
    setManual(true);
    setAccuracy(null);
    setError("");
    setConfirmedOnSite(false);
  };

  const disabled = busy || locating;

  return (
    <form
      className="wh-ch-panel wh-location-picker"
      onSubmit={(event) => {
        event.preventDefault();

        if (disabled || preview || !selectedLocation || !confirmedOnSite) {
          return;
        }

        onConfirm(event);
      }}
    >
      <div className="wh-ch-section-heading">
        <MapPin size={22} />

        <h3>Set charger location</h3>
      </div>

      <p className="wh-ch-hint">
        Register the location where your charger is permanently installed.
      </p>

      <button
        type="button"
        className="wh-ch-button wh-ch-primary"
        disabled={disabled}
        onClick={useCurrentLocation}
      >
        {locating ? <LoaderCircle size={19} /> : <LocateFixed size={19} />}

        {locating ? "Detecting your location..." : "Use my current location"}
      </button>

      <button
        type="button"
        className="wh-ch-button"
        disabled={disabled}
        aria-expanded={searchOpen}
        onClick={() => setSearchOpen((value) => !value)}
      >
        <Search size={19} />

        {searchOpen ? "Close address search" : "Search address or landmark"}
      </button>

      {searchOpen && <div ref={searchRef} className="wh-location-search" />}

      <ChargerLocationMap
        value={preview || selectedLocation}
        onMapSelect={disabled ? undefined : selectMapLocation}
      />

      {preview && (
        <div className="wh-location-notice">
          <strong>Map location preview</strong>

          <p>
            This pin is a preview, not a saved installation location. Use GPS
            at the charger or enter independently measured coordinates below.
            Editing the coordinates replaces the preview.
          </p>

          <button
            type="button"
            className="wh-ch-button"
            disabled={disabled || !selectedLocation}
            onClick={() => {
              setPreview(null);
              setError("");
              setConfirmedOnSite(false);
            }}
          >
            Use previously entered coordinates
          </button>
        </div>
      )}

      {accuracy !== null && (
        <p className="wh-ch-hint">
          Reported location accuracy: approximately {Math.round(accuracy)}{" "}
          metres (GPS limit: 100 metres).
        </p>
      )}

      <button
        type="button"
        className="wh-location-manual-button"
        disabled={disabled}
        onClick={() => {
          setManual((value) => !value);
          setConfirmedOnSite(false);
        }}
      >
        {manual
          ? "Hide advanced options"
          : "Advanced: enter surveyed coordinates"}
      </button>

      {manual && (
        <div className="wh-ch-grid">
          {["latitude", "longitude"].map((name) => (
            <label key={name} className="wh-ch-field">
              <span>{name === "latitude" ? "Latitude" : "Longitude"}</span>

              <input
                type="number"
                step="any"
                disabled={disabled}
                value={coordinates[name]}
                onChange={(event) => {
                  setSearchOpen(false);
                  setPreview(null);
                  setAccuracy(null);
                  setError("");
                  setConfirmedOnSite(false);

                  onChange({
                    ...coordinates,
                    [name]: event.target.value,
                  });
                }}
              />
            </label>
          ))}
        </div>
      )}

      {error && (
        <p className="wh-ch-error" role="alert">
          {error}
        </p>
      )}

      <p className="wh-ch-hint" role="status">
        {locating ? "Waiting for GPS..." : preview
          ? "Preview only: enter independently measured coordinates or retry GPS to enable confirmation."
          : !selectedLocation ? "Enter valid installation coordinates to enable the checkbox."
          : !confirmedOnSite ? "Tick the checkbox to enable Confirm location."
          : "Ready to submit for independent admin verification."}
      </p>

      <label className="wh-ch-check">
        <input
          type="checkbox"
          checked={confirmedOnSite}
          disabled={disabled || Boolean(preview) || !selectedLocation}
          onChange={(event) => setConfirmedOnSite(event.target.checked)}
        />

        <span>
          I confirm these independently obtained coordinates represent the
          actual charger installation.
        </span>
      </label>

      <div className="wh-ch-actions">
        <button
          type="button"
          className="wh-ch-button"
          disabled={busy}
          onClick={onCancel}
        >
          Cancel
        </button>

        <button
          type="submit"
          className="wh-ch-button wh-ch-primary"
          disabled={
            disabled ||
            Boolean(preview) ||
            !selectedLocation ||
            !confirmedOnSite
          }
        >
          <MapPin size={18} />
          Confirm location
        </button>
      </div>
    </form>
  );
};

export default ChargerLocationPicker;
