import { useLayoutEffect, useState } from "react";
import { Link } from "react-router";
import { Check, PlugZap } from "lucide-react";
import { loadVehicles } from "../../utils/authStore.js";
import { CONNECTORS } from "../../utils/charger.js";
import { readVehiclePlugs } from "../../utils/vehiclePlugs.js";

function PlugGroup({ title, codes, selected, choose }) {
  if (!codes.length) return null;
  return <div className="wh-ev-group" role="group" aria-label={title}>
    <strong>{title}</strong>
    <div>{codes.map(code => <button type="button" key={code} data-plug={code}
      aria-pressed={selected === code} onClick={() => choose(code)}>
      {selected === code ? <Check size={16} aria-hidden="true"/> : <PlugZap size={16} aria-hidden="true"/>}
      {CONNECTORS[code]}
    </button>)}</div>
  </div>;
}

export default function VehiclePlugPicker({ selected, choose, dismiss }) {
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState({status:"loading"});
  useLayoutEffect(() => {
    const cancel = readVehiclePlugs(loadVehicles, setView);
    function hide() {
      if (document.hidden) {
        cancel();
        dismiss();
      }
    }
    document.addEventListener("visibilitychange", hide);
    hide();
    return () => {
      cancel();
      document.removeEventListener("visibilitychange", hide);
    };
  }, [attempt, dismiss]);

  if (view.status === "loading") return <p role="status">Loading your EV plugs…</p>;
  if (view.status !== "ready") return <div className="wh-ev-message">
    <p role="alert">{view.status === "timeout" ? "Loading took too long." : "Couldn’t load saved plugs."} You can still choose a connector in Filters.</p>
    <button type="button" className="wh-ev-retry" onClick={() => {
      setView({status:"loading"});
      setAttempt(n => n + 1);
    }}>Try again</button>
  </div>;
  const hasPlugs = view.primary.length + view.additional.length > 0;
  return <>
    {hasPlugs ? <>
      <p>Choose one plug to filter your search. The vehicle is checked again before booking.</p>
      <PlugGroup title="Default EV" codes={view.primary} selected={selected} choose={choose}/>
      <PlugGroup title={view.primary.length ? "Other saved plugs" : "Saved plugs"}
        codes={view.additional} selected={selected} choose={choose}/>
    </> : <p role="status">{view.empty ? "No saved EVs yet." : "No supported booking plug on file."} You can still search with Filters.</p>}
    <Link to="/account/vehicles">{view.empty ? "Add a vehicle" : "Manage vehicles"}</Link>
  </>;
}
