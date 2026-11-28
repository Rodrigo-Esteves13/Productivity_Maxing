import { defineConfig, type Plugin } from 'vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { i18nSplitPlugin } from './scripts/i18n-split.ts';

// Cold zones (admin, auth, legal, landing, settings, footer): rarely
// visited and almost only forms/text. Kept out of the React Compiler because
// the memo code it generates weighed 50-85% (gzip) more per chunk with no
// noticeable gain. The rest of the app (Dashboard, Tasks, Focus, Schedule,
// Notebook, Social, Ctrl+K, shared UI, contexts, hooks) is compiled.
const COMPILER_COLD_PAGES = [
  'AdminUserProfile', 'Agent', 'Appeals', 'Changelog', 'Developer', 'DmcaPolicy', 'Eula',
  'FeedbackAdmin', 'ForgotPassword', 'FriendCodeRequestsAdmin', 'Home', 'Login', 'LoginTwoFactor',
  'NotFound', 'PrivacyPolicy', 'Profile', 'Register', 'ResetPassword', 'Security', 'TaskTypes',
  'TermsOfService', 'Users', 'VerifyEmail',
];
const COMPILER_COLD_COMPONENT_DIRS = [
  'AccountBlocked', 'Accessibility', 'Agent', 'Appeals', 'Auth', 'Developer', 'ErrorBoundary',
  'Feedback', 'Footer', 'Home', 'Legal', 'Maintenance', 'Priorities', 'Security', 'TaskTypes', 'Users',
];

// React Compiler (through Babel, only on files with components/hooks):
// memoizes components and values by itself, so lists and pages do not
// re-render without need. Components that break the rules
// of React are skipped by the compiler (they stay as before).
const reactCompiler = reactCompilerPreset();
reactCompiler.rolldown.filter = {
  ...reactCompiler.rolldown.filter,
  id: {
    exclude: [
      new RegExp(`[\\\\/]src[\\\\/]pages[\\\\/](${COMPILER_COLD_PAGES.join('|')})\\.tsx$`),
      new RegExp(`[\\\\/]src[\\\\/]components[\\\\/](${COMPILER_COLD_COMPONENT_DIRS.join('|')})[\\\\/]`),
      // Profile is only settings, but the Avatar appears in the Navbar and the friend lists.
      /[\\/]src[\\/]components[\\/]Profile[\\/](?!Avatar\.tsx$)/,
      /[\\/]src[\\/]pwa[\\/]/,
      // Dashboard analytics cards/charts (leaves, lazy): the compiled
      // page already memoizes them, they do not re-render when filtering the table.
      // TaskCard is a list row and stays compiled.
      /[\\/]src[\\/]components[\\/]Dashboard[\\/](?!TaskCard\.tsx$)\w+(Card|Chart)\.tsx$/,
    ],
  },
};

// API URL for the service worker (public/push-sw.js does not go through Vite and
// does not see import.meta.env). Written at build time to push-sw-config.js, imported
// by sw.js before push-sw.js: the "Tomei" button of the medication
// notifications POSTs here. Same value and fallback as src/api/apiBaseUrl.ts.
const PUSH_SW_CONFIG_FILE = 'push-sw-config.js';
const DEV_API_URL = 'http://localhost:3000';
function pushSwConfig(): Plugin {
  let apiBaseUrl = DEV_API_URL;
  return {
    name: 'pmaxing-push-sw-config',
    apply: 'build',
    configResolved(config) {
      apiBaseUrl = String(config.env.VITE_API_URL || DEV_API_URL).replace(/\/$/, '');
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: PUSH_SW_CONFIG_FILE,
        // JSON.stringify: the value goes in as a JS string, never as code.
        source: `self.PMAXING_API_BASE_URL = ${JSON.stringify(apiBaseUrl)};\n`,
      });
    },
  };
}

