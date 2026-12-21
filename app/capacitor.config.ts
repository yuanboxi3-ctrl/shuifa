import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.shuifatong.app',
  appName: '水法通',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#F4F8FB',
    allowMixedContent: true,
  },
};

export default config;
