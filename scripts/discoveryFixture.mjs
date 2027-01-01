import {bookingSessionFixture,samplePhoto} from './bookingSessionFixture.mjs';
import {chargingFixture} from './chargingFixture.mjs';
// Vite substitutes these modules in the disposable browser test build only.
// The real pages, hooks within those pages, and map component handle all state.
export const fixture = {
  "main.jsx": `
    import { createRoot } from "react-dom/client";
    import { MemoryRouter, Routes, Route, Outlet, useNavigate } from "react-router";
    import DriverChargingPage from "./pages/charging/DriverChargingPage.jsx";
    import HostChargingPage from "./pages/charging/HostChargingPage.jsx";
    import HostBookingsPage from "./pages/bookings/HostBookingsPage.jsx";
    import ChargerList from "./pages/chargers/ChargerList.jsx";
    import FoundationPage from "./pages/FoundationPage.jsx";
    import DriverBookingPage from "./pages/bookings/DriverBookingPage.jsx";
    import { useLayoutEffect, useState } from "react";
    import SearchSession from "./context/SearchSession.jsx";
    import DiscoveryPage from "./pages/discovery/DiscoveryPage.jsx";
    import MyBookingsPage from "./pages/bookings/MyBookingsPage.jsx";
    import BookingDetailsPage from "./pages/bookings/BookingDetailsPage.jsx";
    import "./styles/global.css";
    const fleet = ["approved","pending_review","approved"].map((status,index) => ({
      id: "abc"[index].repeat(24), status, name:["North bay","West bay","South bay"][index],
      address:{city:"Mumbai",state:"Maharashtra"},connectorTypes:["type2"],chargingType:"ac",
      powerKW:7.4, pricePerKWhPaise:850, availabilityStatus:index===2?"offline":"available"
    }));
    function FinderRoutes() {
      const navigate = useNavigate();
      const [generation, setGeneration] = useState(0);
      useLayoutEffect(() => {
        window.whLab.back = () => navigate(-1);
        window.whLab.changeSession = () => setGeneration(n => n + 1);
        return () => { delete window.whLab.back; delete window.whLab.changeSession; };
      }, [navigate]);
      return <SearchSession key={generation}><Outlet/></SearchSession>;
    }
    const app = createRoot(document.getElementById("root"));
    let sequence = 0;
    const open = path => app.render(
      <MemoryRouter key={++sequence} initialEntries={[path]}>
        <Routes>
          <Route path="/bookings/:bookingId/charging" element={<DriverChargingPage/>}/>
          <Route path="/host/bookings/:bookingId/charging" element={<HostChargingPage/>}/>
          <Route path="/host/bookings" element={<HostBookingsPage/>}/>
          <Route path="/account/chargers" element={<main className="wh-chargers-page">
            <ChargerList chargers={fleet} onOpen={(id)=>{window.whLab.opened=id;}}/>
          </main>}/>
          <Route path="/" element={<FoundationPage/>}/>
          <Route element={<FinderRoutes/>}>
            <Route path="/discover" element={<DiscoveryPage/>}/>
            <Route path="/book/:chargerId" element={<DriverBookingPage/>}/>
          </Route>
          <Route path="/bookings" element={<MyBookingsPage/>}/>
          <Route path="/bookings/:bookingId" element={<BookingDetailsPage/>}/>
        </Routes>
      </MemoryRouter>
    );
    window.whLab.switchPage = (role,path) => {
      if(!window.whLab.trip || !["driver","host"].includes(role))throw Error("Missing sample booking");
      window.whLab.role = role;
      open(path);
    };
    open(window.location.pathname+window.location.search);
  `,
  "pages/charging/BookingContact.jsx": "export default function NoLiveContact(){ return null; }",
  "components/account/FoundationAccountNav.jsx": "export default function Account(){ return null; }",
  "hooks/useAuth.js": `
    import { useSyncExternalStore } from "react";
    const listeners = new Set();
    let preferences = null;
    function subscribe(update) {
      listeners.add(update);
      return () => listeners.delete(update);
    }
    function snapshot() { return preferences; }
    function updateCharging(searchRadiusKm, distanceUnit) {
      preferences = {charging:{searchRadiusKm, distanceUnit}};
      for(const update of listeners) update();
    }
    export default function useAuth(){
    const accountPreferences = useSyncExternalStore(subscribe, snapshot);
    if(window.whLab.trip) {
      const host=window.whLab.role==='host';
      return {user:{id:host?'test-host':'test-driver',role:host?'verified_host':'driver'},isVerified:true,sessionGeneration:1};
    }
    if(window.location.pathname.endsWith('/charging')){
      const host=window.location.pathname.startsWith('/host/');
      return {user:{id:'sample',role:host?'verified_host':'driver'},isVerified:true,sessionGeneration:1};
    }
    if(window.location.pathname==='/host/bookings' && window.location.search!=='?denied'){
      return {user:{id:'test-host',role:'verified_host'},isVerified:true,sessionGeneration:1};
    }
    if (window.location.pathname.startsWith('/bookings')) {
      return {user:{id:'test-driver',role:'driver'},isVerified:true,sessionGeneration:1};
    }
    window.whLab.updateCharging = updateCharging;
    return {user:{id:'test-driver'}, accountPreferences};
  }`,
  "utils/authStore.js": `
    const stage = new URLSearchParams(window.location.search).get('stage')||'ready';
    const newTrip = (${bookingSessionFixture.toString()});
    const sampleSession = (${chargingFixture.toString()})(stage);
    export async function chargingRequest(op,args,signal){
      lab.calls.push({op});
      if(lab.trip)return reply(op,await lab.trip.charging(lab.role,op,args),signal);
      const role=window.location.pathname.startsWith('/host/')?'host':'driver';
      const answer=await sampleSession.api(role,op,args);
      if(op==='evidence' && lab.badPhoto) answer.digest='0'.repeat(64);
      return reply(op,answer,signal);
    }
    const listing = {
      _id: "a".repeat(24), chargingType: "ac", connectorTypes: ["type2"],
      pricePerKWhPaise: 850, currency: "INR", powerKW: 7.4, city: "Mumbai",
      availabilityStatus: "available", approximateLocation: {latitude:19.01,longitude:72.88},
    };
    const lab = window.whLab = {calls:[], hold:"", status:"confirmed", released:0};
    lab.photo = (${samplePhoto.toString()});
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
    const second = {...listing, _id:"c".repeat(24), powerKW:22, distanceBandKm:3, pricePerKWhPaise:600};
    const third = {...listing, _id:"f".repeat(24), city:"Navi Mumbai", chargingType:"dc", connectorTypes:["ccs2"],
      powerKW:60, distanceBandKm:5, pricePerKWhPaise:875};
    export function discoveryRequest(op, args, signal) {
      lab.calls.push({op,args});
      if (op === "nearby") {
        if (lab.problem) throw Object.assign(Error(),{response:{status:lab.problem}});
        const items = [{...listing, connectorTypes: lab.otherOnly ? ["other"] : listing.connectorTypes, distanceBandKm:2}];
        if (lab.more) items.push({...second});
        if (lab.third) items.push({...third});
        const matching = args.connector && !lab.wrongPlug ? items.filter(c => c.connectorTypes.includes(args.connector)) : items;
        return reply(op, lab.empty ? [] : matching, signal);
      }
      if (op === "details" && lab.more && args === second._id) {
        if (lab.removed) throw Object.assign(Error(),{response:{status:404}});
        return reply(op, {...second,pricePerKWhPaise:lab.changed ? 601 : 600}, signal);
      }
      if (op === "details" && lab.third && args === third._id) return reply(op, {...third}, signal);
      if (op === "details" && args === listing._id) {
        return reply(op, {...listing, connectorTypes:lab.otherOnly ? ["other"] : listing.connectorTypes, pricePerKWhPaise:lab.changed ? 851 : 850}, signal);
      }
      throw Error();
    }
    lab.vehicleReads = 0;
    export const loadVehicles = signal => {
      lab.vehicleReads++;
      if (lab.vehicleFailure) throw Error("Synthetic failure");
      const rows = lab.garage ?? [
        {id:"d".repeat(24),nickname:"Test vehicle",isDefault:true,connectorTypes:["type2"]},
        {id:"e".repeat(24),nickname:"Other vehicle",connectorTypes:["type1"]},
      ];
      return reply("vehicles", rows, signal);
    };
    const estimate = count => ({energyKWh:7.4*(count*30)/60,electricityPaise:Math.round(7.4*(count*30)/60*850),
      currency:"INR",totalPaise:null,platformFeePaise:null});
    const later = mins => new Date(Date.now()+mins*60000).toISOString();
    const hostRow = {id:"b".repeat(24),chargerId:listing._id,revision:3,connector:"type2",powerKW:7.4,
      status:"requested",startsAt:later(90),endsAt:later(120),responseDeadline:later(15),
      pricePerKWhPaise:850,currency:"INR",phone:"private-value",address:"private-value"};
    export function bookingRequest(op, id, signal) {
      lab.calls.push({op});
      if(lab.trip)return reply(op,lab.trip.booking(lab.role,op,id),signal);
      if(op==="history" && id.as==="driver"){
        if (id.limit!==20 || lab.failList) throw Error("driver history");
        const complete = {...hostRow,id:"c".repeat(24),status:"completed",startsAt:later(-120),endsAt:later(-60)};
        const rows = [{...hostRow,status:lab.status,revision:1},complete];
        const matches = rows.filter(row=>!id.status || row.status===id.status);
        return reply(op,{bookings:matches,nextCursor:null},signal);
      }
      if(op==="cancel"){
        if(id.id!==hostRow.id || id.revision!==1 || lab.conflict || lab.status!=="confirmed") {
          throw Object.assign(Error(),{response:{status:409}});
        }
        lab.status="cancelled";
        return reply(op,{id:id.id,revision:2,status:lab.status},signal);
      }
      if(op==="history"){
        if(id.as!=="host" || lab.failList) throw Error("history");
        const bookings=!id.status||id.status===hostRow.status?[{...hostRow}]:[];
        return reply(op,{bookings,nextCursor:null},signal);
      }
      if(op==="hostAction"){
        if(lab.conflict || id.id!==hostRow.id || id.revision!==hostRow.revision) {
          throw Object.assign(Error(),{response:{status:409}});
        }
        hostRow.status={accept:"confirmed",reject:"rejected",cancel:"cancelled"}[id.action];
        hostRow.revision++;
        return reply(op,{id:hostRow.id,status:hostRow.status,revision:hostRow.revision},signal);
      }
      if(op==="details" && id===listing._id) return reply(op,listing,signal);
      if(op==="availability" && id.id===listing._id && id.vehicleId==="d".repeat(24) && id.connector==="type2") {
        const slots = [0,1,3].map(i=>new Date(Date.parse(id.startsAt)+i*1800000).toISOString());
        return reply(op,{slots:lab.empty?[]:slots,slotMinutes:30,availabilityIsAdvisory:true,
          rate:{powerKW:7.4,pricePerKWhPaise:850},estimatePerSlot:estimate(1),bookingEnabled:lab.enableWrite===true},signal);
      }
      if(op==="create") {
        if(!lab.enableWrite) throw Error();
        (lab.attempts ||= []).push(id);
        if(lab.taken) throw Object.assign(Error(),{response:{status:409,data:{code:"SLOT_UNAVAILABLE"}}});
        if(lab.rejectRate) throw Object.assign(Error(),{response:{status:412}});
        if(!lab.saved) {lab.saved=JSON.stringify(id);throw Error("Missing response")}
        if(JSON.stringify(id)!==lab.saved) throw Error();
        if(lab.connectSession) {lab.trip=newTrip(id);lab.role="driver";}
        const count=(Date.parse(id.endsAt)-Date.parse(id.startsAt))/1800000;
        return reply(op,{id:"b".repeat(24),status:"requested",startsAt:id.startsAt,endsAt:id.endsAt,
          estimate:estimate(count),replayed:true},signal);
      }
      if (op==="bookingDetails" && id==="c".repeat(24)) {
        return reply(op,{...hostRow,id,status:"completed",startsAt:later(-120),endsAt:later(-60)},signal);
      }
      if (id !== "b".repeat(24)) throw Error();
      const time = offset => new Date(Date.now()+offset).toISOString();
      if (op === "bookingDetails") return reply(op, {...hostRow,id,status:lab.status,startsAt:time(3600000),
        endsAt:time(7200000),revision:lab.status==="cancelled"?2:1,responseDeadline:time(1800000),pricePerKWhPaise:850}, signal);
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
