// The fork's install builds opt into the inbox. Keep upstream workspace builds available.
export const chatApp = typeof import.meta.env === "object" && import.meta.env["VITE_DORI_CHAT"] === "1";
export const mobileOrigin =
  typeof import.meta.env === "object" ? String(import.meta.env["VITE_DORI_ORIGIN"] ?? "") : "";
