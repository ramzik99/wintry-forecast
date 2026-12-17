import type { ExternalPluginConfig } from '@windy/interfaces';

const config: ExternalPluginConfig = {
  name: 'windy-plugin-fog-forecast',
  version: '1.1.10',
  icon: '🌫️',
  title: 'Fog Forecast',
  description: 'Map shading and point forecasts using temperature, dew point and near-surface wind.',
  author: 'Ramzi Kandah',
  repository: 'https://github.com/ramzik99/wintry-forecast',
  desktopUI: 'embedded',
  mobileUI: 'small',
  addToContextmenu: true,
  listenToSingleclick: true,
};

export default config;
