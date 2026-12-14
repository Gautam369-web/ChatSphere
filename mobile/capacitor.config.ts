import type { CapacitorConfig } from "@capacitor/cli";

const serverUrl =
  process.env.CAPACITOR_SERVER_URL?.trim() || "https://dosox.vercel.app";
const isCleartext = serverUrl.startsWith("http://");

const config: CapacitorConfig = {
  appId: "app.chatsphere.mobile",
  appName: "ChatSphere",
  webDir: "www",
  server: {
    url: serverUrl,
    cleartext: isCleartext,
    androidScheme: "https",
    errorPath: "index.html",
  },
  android: {
    allowMixedContent: isCleartext,
    backgroundColor: "#0b141a",
  },
};

export default config;
