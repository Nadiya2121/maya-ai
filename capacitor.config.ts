import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.maya.ai.assistant",
  appName: "Maya AI",
  webDir: "dist",
  server: {
    androidScheme: "https"
  }
};

export default config;
