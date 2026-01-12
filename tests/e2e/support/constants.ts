export const PORT = 3100;
export const BASE_URL = `http://localhost:${PORT}`;
export const MAILPIT_URL = process.env.E2E_MAILPIT_URL ?? "http://localhost:8025";

/** Every user the browser tests create; distinct from the integration fixtures. */
export const E2E_EMAIL_DOMAIN = "e2e.certifyhub.test";

/** Stands in for the header the production reverse proxy sets. */
export const CLIENT_IP_HEADER = "x-real-ip";
