/**
 * In production the session cookie uses the `__Host-` prefix: browsers then
 * only accept it over HTTPS, for this exact host, on path "/" — so it can't be
 * planted by a sub-domain or sent over plain HTTP.
 */
export const SESSION_COOKIE =
  process.env.NODE_ENV === "production" ? "__Host-saledeck_session" : "saledeck_session";
export const ORG_COOKIE = "saledeck_org";
