// login-load-test.js
//
// Controlled load test of the local /auth/login (Docker/localhost:3000).
// Goal: confirm that the rate limiter and the DB connection pool
// withstand a realistic burst, WITHOUT crashing the backend or exhausting the pool
// (the problem you already had: see LoggingThrottlerGuard/EMAXCONNSESSION).
//
// Run: k6 run login-load-test.js
// Run with more VUs: k6 run --vus 100 --duration 30s login-load-test.js

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';

// Own counters to separate "blocked by the rate limiter" (expected,
// it is the correct behaviour) from "real server error" (not expected).
const rateLimited = new Counter('rate_limited_429');
const serverErrors = new Counter('server_errors_5xx');

export const options = {
  scenarios: {
    burst: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '10s', target: 20 },  // rampa suave
        { duration: '20s', target: 50 },  // sustentado
        { duration: '10s', target: 0 },   // rampa abaixo
      ],
    },
  },
  thresholds: {
    // The golden rule of this test: there can never be 500s. 429 is expected
    // and correct (the rate limiter doing its job); 500 means
    // that something underneath broke (e.g. connection pool exhausted again).
    server_errors_5xx: ['count==0'],
    http_req_duration: ['p(95)<2000'], // p95 below 2s even under load
  },
};

export default function () {
  const res = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ email: 'a@a.com', password: 'x' }),
    { headers: { 'Content-Type': 'application/json' } },
  );

  if (res.status === 429) rateLimited.add(1);
  if (res.status >= 500) serverErrors.add(1);

  check(res, {
    'status is 400 (invalid credentials) or 429 (rate limited)': (r) =>
      r.status === 400 || r.status === 429,
    'never returns 5xx': (r) => r.status < 500,
  });

  sleep(0.2); // mimics the Start-Sleep -Milliseconds 200 of your original script
}
