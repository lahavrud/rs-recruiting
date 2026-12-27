import axios from "axios";

import { getToken, removeToken, setToken } from "@/utils/token";

/**
 * Axios instance configured for the backend API.
 *
 * In development, Vite proxies /auth and /api to the backend,
 * so we use an empty baseURL (relative paths).
 * In production, set VITE_API_BASE_URL to the backend origin.
 */
const BASE_URL = import.meta.env.DEV ? "" : import.meta.env.VITE_API_BASE_URL || "";

const api = axios.create({
  baseURL: BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

// Request interceptor: attach JWT token
api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let isRefreshing = false;
let refreshQueue: Array<(token: string) => void> = [];

function drainQueue(newToken: string) {
  refreshQueue.forEach((resolve) => resolve(newToken));
  refreshQueue = [];
}

function clearSession() {
  removeToken();
  if (window.location.pathname !== "/login") {
    window.location.href = "/login";
  }
}

/** Where an admin without MFA must go; the guards route there too. */
export const MFA_SETUP_PATH = "/admin/mfa-setup";

/** Where an admin lands after setting up or passing the code step: the jobs home. */
export const ADMIN_HOME_PATH = "/admin";

// 401s that are an answer about what the user typed (a code, or the current
// password on a password change), not an expired session: refreshing and
// retrying would bounce the user to /login mid-step, or resend the same wrong
// password and spend the endpoint's rate limit twice.
const CREDENTIAL_ERRORS = new Set([
  "invalid_mfa_code",
  "mfa_challenge_expired",
  "current_password_incorrect",
]);

// Response interceptor: on 401, attempt token refresh before giving up
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const detail = axios.isAxiosError(error) ? error.response?.data?.detail : undefined;
    // Backstop for the route guards: the API refuses admin calls until MFA is
    // set up (403 mfa_enrollment_required), wherever the call came from.
    if (
      error.response?.status === 403 &&
      detail === "mfa_enrollment_required" &&
      window.location.pathname !== MFA_SETUP_PATH
    ) {
      window.location.href = MFA_SETUP_PATH;
      return Promise.reject(error);
    }
    if (
      !axios.isAxiosError(error) ||
      error.response?.status !== 401 ||
      CREDENTIAL_ERRORS.has(detail) ||
      originalRequest._retry ||
      originalRequest.url?.includes("/auth/refresh") ||
      originalRequest.url?.includes("/auth/login") ||
      originalRequest.url?.includes("/auth/logout")
    ) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    if (isRefreshing) {
      return new Promise((resolve) => {
        refreshQueue.push((token: string) => {
          originalRequest.headers.Authorization = `Bearer ${token}`;
          resolve(api(originalRequest));
        });
      });
    }

    isRefreshing = true;

    try {
      // Refresh token is an HttpOnly cookie — browser sends it automatically.
      const response = await axios.post(`${BASE_URL}/auth/refresh`, null, {
        withCredentials: true,
      });
      const { access_token } = response.data;
      setToken(access_token);
      drainQueue(access_token);
      originalRequest.headers.Authorization = `Bearer ${access_token}`;
      return api(originalRequest);
    } catch {
      clearSession();
      return Promise.reject(error);
    } finally {
      isRefreshing = false;
    }
  },
);

export default api;
