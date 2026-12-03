import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // The Play Store package name; it cannot change after the first upload.
  appId: 'com.joaonogueira.wealth',
  appName: 'wealth',
  // Output of `vite build`.
  webDir: 'dist',
  plugins: {
    // Native HTTP: requests skip the WebView, so wealth-service needs no CORS.
    CapacitorHttp: { enabled: true },
    LocalNotifications: { smallIcon: 'ic_stat_wealth', iconColor: '#16181c' },
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
  },
};

export default config;
