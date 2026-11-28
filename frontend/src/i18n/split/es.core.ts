// Core of the 'es' dictionary (see scripts/i18n-split.ts). Without the build
// plugin (dev, tests) it is the whole dictionary; in the build it keeps only the keys
// of the code that runs before any lazyWithPreload component.
export { es as dict } from '../messages/es';
