import axios from "axios";
import { decryptEnvelope, encryptRequest, initCrypto } from "./furnaceCrypto.js";

const BASE_URL = import.meta.env.PROD
  ? "https://abhiftm.com/v2/api"
  : import.meta.env.VITE_API_URL || "/api";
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
  if (!["get", "head", "options"].includes(method) &&
      path !== "/login" &&
      path !== "/easy-signup" &&
      path !== "/generate-excel" &&
      path !== "/generate-pdf") {
    config.headers = config.headers || {};
    config.headers["X-CSRF-Token"] = await getCsrfToken();
  }
  // The .NET API accepts JSON requests only as AES-GCM {iv, tag, ct} envelopes.
  // Keep multipart workbook uploads and binary downloads in their native format.
  // Login, easy-signup, generate-excel, and generate-pdf endpoints send plain JSON without encryption.
  if (method !== "get" && path !== "/login" && path !== "/easy-signup" && path !== "/generate-excel" && path !== "/generate-pdf" &&
      config.data !== undefined && config.data !== null &&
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
  const path = (response.config.url || "").split("?")[0];
  // Login, easy-signup, generate-excel, and generate-pdf endpoints return plain JSON without encryption
  if (path !== "/login" && path !== "/easy-signup" && path !== "/generate-excel" && path !== "/generate-pdf" && response.data?.iv && response.data?.tag && response.data?.ct) {
    response.data = await decryptEnvelope(response.data, await ensureCrypto());
  }
  if (response.data?.csrfToken) csrfToken = response.data.csrfToken;
  return response;
}

api.interceptors.response.use(async (response) => {
  const result = await decryptAxiosResponse(response);
  const path = (response.config.url || "").split("?")[0];
  if (path === "/login" || path === "/logout" || path === "/easy-signup") csrfToken = undefined;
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
      const basePath = import.meta.env.BASE_URL.replace(/\/+$/, "");
      const isWithinBasePath =
        basePath &&
        (window.location.pathname === basePath ||
          window.location.pathname.startsWith(`${basePath}/`));
      window.location.href = isWithinBasePath ? `${basePath}/` : "/";
    }
  }
  return Promise.reject(error);
});

// ML API client for failure prediction (no encryption)
const ML_API_URL = import.meta.env.PROD
  ? "https://abhiftm.com/ml-api/"
  : import.meta.env.VITE_ML_API_URL || "/ml-api/";
const mlApi = axios.create({ baseURL: ML_API_URL, timeout: 30000, withCredentials: true });

export default api;
export { mlApi };
