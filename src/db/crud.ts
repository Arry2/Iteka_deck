import "server-only";

import { and, eq, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { db, isMySql, type Db } from "./index";

/**
 * Dialect-portable write helpers.
 *
 * PostgreSQL supports `INSERT ... RETURNING`; MySQL and MariaDB do not. These
 * helpers expose one `RETURNING`-shaped API and translate it to
 * "write, then re-select by key" when running on MySQL.
 *
 * Every helper accepts an optional executor so it can run inside
 * `withTransaction`, and the update/delete helpers accept an extra `where`
 * clause — routes pass the tenant condition there so a row belonging to a
 * different organisation is simply "not found".
 */
type TableWithId = PgTable & { id: PgColumn };

/** Anything that can run queries: the pool or an open transaction. */
export type Executor = Db;

type MySqlWriteResult = { insertId: number; affectedRows?: number };

function writeResult(raw: unknown): MySqlWriteResult {
  const head = Array.isArray(raw) ? raw[0] : raw;
  return (head ?? {}) as MySqlWriteResult;
}

function byId(table: TableWithId, idValue: number, where?: SQL) {
  return where ? and(eq(table.id, idValue), where) : eq(table.id, idValue);
}

async function selectOne(exec: Executor, table: TableWithId, condition: SQL | undefined): Promise<unknown> {
  const rows = (await exec
    .select()
    .from(table as PgTable)
    .where(condition)
    .limit(1)) as unknown[];
  return rows[0];
}

/** Runs `fn` inside a database transaction (rolled back if it throws). */
export async function withTransaction<T>(fn: (tx: Executor) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => fn(tx as unknown as Executor));
}

export async function insertReturning<T extends TableWithId>(
  table: T,
  values: T["$inferInsert"],
  exec: Executor = db,
): Promise<T["$inferSelect"]> {
  if (!isMySql) {
    const rows = (await exec.insert(table).values(values).returning()) as unknown as T["$inferSelect"][];
    if (!rows[0]) throw new Error("Insert returned no row.");
    return rows[0];
  }
  const result = writeResult(await exec.insert(table).values(values));
  const row = await selectOne(exec, table, eq(table.id, result.insertId));
  if (!row) throw new Error("Insert succeeded but the row could not be read back.");
  return row as T["$inferSelect"];
}

export async function updateReturning<T extends TableWithId>(
  table: T,
  idValue: number,
  values: Partial<T["$inferInsert"]>,
  options: { where?: SQL; exec?: Executor } = {},
): Promise<T["$inferSelect"] | undefined> {
  const exec = options.exec ?? db;
  const condition = byId(table, idValue, options.where);
  if (!isMySql) {
    const rows = (await exec.update(table).set(values).where(condition).returning()) as unknown as T["$inferSelect"][];
    return rows[0];
  }
  await exec.update(table).set(values).where(condition);
  // Re-select with the same condition so a foreign row is never returned.
  return (await selectOne(exec, table, condition)) as T["$inferSelect"] | undefined;
}

export async function deleteReturning<T extends TableWithId>(
  table: T,
  idValue: number,
  options: { where?: SQL; exec?: Executor } = {},
): Promise<T["$inferSelect"] | undefined> {
  const exec = options.exec ?? db;
  const condition = byId(table, idValue, options.where);
  if (!isMySql) {
    const rows = (await exec.delete(table).where(condition).returning()) as unknown as T["$inferSelect"][];
    return rows[0];
  }
  const row = await selectOne(exec, table, condition);
  if (!row) return undefined;
  await exec.delete(table).where(condition);
  return row as T["$inferSelect"];
}

/** How many rows an update touched. */
export async function updateWhere<T extends PgTable>(
  table: T,
  values: Partial<T["$inferInsert"]>,
  where: SQL | undefined,
  exec: Executor = db,
): Promise<number> {
  if (!isMySql) {
    const rows = (await exec.update(table).set(values).where(where).returning()) as unknown as unknown[];
    return rows.length;
  }
  const result = writeResult(await exec.update(table).set(values).where(where));
  return result.affectedRows ?? 0;
}

/** How many rows a delete removed. */
export async function deleteWhere<T extends PgTable>(table: T, where: SQL | undefined, exec: Executor = db): Promise<number> {
  if (!isMySql) {
    const rows = (await exec.delete(table).where(where).returning()) as unknown as unknown[];
    return rows.length;
  }
  const result = writeResult(await exec.delete(table).where(where));
  return result.affectedRows ?? 0;
}

/**
 * Reads rows out of a raw `db.execute()` result.
 *
 * The two drivers return different shapes:
 *   - node-postgres  -> `{ rows: [...], rowCount, ... }`
 *   - mysql2         -> `[rows, fields]` or the rows array itself
 */
export function rowsOf<T = Record<string, unknown>>(result: unknown): T[] {
  if (result && typeof result === "object" && !Array.isArray(result)) {
    const rows = (result as { rows?: unknown }).rows;
    if (Array.isArray(rows)) return rows as T[];
    return [];
  }
  if (Array.isArray(result)) {
    const head = result[0];
    if (Array.isArray(head)) return head as T[];
    return result as T[];
  }
  return [];
}

/**
 * `YYYY-MM` bucket for a timestamp column.
 * PostgreSQL uses `to_char`; MySQL/MariaDB use `date_format`.
 */
export function monthExpr(column: SQLWrapper): SQL<string> {
  return isMySql
    ? sql<string>`date_format(${column}, '%Y-%m')`
    : sql<string>`to_char(${column}, 'YYYY-MM')`;
}
