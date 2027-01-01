import { createContext, useContext, useLayoutEffect, useState } from "react";

// Mounted only between the finder and the booking form, under the session key.
// A new tab, reload, account change or unrelated route starts with no return.
const SearchContext = createContext(null);
export const useSearchSession = () => useContext(SearchContext);

export default function SearchSession({ children }) {
  const [previous, setPrevious] = useState(null);
  useLayoutEffect(() => {
    const clear = () => setPrevious(null);
    window.addEventListener("pagehide", clear);
    return () => window.removeEventListener("pagehide", clear);
  }, []);
  return <SearchContext.Provider value={{ previous, setPrevious }}>
    {children}
  </SearchContext.Provider>;
}
