import axios from "axios";
import { decryptEnvelope, encryptRequest, initCrypto } from "./furnaceCrypto.js";

const BASE_URL = import.meta.env.VITE_API_URL || "/v2/api";
const api = axios.create({ baseURL: BASE_URL, timeout: 30000, withCredentials: true });

let cryptoReady;
let csrfToken;

export async function getCsrfToken() {
  if (!csrfToken) {
    const response = await api.get("/csrf");
    csrfToken = response.data.csrfToken;
  }
  if (!csrfToken) throw new Error("Unable to obtain a CSRF token");
  return csrfToken;
}
function ensureCrypto() {
  cryptoReady ||= initCrypto(
    import.meta.env.VITE_TRANSIT_KEY,
    import.meta.env.VITE_TRANSIT_OUT_KEY || import.meta.env.VITE_TRANSIT_KEY,
  );
  return cryptoReady;
}

api.interceptors.request.use(async (config) => {
  // Token is now sent via httpOnly cookie, no need to add to headers manually
  // The cookie is automatically sent with requests due to withCredentials: true

  const method = (config.method || "get").toLowerCase();
  const path = (config.url || "").split("?")[0];
  if (!["get", "head", "options"].includes(method) && path !== "/login") {
    config.headers = config.headers || {};
    config.headers["X-CSRF-Token"] = await getCsrfToken();
  }
  // The .NET API accepts JSON requests only as AES-GCM {iv, tag, ct} envelopes.
  // Keep multipart workbook uploads and binary downloads in their native format.
  if (method !== "get" && config.data !== undefined && config.data !== null &&
      typeof FormData !== "undefined" && !(config.data instanceof FormData) &&
      !(config.data instanceof Blob) && !(config.data instanceof ArrayBuffer)) {
    const cryptoState = await ensureCrypto();
    config.data = await encryptRequest(config.data, cryptoState);
    config.headers = config.headers || {};
    config.headers["Content-Type"] = "application/json";
  }
  return config;
});

async function decryptAxiosResponse(response) {
  if (response.config.responseType === "blob" || response.config.responseType === "arraybuffer") return response;
  if (response.data?.iv && response.data?.tag && response.data?.ct) {
    response.data = await decryptEnvelope(response.data, await ensureCrypto());
  }
  if (response.data?.csrfToken) csrfToken = response.data.csrfToken;
  return response;
}

api.interceptors.response.use(async (response) => {
  const result = await decryptAxiosResponse(response);
  const path = (response.config.url || "").split("?")[0];
  if (path === "/login" || path === "/logout") csrfToken = undefined;
  return result;
}, async (error) => {
  if (error.response) {
    try {
      error.response = await decryptAxiosResponse(error.response);
    } catch (decryptError) {
      console.error("Unable to decrypt API error response", decryptError);
    }
    if (error.response.status === 401) {
      csrfToken = undefined;
      window.location.href = "/";
    }
  }
  return Promise.reject(error);
});

// ML API client for failure prediction (no encryption)
const ML_API_URL = import.meta.env.VITE_ML_API_URL || "/ml-api/";
const mlApi = axios.create({ baseURL: ML_API_URL, timeout: 30000, withCredentials: true });
mlApi.interceptors.request.use(async (config) => {
  const method = (config.method || "get").toLowerCase();
  if (!["get", "head", "options"].includes(method)) {
    config.headers = config.headers || {};
    config.headers["X-CSRF-Token"] = await getCsrfToken();
  }
  return config;
});

export default api;
export { mlApi };
