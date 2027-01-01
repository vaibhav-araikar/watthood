import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { changeSide, compareEnergy, comparisonOptions, energyExamples } from "../../utils/chargerCompare.js";
import "./ChargerCompare.css";

const letters = ["A", "B"];
const rows = [
  ["distance", "Distance"],
  ["power", "Rated power"],
  ["plugs", "Connectors"],
  ["rate", "Electricity rate"],
];

export default function ChargerCompare({ listings, unit, onView }) {
  const options = comparisonOptions(listings, unit);
  const [pair, setPair] = useState(() => options.slice(0, 2).map(row => row.id));
  const [energy, setEnergy] = useState(10);
  const result = compareEnergy(options, pair, energy);
  if (!result) return <p role="status">These results changed. Start a new comparison.</p>;

  return <section className="wh-compare" aria-label="Charger comparison">
    {options.length > 2 && <div className="wh-compare-pickers">
      {letters.map((letter, i) => <label key={letter}>
        <span aria-hidden="true">{letter}</span>
        <select aria-label={"Charger " + letter} value={pair[i]} data-side={letter}
          onChange={event => setPair(changeSide(options, pair, i, event.target.value))}>
          {options.map((item, n) => <option key={item.id} value={item.id} disabled={item.id === pair[1-i]}>
            {n+1}. {item.city} · {item.power} · {item.rate} · {item.plugs} · {item.distance}
          </option>)}
        </select>
      </label>)}
    </div>}
    <div className="wh-compare-energy" role="group" aria-label="Sample energy in kWh">
      {energyExamples.map(value => <button key={value} type="button" data-kwh={value}
        aria-pressed={value === energy} onClick={() => setEnergy(value)}>{value} kWh</button>)}
    </div>
    <div className="wh-compare-totals" role="status" aria-atomic="true">
      <div className="wh-compare-pair">
        {result.sides.map((side, i) => <div className="wh-compare-total" key={letters[i]}
          data-lower={letters[i] === result.lower}>
          <strong><span>{letters[i]}</span> {side.city}</strong>
          <b>{result.totals[i]}</b>
        </div>)}
      </div>
      <p>{result.summary}</p>
    </div>
    <dl>
      {rows.map(([key, label]) => <div key={key}>
        <dt>{label}</dt>
        {result.sides.map((side, i) => <dd key={letters[i]}>
          <span className="wh-compare-sr">Charger {letters[i]} </span>{side[key]}
        </dd>)}
      </div>)}
    </dl>
    <p>Example using listed rates. Fees and actual energy use may change the total. Check the current rate and slots before booking.</p>
    <div className="wh-compare-pair">
      {letters.map((letter, i) => <button type="button" key={letter} data-view-side={letter}
        aria-label={"View " + letter + " · " + result.sides[i].city}
        onClick={event => onView(pair[i], event.currentTarget)}>
        View {letter} <ArrowRight aria-hidden="true" size={16}/>
      </button>)}
    </div>
  </section>;
}