export default defineConfig({
  // i18nSplitPlugin: each language split into core + rest (F-43, build only).
  plugins: [i18nSplitPlugin(), react(), babel({ presets: [reactCompiler] }), tailwindcss(), pushSwConfig(), VitePWA({
    // 'autoUpdate' -> the SW swaps version by itself on the next load,
    // without the user having to accept a "new version available" prompt.
    // Combined with registerSW.ts (which forces skipWaiting), guarantees that
    // nobody is stuck on an old build after a deploy.
    registerType: 'autoUpdate',
    // Registers the SW by hand in main.tsx through virtual:pwa-register, so we have
    // control over the timing and can show an "update
    // applied" UI if we ever want to.
    injectRegister: false,
    manifest: {
      name: 'Productivity Maxing',
      short_name: 'PMaxing',
      description: 'Gestão de tarefas académicas e produtividade pessoal.',
      theme_color: '#0d0920',
      // violet-500 (brand accent)
      background_color: '#0d0920',
      // neutral-950 (dark background of the theme)
      display: 'standalone',
      start_url: '/',
      scope: '/',
      icons: [{
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png'
      }, {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png'
      }, {
        src: '/icons/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable'
      }],
      // Long press (or right click) on the installed app icon. The URLs
      // must match the routes: /tasks?new=1 opens the create form
      // (see NEW_TASK_PARAM in useTasksPage.ts).
      shortcuts: [{
        name: 'New task',
        url: '/tasks?new=1',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }]
      }, {
        name: 'Today',
        url: '/dashboard',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }]
      }, {
        name: 'Schedule',
        url: '/schedule',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }]
      }, {
        name: 'Focus',
        url: '/focus',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }]
      }]
    },
    workbox: {
      // A config primeiro: o push-sw.js le self.PMAXING_API_BASE_URL.
      importScripts: [PUSH_SW_CONFIG_FILE, 'push-sw.js'],
      // Only build JS/CSS/fonts/icons go into the precache (immutable,
      // hashed names). NEVER HTML here: index.html is always
      // requested from the network to pick up new deploys (see the
      // navigation rule in runtimeCaching: network first, cache only offline).
      globPatterns: ['**/*.{js,css,woff2,png,svg,ico}'],
      navigateFallback: null,
      runtimeCaching: [
      // Any API call (separate domain in production,
      // api.pmaxing.pt) is NEVER cached: user data,
      // session, CSRF. NetworkOnly = always passes through the SW without touching
      // any cache.
      {
        urlPattern: ({
          url
        }) => url.pathname.startsWith('/auth/') || url.pathname.startsWith('/agent/') || url.hostname === 'api.pmaxing.pt' || url.hostname === 'localhost',
        handler: 'NetworkOnly'
      },
      // Navigations of the app itself (opening/reloading a page): network
      // FIRST, to always get the index.html of a new deploy. Only
      // without network does it serve the last saved copy, so the installed PWA
      // opens offline (with OfflineBanner) instead of the browser
      // error page (F-10). No networkTimeoutSeconds on purpose: a slow
      // network still goes to the network. All routes are saved under the same
      // key ('/'), because Netlify serves the same index.html for all of them
      // (_redirects) and so any route opens offline. App HTML only
      // (no user data): the API is on another domain and /auth/ is
      // caught earlier by the NetworkOnly rule above.
      {
        // Inline on purpose: this function is copied into sw.js, it
        // cannot use constants from this file. /privacy and /terms are their own
        // static HTML (_redirects), not the app index.html.
        urlPattern: ({
          request,
          url,
          sameOrigin
        }) => sameOrigin && request.mode === 'navigate' && !/^\/(privacy|terms)(\/|$)/.test(url.pathname),
        handler: 'NetworkFirst',
        options: {
          cacheName: 'pmaxing-app-shell',
          cacheableResponse: {
            statuses: [200]
          },
          expiration: {
            maxEntries: 1
          },
          plugins: [{
            cacheKeyWillBeUsed: async () => '/'
          }]
        }
      },
      // Static icons/images served by Netlify: can be
      // aggressively cache-first, they rarely change.
      {
        urlPattern: ({
          request,
          url
        }) => request.destination === 'image' && url.pathname.startsWith('/icons/'),
        handler: 'CacheFirst',
        options: {
          cacheName: 'pmaxing-icons',
          expiration: {
            maxEntries: 20,
            maxAgeSeconds: 60 * 60 * 24 * 30 // 30 days
          }
        }
      }],
      // Cleans up caches of previous builds automatically.
      cleanupOutdatedCaches: true
    },
    devOptions: {
      // Do not enable the SW in `npm run dev`: we only want this tested
      // in build/preview, so as not to debug cache in HMR.
      enabled: false
    }
  })],
  build: {
    chunkSizeWarningLimit: 1500,
    // 'hidden': generates the .map files normally (useful to deobfuscate a
    // stack trace that lands in ErrorBoundary/telemetry), but does NOT inject the
    // `//# sourceMappingURL=` comment in the served JS: a visitor
    // opening DevTools does not see your original source code, only the minified
    // bundle. The .map files stay in the build output (dist/assets/*.map);
    // they are not published automatically just by existing, but confirm
    // that Netlify is not serving them publicly (they should not be
    // referenced by anything, so nobody finds them by mistake, but
   
    // a Disallow: /**/*.map in robots.txt is worth it if you want to reinforce).
    sourcemap: 'hidden',
    // Vendor in its own chunks (F-44): they rarely change, so the browser
    // cache survives deploys that only touch the app code.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'vendor-router', test: /[\\/]node_modules[\\/](react-router|react-router-dom|@remix-run)[\\/]/ },
            { name: 'vendor-axios', test: /[\\/]node_modules[\\/]axios[\\/]/ },
            { name: 'vendor-recharts', test: /[\\/]node_modules[\\/](recharts|d3-[^\\/]+|victory-vendor|internmap)[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    host: true,
    watch: {
      usePolling: true,
      interval: 300
    }
  }
});
