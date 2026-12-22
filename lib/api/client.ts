import axios from "axios";

const SELECTED_CLIENT_KEY = "hookrelay.selectedClientId";

export const api = axios.create({
  baseURL: "/api/backend",
  headers: {
    Accept: "application/json",
  },
  timeout: 10_000,
});
api.interceptors.request.use((config) => {
  if (typeof window !== "undefined") {
    const explicitClientId = config.headers.get("X-HookRelay-Client");
    const clientId =
      typeof explicitClientId === "string"
        ? explicitClientId
        : window.localStorage.getItem(SELECTED_CLIENT_KEY);
    const validUuid =
      clientId &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(clientId);

    if (validUuid) {
      config.headers.set("X-HookRelay-Client", clientId);
    } else {
      config.headers.delete("X-HookRelay-Client");
    }
  }

  return config;
});
