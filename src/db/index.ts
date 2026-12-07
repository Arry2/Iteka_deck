import { drizzle as drizzleMySql } from "drizzle-orm/mysql2";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import mysql from "mysql2/promise";
import { Pool as PgPool } from "pg";
import { isMySql } from "./dialect";
import { dbTlsOptions, stripSslParams } from "./tls";
import * as mysqlSchema from "./schema.mysql";
import * as pgSchema from "./schema.pg";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

/** The application always talks to this interface. */
export type Db = NodePgDatabase<typeof pgSchema>;

const globalForDb = globalThis as typeof globalThis & {
  __saledeckDb?: Db;
  __saledeckPool?: PgPool | mysql.Pool;
};

if (!globalForDb.__saledeckDb) {
  if (isMySql) {
    // `timezone: "Z"` keeps DATETIME values round-tripping as UTC, matching
    // PostgreSQL's `timestamptz` behaviour.
    const mysqlPool = mysql.createPool({
      uri: databaseUrl,
      timezone: "Z",
      connectionLimit: Number(process.env.DATABASE_POOL_MAX) || (process.env.VERCEL ? 3 : 8),
      waitForConnections: true,
      ssl: dbTlsOptions(),
    });
    // Make CURRENT_TIMESTAMP column defaults UTC too (otherwise MySQL uses the
    // server's local time zone and created_at drifts by the UTC offset).
    mysqlPool.pool.on("connection", (connection) => {
      connection.query("SET time_zone = '+00:00'");
    });
    globalForDb.__saledeckPool = mysqlPool;
    globalForDb.__saledeckDb = drizzleMySql(mysqlPool, {
      schema: mysqlSchema,
      mode: "default",
    }) as unknown as Db;
  } else {
    // DATABASE_SSL decides TLS (URL ssl params are stripped, see db/tls.ts).
    // Serverless hosts run many small instances, so keep each pool small.
    const poolMax = Number(process.env.DATABASE_POOL_MAX) || (process.env.VERCEL ? 3 : 10);
    const pgPool = new PgPool({
      connectionString: stripSslParams(databaseUrl),
      ssl: dbTlsOptions(),
      max: poolMax,
      idleTimeoutMillis: process.env.VERCEL ? 5_000 : 10_000,
    });
    globalForDb.__saledeckPool = pgPool;
    globalForDb.__saledeckDb = drizzlePg(pgPool, { schema: pgSchema });
  }
}

export const db = globalForDb.__saledeckDb;
export const pool = globalForDb.__saledeckPool;
export { isMySql };
export type { mysqlSchema, pgSchema };
