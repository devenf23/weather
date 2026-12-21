
const config = {
 name: 'windy-plugin-aero-weathernext',
 version: '0.1.0',
 title: 'Aero · WeatherNext 3',
 icon: '🌤️',
 description: 'Explore Google WeatherNext 3 hourly forecasts, temperature and wind via Open-Meteo.',
 author: 'devenf23',
 repository: 'https://github.com/devenf23/weather',
 desktopUI: 'rhpane',
 desktopWidth: 400,
 mobileUI: 'small',
 routerPath: '/aero-weathernext/:lat?/:lon?',
 addToContextmenu: true,
 listenToSingleclick: true,
 private: true,
};
export default config;

