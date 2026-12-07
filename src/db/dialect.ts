/**
 * Dialect selection is driven purely by the `DATABASE_URL` scheme:
 *
 *   mysql://user:pass@host:3306/db   -> MySQL / MariaDB
 *   postgres://... or postgresql://  -> PostgreSQL
 */
const url = process.env.DATABASE_URL ?? "";

export const isMySql = /^mysql(2)?:\/\//i.test(url);
export const isPostgres = !isMySql;
export const dialect = isMySql ? ("mysql" as const) : ("postgres" as const);
