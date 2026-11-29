// capacitor.config.ts
import { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "pe.piwi.agent",
  appName: "POS PIWI",
  webDir: "dist/delivery-agentStore-frontend",
  server: {
    androidScheme: "https",
    iosScheme: "https",
  },
  plugins: {
    // iOS: el teclado achica el WebView (como una app nativa) en vez de empujar toda la página: el chat y la cabecera
    // del modal no se esconden al escribir. resizeOnFullScreen (solo Android) apagado: Android ya ajusta solo.
    Keyboard: {
      resize: "native",
      resizeOnFullScreen: false,
    },
    StatusBar: {
      style: "DARK",
      backgroundColor: "#398E3C",
    },
  },
};

export default config;
