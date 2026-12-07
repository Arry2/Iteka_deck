import { sql } from "drizzle-orm";
import { db } from "@/db";
import { isMySql } from "@/db/dialect";
import { ensureSchema } from "@/db/bootstrap";
import { rowsOf } from "@/db/crud";
import { ensureSeeded } from "@/lib/seed";

export const dynamic = "force-dynamic";

/**
 * Liveness + readiness probe. It also bootstraps the database, so a fresh
 * deployment becomes usable simply by being polled.
 */
export async function GET() {
  const dialect = isMySql ? "mysql" : "postgres";
  try {
    const schema = await ensureSchema();
    await ensureSeeded();

    const result = await db.execute(
      isMySql
        ? sql`select count(*) as tables from information_schema.tables where table_schema = database()`
        : sql`select count(*) as tables from information_schema.tables where table_schema = current_schema()`,
    );
    const row = rowsOf<{ tables: number | string }>(result)[0];

    // Production keeps the public probe minimal; details are for local setups.
    if (process.env.NODE_ENV === "production") {
      return Response.json({ ok: true, schemaVersion: schema.schemaVersion });
    }
    return Response.json({
      ok: true,
      dialect,
      tables: Number(row?.tables ?? 0),
      bootstrap: {
        schemaVersion: schema.schemaVersion,
        databaseCreated: schema.databaseCreated,
        statementsRun: schema.statementsRun,
        skippedExisting: schema.skipped,
        durationMs: schema.durationMs,
      },
    });
  } catch (error) {
    console.error("[health]", error);
    return Response.json(
      {
        ok: false,
        dialect,
        // Details go to the server log; production responses stay generic.
        error:
          process.env.NODE_ENV === "production"
            ? "Database unavailable."
            : error instanceof Error
              ? error.message
              : String(error),
      },
      { status: 503 },
    );
  }
}
