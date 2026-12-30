import { Link } from "react-router";
import { ArrowRight, Zap } from "lucide-react";
import FoundationAccountNav from "../components/account/FoundationAccountNav.jsx";
import "./DriverHome.css";

function Neighbourhood() {
  return <svg viewBox="0 0 460 295" className="wh-hood-art" aria-hidden="true" fill="none">
    <defs>
      <pattern id="hood-streets" width="116" height="92" patternTransform="rotate(-19)" patternUnits="userSpaceOnUse">
        <rect width="116" height="92" fill="#143626"/>
        <path d="M0 0H116V92H0Z" stroke="#24543a" strokeWidth="8"/>
        <path d="M66 0V92M0 51H66" stroke="#235038" strokeWidth="3"/>
        <rect x="10" y="11" width="46" height="31" rx="5" fill="#1c452f"/>
        <rect x="75" y="12" width="29" height="69" rx="5" fill="#193d29"/>
      </pattern>
    </defs>
    <rect width="460" height="295" rx="26" fill="url(#hood-streets)"/>
    <path d="M0 21Q95 34 105 0H0ZM288 295Q344 258 374 270T460 237V295Z" fill="#225253"/>
    <path d="M0 119 460 237M10 295 460 54M216 0 323 295" stroke="#325942" strokeWidth="12"/>
    <path d="m69 224 117-40-17-48 153-53" stroke="#071c11" strokeWidth="13" strokeLinejoin="round"/>
    <path d="m69 224 117-40-17-48 153-53" stroke="#38e88a" strokeWidth="6" strokeLinejoin="round"/>
    <circle cx="69" cy="224" r="31" fill="#92f5bc" opacity=".18"/>
    <circle cx="69" cy="224" r="11" fill="#38e88a" stroke="#fff" strokeWidth="4"/>
    <ellipse cx="322" cy="125" rx="49" ry="11" fill="#071c11" opacity=".45"/>
    <path d="M322 130C308 115 276 90 276 65a46 46 0 1 1 92 0c0 25-32 50-46 65Z" fill="#38e88a" stroke="#101b17" strokeWidth="4"/>
    <path d="M329 34 298 71H319L314 95 346 55H325Z" fill="#101b17"/>
    {[[80,74],[237,235],[405,176]].map(([x,y]) => <g key={x} transform={`translate(${x} ${y})`}>
      <circle r="17" fill="#101b17" stroke="#92f5bc" strokeWidth="2"/>
      <path d="M-4-9v5m8-5v5m-11 1h14M-6-3v3a6 6 0 0 0 12 0v-3M0 6v4" stroke="#92f5bc" strokeWidth="2"/>
    </g>)}
  </svg>;
}

export default function FoundationPage() {
  return <main className="wh-hood">
    <header><Zap aria-hidden="true" fill="currentColor" size={26}/>WattHood</header>
    <section className="wh-hood-hero">
      <div>
        <h1>Find a charger<br/><span>near you.</span></h1>
        <p>Compare plugs, charging speed and price per kWh. Check a time slot before you go.</p>
        <Link className="wh-hood-cta" to="/discover">Find nearby chargers <ArrowRight size={19} aria-hidden="true"/></Link>
      </div>
      <Neighbourhood/>
    </section>
    <FoundationAccountNav/>
    <footer>A product by Airnet</footer>
  </main>;
}
