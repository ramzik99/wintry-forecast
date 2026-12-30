import type { ExternalPluginConfig } from '@windy/interfaces';

const config: ExternalPluginConfig = {
  name: 'windy-plugin-frost-forecast',
  version: '0.2.0',
  icon: '❄️',
  title: 'Frost forecast',
  description: 'ECMWF surface temperature and 24-hour frost outlook.',
  author: 'Ramzi Kandah',
  repository: 'https://github.com/ramzik99/wintry-forecast/tree/frost-forecast',
  private: true,
  desktopUI: 'embedded',
  mobileUI: 'small',
  addToContextmenu: true,
  listenToSingleclick: true,
};

export default config;
