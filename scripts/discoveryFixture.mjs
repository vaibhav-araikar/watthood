// Vite substitutes these modules in the disposable browser test build only.
// The real pages, hooks within those pages, and map component handle all state.
export const fixture = {
  "main.jsx": `
    import { createRoot } from "react-dom/client";
    import { MemoryRouter, Routes, Route } from "react-router";
    import FoundationPage from "./pages/FoundationPage.jsx";
    import DiscoveryPage from "./pages/discovery/DiscoveryPage.jsx";
    import BookingDetailsPage from "./pages/bookings/BookingDetailsPage.jsx";
    import "./styles/global.css";
    createRoot(document.getElementById("root")).render(
      <MemoryRouter initialEntries={[window.location.pathname]}>
        <Routes>
          <Route path="/" element={<FoundationPage/>}/>
          <Route path="/discover" element={<DiscoveryPage/>}/>
          <Route path="/bookings/:bookingId" element={<BookingDetailsPage/>}/>
        </Routes>
      </MemoryRouter>
    );
  `,
  "components/account/FoundationAccountNav.jsx": "export default function Account(){ return null; }",
  "hooks/useAuth.js": `export default function useAuth(){return {user:{id:'test-driver'}}}`,
  "utils/authStore.js": `
    const listing = {
      _id: "a".repeat(24), chargingType: "ac", connectorTypes: ["type2"],
      pricePerKWhPaise: 850, currency: "INR", powerKW: 7.4, city: "Mumbai",
      availabilityStatus: "available", approximateLocation: {latitude:19.01,longitude:72.88},
    };
    const lab = window.whLab = {calls:[], hold:"", status:"confirmed", released:0};
    Object.assign(lab, { gpsCount:0, mapCount:0, gpsMode:"ok" });
    Object.defineProperty(navigator, "geolocation", { configurable:true, value:{
      getCurrentPosition(success,failure) {
        lab.gpsCount++;
        const send=()=>success({coords:{latitude:19.01239,longitude:72.87987}});
        if(lab.gpsMode==="denied") failure({code:1});
        else if (lab.gpsMode==="waiting") lab.finishGPS=send;
        else send();
      }
    }});
    function reply(op, data, signal) {
      if (!signal || signal.aborted) throw Error();
      if (lab.hold !== op) return Promise.resolve(data);
      lab.hold = "";
      lab.held = {signal, release() { finish(data); lab.released++; }};
      let finish;
      // Deliberately settle a response even after a UI cancellation.
      return new Promise(resolve => { finish = resolve; });
    }
    export function discoveryRequest(op, args, signal) {
      lab.calls.push({op,args});
      if (op === "nearby") {
        if (lab.problem) throw Object.assign(Error(),{response:{status:lab.problem}});
        const items = [{...listing, distanceBandKm:2}];
        if (lab.more) items.push({...listing, _id:"c".repeat(24), powerKW:22, distanceBandKm:3, pricePerKWhPaise:600});
        return reply(op, lab.empty ? [] : items, signal);
      }
      if (op === "details" && args === listing._id) {
        return reply(op, {...listing, pricePerKWhPaise:lab.changed ? 851 : 850}, signal);
      }
      throw Error();
    }
    export function bookingRequest(op, id, signal) {
      lab.calls.push({op});
      if (id !== "b".repeat(24)) throw Error();
      const time = offset => new Date(Date.now()+offset).toISOString();
      if (op === "bookingDetails") return reply(op, {id,status:lab.status,startsAt:time(3600000),
        endsAt:time(7200000),revision:1,responseDeadline:time(1800000),pricePerKWhPaise:850}, signal);
      if (op === "location") return reply(op, {
        address:{addressLine1:"Example test gate",city:"Mumbai",state:"Maharashtra",postalCode:"400001",country:"India"},
        location:{type:"Point",coordinates:[72.88123,19.01432]},
      }, signal);
      throw Error();
    }
  `,
  "utils/googleMaps.js": `
    const point = (lat,lng) => ({lat:()=>lat,lng:()=>lng});
    const lab = () => window.whLab;
    class TestMap {
      constructor() {
        this.center = point(19,72);
        lab().markers = [];
        lab().pan = (lat,lng) => { this.center = point(lat,lng); };
      }
      addListener(type, fn) {
        if (type !== "click") throw Error();
        lab().pick = (lat,lng) => fn({latLng:point(lat,lng)});
        return {remove(){}};
      }
      setCenter(p) { this.center = point(p.lat,p.lng); }
      setZoom() {}
      panTo(p) { this.setCenter(p); }
      getCenter() { return this.center; }
    }
    class Marker {
      constructor(opts) { Object.assign(this,opts); lab().markers.push(this); }
      append() {}
      addListener(type, fn) { this.click = fn; return {remove(){}}; }
    }
    class PlaceAutocompleteElement {
      constructor() {
        const widget = document.createElement("div");
        lab().place = () => {
          const event = new Event("gmp-select");
          event.placePrediction = {toPlace:()=>({
            location:point(22,75), formattedAddress:"Older place",
            fetchFields:()=>new Promise(resolve=>{lab().resolvePlace=resolve;}),
          })};
          widget.dispatchEvent(event);
        };
        return widget;
      }
    }
    window.google = {maps:{importLibrary:async()=>({PlaceAutocompleteElement}),event:{clearInstanceListeners(){}}}};
    export async function loadGoogleMaps() {
      lab().mapCount++;
      if (lab().noMap) throw Error();
      return {Map:TestMap,AdvancedMarkerElement:Marker,PinElement:class {},mapId:"fixture"};
    }
  `,
};
