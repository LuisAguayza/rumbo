import { and, gte, lt, lte, or, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { addDays, startOfLocalDay } from "../clock.ts";

// Los filtros `from` y `to` de las listas: días de Ecuador (`YYYY-MM-DD`), los dos
// incluidos. Sin ninguno de los dos, no filtran: devuelven `undefined`.

export type Period = { from?: string | undefined; to?: string | undefined };

/**
 * Una fecha-hora dentro del periodo. Desde las 00:00 de Ecuador de `from` hasta,
 * sin incluirlas, las 00:00 de Ecuador del día siguiente a `to`. Las fechas-hora se
 * guardan como texto ISO con `Z`, que compara bien como texto.
 */
export function instantIn(column: SQLiteColumn, { from, to }: Period): SQL | undefined {
  if (!from && !to) return undefined;
  return and(
    from ? gte(column, startOfLocalDay(from)) : undefined,
    to ? lt(column, startOfLocalDay(addDays(to, 1))) : undefined,
  );
}

/** Alguna de estas fechas-hora dentro del periodo. Una columna nula no cuenta. */
export function anyInstantIn(columns: SQLiteColumn[], period: Period): SQL | undefined {
  if (!period.from && !period.to) return undefined;
  return or(...columns.map((column) => instantIn(column, period)));
}

/** Una fecha sin hora (`YYYY-MM-DD`) dentro del periodo: se compara el texto tal cual. */
export function dayIn(column: SQLiteColumn, { from, to }: Period): SQL | undefined {
  if (!from && !to) return undefined;
  return and(from ? gte(column, from) : undefined, to ? lte(column, to) : undefined);
}
