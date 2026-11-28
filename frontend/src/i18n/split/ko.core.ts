// Core of the 'ko' dictionary (see scripts/i18n-split.ts). Without the build
// plugin (dev, tests) it is the whole dictionary; in the build it keeps only the keys
// of the code that runs before any lazyWithPreload component.
export { ko as dict } from '../messages/ko';
