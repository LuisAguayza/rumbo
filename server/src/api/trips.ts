import { and, asc, count, desc, eq, isNotNull, isNull, like, or, sql, type SQL } from "drizzle-orm";
import { Hono } from "hono";
import type { AppEnv } from "../app.ts";
import { FLEET_MANAGERS, requireRole, requireSession } from "../auth.ts";
import { instantIn } from "../db/period.ts";
import { drivers, trips, vehicles } from "../db/schema.ts";
import { validate } from "../errors.ts";
import { tripClose, tripCreate, tripListQuery, tripParam } from "../schemas/trips.ts";
import { getDriverOr404 } from "../services/drivers.ts";
import { tripIncidents } from "../services/incidents.ts";
import {
  CITIES,
  closeTrip,
  getTripOr404,
  loadTripOut,
  openTrip,
  selectTrips,
  tripOut,
} from "../services/trips.ts";
import { getVehicleOr404 } from "../services/vehicles.ts";

/** /api/trips: los viajes que se abren y cierran a mano. */
export function tripRoutes(): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();
  const fleetManager = [requireSession, requireRole(...FLEET_MANAGERS)] as const;

  routes.get("/cities", requireSession, (c) => c.json(CITIES));

  routes.get("/", requireSession, validate({ query: tripListQuery }), (c) => {
    const { db } = c.var;
    const query = c.req.valid("query");
    const needle = query.q ? `%${query.q}%` : undefined;
    // Todo menos el estado: las cuentas de las pestañas salen de aquí.
    const filters: (SQL | undefined)[] = [
      query.vehicle_id ? eq(trips.vehicle_id, query.vehicle_id) : undefined,
      query.driver_id ? eq(trips.driver_id, query.driver_id) : undefined,
      query.base ? eq(vehicles.base, query.base) : undefined,
      // Los viajes que salieron en el periodo.
      instantIn(trips.departed_at, query),
      needle
        ? or(
            like(vehicles.plate, needle),
            like(sql`${drivers.first_name} || ' ' || ${drivers.last_name}`, needle),
            like(trips.client, needle),
            like(trips.cargo, needle),
          )
        : undefined,
    ];
    const statusFilter =
      query.status === "open" ? isNull(trips.arrived_at) : query.status === "closed" ? isNotNull(trips.arrived_at) : undefined;
    const where = and(...filters, statusFilter);

    const tally = db
      .select({ open: sql<number>`count(*) filter (where ${trips.arrived_at} is null)`.mapWith(Number), all: count() })
      .from(trips)
      .innerJoin(vehicles, eq(vehicles.id, trips.vehicle_id))
      .innerJoin(drivers, eq(drivers.id, trips.driver_id))
      .where(and(...filters))
      .get() ?? { open: 0, all: 0 };
    const counts = { all: tally.all, open: tally.open, closed: tally.all - tally.open };
    const total = query.status === "open" ? counts.open : query.status === "closed" ? counts.closed : counts.all;

    const direction = query.dir === "asc" ? asc : desc;
    const SORTS: Record<typeof query.sort, SQL[]> = {
      departed_at: [direction(trips.departed_at)],
      plate: [direction(vehicles.plate)],
      driver: [direction(drivers.first_name), direction(drivers.last_name)],
      route: [direction(trips.origin), direction(trips.destination)],
      client: [direction(trips.client)],
      cargo: [direction(trips.cargo)],
      weight_kg: [direction(trips.weight_kg)],
      arrived_at: [direction(trips.arrived_at)],
      distance_km: [direction(sql`${trips.end_km} - ${trips.start_km}`)],
    };
    const rows = selectTrips(db)
      .where(where)
      .orderBy(...SORTS[query.sort], desc(trips.departed_at), desc(trips.id))
      .limit(query.page_size)
      .offset((query.page - 1) * query.page_size)
      .all();
    return c.json({ items: rows.map(tripOut), total, page: query.page, page_size: query.page_size, counts });
  });

  // El viaje con su vehículo y sus incidentes: el panel de «Viajes».
  routes.get("/:trip_id", requireSession, validate({ param: tripParam }), (c) => {
    const { db } = c.var;
    const tripId = c.req.valid("param").trip_id;
    const trip = getTripOr404(db, tripId);
    const vehicle = db
      .select({ make: vehicles.make, model: vehicles.model, type: vehicles.type, base: vehicles.base })
      .from(vehicles)
      .where(eq(vehicles.id, trip.vehicle_id))
      .get();
    return c.json({ ...loadTripOut(db, tripId), vehicle, incidents: tripIncidents(db, tripId) });
  });

  routes.post("/", ...fleetManager, validate({ json: tripCreate }), (c) => {
    const data = c.req.valid("json");
    const out = c.var.db.transaction((tx) => {
      // Primero el vehículo, después el conductor.
      const vehicle = getVehicleOr404(tx, data.vehicle_id);
      const driver = getDriverOr404(tx, data.driver_id);
      const trip = openTrip(tx, vehicle, driver, {
        origin: data.origin,
        destination: data.destination,
        departedAt: data.departed_at,
        startKm: data.start_km,
        client: data.client,
        cargo: data.cargo,
        weightKg: data.weight_kg,
      });
      return loadTripOut(tx, trip.id);
    });
    return c.json(out, 201);
  });

  routes.post("/:trip_id/close", ...fleetManager, validate({ param: tripParam, json: tripClose }), (c) => {
    const { db, broadcaster } = c.var;
    const { trip_id: tripId } = c.req.valid("param");
    const data = c.req.valid("json");
    const out = db.transaction((tx) => {
      const trip = getTripOr404(tx, tripId);
      closeTrip(tx, trip, data.arrived_at, data.end_km);
      return loadTripOut(tx, tripId);
    });
    // Como la llegada del GPS: «En vivo» lo quita sin recargar (plan §8.18).
    broadcaster.publish("closed", { id: tripId });
    return c.json(out);
  });

  return routes;
}
