import { z } from "zod";
import { CITIES } from "../services/trips.ts";
import { BASES } from "../db/schema.ts";
import { checkPeriod, dateTimeWithZone, idParam, int, intField, pageQuery, periodQuery } from "./common.ts";

const id = intField(int());
const city = z.enum(CITIES);

export const tripParam = z.object({ trip_id: idParam() });

/** Las columnas por las que se ordena la lista. */
export const TRIP_SORTS = ["departed_at", "plate", "driver", "route", "client", "cargo", "weight_kg", "arrived_at", "distance_km"] as const;

export const tripListQuery = z
  .object({
    // 0 se ignora, como hoy.
    vehicle_id: id.optional(),
    driver_id: id.optional(),
    status: z.enum(["open", "closed"]).optional(),
    base: z.enum(BASES).optional(),
    // Placa, conductor, cliente o carga.
    q: z.string().trim().max(60).optional(),
    sort: z.enum(TRIP_SORTS).default("departed_at"),
    dir: z.enum(["asc", "desc"]).default("desc"),
    ...periodQuery,
    ...pageQuery,
  })
  .superRefine(checkPeriod);

export const tripCreate = z.strictObject({
  vehicle_id: id,
  driver_id: id,
  origin: city,
  destination: city,
  departed_at: dateTimeWithZone,
  start_km: intField(int().min(0)).nullable().default(null),
  client: z.string().max(120).default(""),
  cargo: z.string().max(120).default(""),
  weight_kg: intField(int().min(0)).default(0),
});

// Los campos de más se ignoran, como hoy.
export const tripClose = z.object({
  arrived_at: dateTimeWithZone,
  end_km: intField(int().min(0)),
});
