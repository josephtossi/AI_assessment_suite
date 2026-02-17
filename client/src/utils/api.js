const API_BASE_URL = import.meta.env.VITE_API_URL || "";

async function request(path, options = {}, token) {
  let res;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {})
      }
    });
  } catch (error) {
    throw new Error(
      `Cannot reach backend API. Start server on port 5000 (or set VITE_API_URL). Details: ${error.message}`
    );
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed: ${res.status}`);
  }
  return data;
}

export const api = {
  baseUrl: API_BASE_URL,
  register: (payload) => request("/auth/register", { method: "POST", body: JSON.stringify(payload) }),
  login: (payload) => request("/auth/login", { method: "POST", body: JSON.stringify(payload) }),
  sso: (payload) => request("/auth/sso", { method: "POST", body: JSON.stringify(payload) }),
  me: (token) => request("/auth/me", {}, token),
  listBooks: (token, params = {}) => {
    const query = new URLSearchParams(params).toString();
    return request(`/books${query ? `?${query}` : ""}`, {}, token);
  },
  createBook: (token, payload) => request("/books", { method: "POST", body: JSON.stringify(payload) }, token),
  updateBook: (token, id, payload) =>
    request(`/books/${id}`, { method: "PUT", body: JSON.stringify(payload) }, token),
  updateBookStatus: (token, id, status) =>
    request(`/books/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }, token),
  deleteBook: (token, id) => request(`/books/${id}`, { method: "DELETE" }, token),
  bookRecommendations: (token, id) => request(`/books/${id}/recommendations`, {}, token),
  listMedia: (token, params = {}) => {
    const query = new URLSearchParams(params).toString();
    return request(`/media${query ? `?${query}` : ""}`, {}, token);
  },
  createMedia: (token, payload) => request("/media", { method: "POST", body: JSON.stringify(payload) }, token),
  updateMedia: (token, id, payload) =>
    request(`/media/${id}`, { method: "PUT", body: JSON.stringify(payload) }, token),
  updateMediaStatus: (token, id, status) =>
    request(`/media/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }, token),
  deleteMedia: (token, id) => request(`/media/${id}`, { method: "DELETE" }, token),
  mediaInsights: (token) => request("/media/ai/insights", {}, token),
  sharedWithMe: (token) => request("/media/shared-with-me", {}, token),
  listShares: (token) => request("/media/shares", {}, token),
  addShare: (token, viewerEmail) =>
    request("/media/shares", { method: "POST", body: JSON.stringify({ viewerEmail }) }, token),
  removeShare: (token, viewerId) => request(`/media/shares/${viewerId}`, { method: "DELETE" }, token)
};
