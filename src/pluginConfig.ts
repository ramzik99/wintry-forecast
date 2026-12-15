import type { ExternalPluginConfig } from '@windy/interfaces';

const config: ExternalPluginConfig = {
  name: 'windy-plugin-frost-forecast',
  version: '0.1.1',
  icon: '❄️',
  title: 'Frost forecast',
  description: 'Estimated 5 cm temperature and frost outlook over short grass.',
  author: 'Ramzi Kandah',
  repository: 'https://github.com/ramzik99/wintry-forecast/tree/frost-forecast',
  private: true,
  desktopUI: 'embedded',
  mobileUI: 'small',
  addToContextmenu: true,
  listenToSingleclick: true,
};

export default config;
