import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { palette as c } from './demo';

const icons = {
  pin: 'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0 M14.5 10a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0',
  bolt: 'M14 2 4 14h7l-1 8 10-12h-7z',
  time: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3 2',
  plug: 'M8 3v5m8-5v5M5 8h14M6 8v3a6 6 0 0 0 12 0V8M12 17v4',
  next: 'm9 5 7 7-7 7',
  back: 'M20 12H4m7-7-7 7 7 7',
  check: 'm5 12 5 5 9-10',
  lock: 'M6 10h12a1 1 0 0 1 1 1v9H5v-9a1 1 0 0 1 1-1M8 10V7a4 4 0 1 1 8 0v3m-4 4v2',
  explore: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M16 8l-2.5 5.5L8 16l2.5-5.5z',
  bookings: 'M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1M8 3v4m8-4v4M4 10h16m-11 5 2 2 4-4',
  host: 'M3 11 12 3l9 8M5 10v11h14V10m-6 0-3 5h4l-2 3',
} as const;
export function Icon({ name, size = 21, color = c.green }: {
  name: keyof typeof icons; size?: number; color?: string;
}) {
  return <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path d={icons[name]} fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>;
}

export function Mark() {
  return <Svg width={31} height={28} viewBox="0 0 34 30">
    <Path fill={c.green} d="M0 4h7l4 14 5-14h6l-8 22H7z M21 14l4 4 3-14h6l-6 22h-7l-3-6z"/>
  </Svg>;
}

// A plug, a charging cable and a compact EV. All shapes are local vector paths.
export function DriveArt() {
  return <Svg width="100%" height={124} viewBox="0 0 320 144">
    <Circle cx={206} cy={74} r={69} fill="#1F4634"/>
    <Circle cx={206} cy={74} r={54} fill="#26573E"/>
    <Path fill="#153526" d="M0 120V98h12V65h23v28h16V44h18v14h12v17h22V35h18v25h25v-9h25v30h64V63h24V41h17v41h11V66h14v35h19v19z"/>
    <Path d="M6 122H314M60 129h195" stroke="#3A624E" strokeWidth={2} strokeLinecap="round"/>
    <Rect x={19} y={31} width={40} height={90} rx={8} fill="#C3F6D8"/>
    <Rect x={25} y={39} width={28} height={32} rx={5} fill="#123126"/>
    <Path d="M42 43 31 57h7l-2 10 11-14h-7z" fill={c.green}/>
    <Path d="M30 84h18m-18 5h18M17 120h45" stroke="#417E5C" strokeWidth={3} strokeLinecap="round"/>
    <Path d="M59 52c32 0-9 59 29 59h14" stroke={c.green} fill="none" strokeWidth={4}/>
    <Path d="m88 100 5-25 29-5 32-29q8-6 24-6h34q14 0 24 10l28 26 28 9q10 4 10 15v15H86z" fill={c.green}/>
    <Path d="m136 70 25-24q4-4 17-4h12v28zm61-28h16q9 0 18 9l20 19h-54z" fill="#0B2019"/>
    <Path d="m174 44-23 24h12l21-24zm38 2-11 13v9h5l14-18z" fill="#254F40"/>
    <Path d="M89 99q83-9 210-1l3 12H86z" fill="#20AA68"/>
    <Path d="M194 74v26m-24-20h10m51 0h10" stroke="#18794D" strokeWidth={3} strokeLinecap="round"/>
    <Path d="m275 82 17 4 5 7h-14z" fill="#EDFFF2"/>
    <Path d="M94 80h12v7H92z" fill="#FFB393"/>
    {[128,259].map(x=><G key={x}>
      <Circle cx={x} cy={106} r={21} fill="#0A1711"/>
      <Circle cx={x} cy={106} r={13} fill="#8DB8A0"/>
      <Circle cx={x} cy={106} r={8} fill="#2B503C"/>
      <Circle cx={x} cy={106} r={3} fill="#CDFFE3"/>
    </G>)}
  </Svg>;
}
