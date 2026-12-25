const useAiDomain = typeof window !== "undefined" && window.location.hostname === "hub.verdantflare.ai";

export const loginUrl = (!useAiDomain && import.meta.env?.VITE_LOGIN_URL) || "https://login.verdantflare.ai/sign-in";

export const wwwUrl = (!useAiDomain && import.meta.env?.VITE_WWW_URL) || "https://www.verdantflare.ai";

export const loginHomeUrl = new URL("/", loginUrl).toString();
export const apiBaseUrl = "https://api.verdantflare.ai/v1";
