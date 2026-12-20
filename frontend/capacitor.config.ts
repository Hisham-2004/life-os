import type { CapacitorConfig } from '@capacitor/cli'

// LIFE OS Android app. The UI is bundled inside the app; it talks to YOUR LIFE OS server,
// whose address the user enters on first launch (PC on the same Wi-Fi, or your online server).
const config: CapacitorConfig = {
  appId: 'com.hisham.lifeos',
  appName: 'LIFE OS',
  webDir: 'dist',
  server: {
    // http scheme + cleartext so the app can reach a PC on the home network (http://192.168.x.x:8000)
    // as well as an online HTTPS server.
    androidScheme: 'http',
    cleartext: true,
  },
  android: { allowMixedContent: true },
  plugins: {
    LocalNotifications: { smallIcon: 'ic_stat_lifeos', iconColor: '#22d3ee' },
    Keyboard: { resize: 'body' },
  },
}

export default config
