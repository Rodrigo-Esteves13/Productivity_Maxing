// Rate limits of the AuthController routes (requests per minute per IP, on top
// of the global limit). A single place to review all auth limits.
// The refresh and session limits are in dto/auth-limits.ts.

// Credentials: tight against brute force and mass email sending.
export const REGISTER_REQUESTS_PER_MINUTE = 3;
export const LOGIN_REQUESTS_PER_MINUTE = 5;
export const FORGOT_PASSWORD_REQUESTS_PER_MINUTE = 3;
export const RESET_PASSWORD_REQUESTS_PER_MINUTE = 5;
export const SET_PASSWORD_REQUESTS_PER_MINUTE = 5;

// Links sent by email (verification and "add password").
export const VERIFY_EMAIL_REQUESTS_PER_MINUTE = 10;
export const RESEND_VERIFICATION_REQUESTS_PER_MINUTE = 3;
export const PASSWORD_LINK_REQUESTS_PER_MINUTE = 5;

// 2FA: second login step and management (setup, confirm, disable).
export const TWO_FACTOR_LOGIN_REQUESTS_PER_MINUTE = 10;
export const TWO_FACTOR_MANAGE_REQUESTS_PER_MINUTE = 10;

// Create API keys (listing and revoking only have the global limit).
export const API_KEY_CREATE_REQUESTS_PER_MINUTE = 5;
