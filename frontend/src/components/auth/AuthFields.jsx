import { useState } from "react";
import { Eye, EyeOff, Phone, ChevronDown, LoaderCircle, AlertCircle } from "lucide-react";
import { countries } from "../../utils/phone.js";
import "./AuthFields.css";

// Reusable authentication input
export const AuthInput = ({ label, name, type = "text", icon: Icon, ...props }) => {
  const [visible, setVisible] = useState(false);
  return <div className="wh-field">
    <label htmlFor={name}>{label}</label>
    <div className="wh-input-wrap">
      {Icon && <Icon className="wh-input-icon" size={18} aria-hidden="true" />}
      <input id={name} name={name} type={visible ? "text" : type} className={Icon ? "wh-has-icon" : ""} {...props} />
      {type === "password" && <button type="button" className="wh-eye" onClick={() => setVisible(v => !v)} aria-pressed={visible} aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`} disabled={props.disabled}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button>}
    </div>
  </div>;
};

// Country selection determines the dialing code automatically.
export const PhoneField = ({ country, setCountry, value, onChange, disabled }) => {
  const selected = countries.find(item => item.code === country);
  return <div className="wh-phone-grid"><div className="wh-field">
    <label htmlFor="wh-country">Country / region</label>
    <div className="wh-select-wrap"><select id="wh-country" value={country} onChange={e => setCountry(e.target.value)} disabled={disabled} autoComplete="country">
      {countries.map(item => <option key={item.code} value={item.code}>{item.name} ({item.dial})</option>)}
    </select><ChevronDown size={16} aria-hidden="true" /></div></div>
    <div className="wh-field"><label htmlFor="phone">Mobile number</label>
    <div className="wh-phone-wrap"><span className="wh-dial"><Phone size={16} aria-hidden="true" />{selected?.dial}</span><input id="phone" name="phone" type="tel" autoComplete="tel-national" inputMode="tel" placeholder="Enter mobile number" value={value} onChange={onChange} disabled={disabled} required /></div></div>
  </div>;
};
export const AuthError = ({ message }) => message ? <div className="wh-error" role="alert"><AlertCircle size={18} /> <span>{message}</span></div> : null;
export const AuthLoading = () => <div className="wh-loading" role="status"><LoaderCircle size={32} className="wh-spin" />Restoring your session...</div>;
