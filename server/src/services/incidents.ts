// Los incidentes: lo que se rompe o detiene a un vehículo, en la vía o en la base. Son
// eventos `incident` de trip_events. Uno mecánico espera una decisión: abrir una orden,
// sumarlo a una abierta o cerrarlo con una nota. Uno de vía solo demora y se cierra solo.

import { and, count, desc, eq, inArray, type SQL } from "drizzle-orm";
import { utcNow } from "../clock.ts";
import type { Db, Tx } from "../db/index.ts";
import {
  MECHANICAL_INCIDENT_KINDS,
  ROAD_INCIDENT_KINDS,
  trip_events,
  trips,
  users,
  vehicles,
  work_orders,
  type IncidentKind,
  type IncidentStatus,
} from "../db/schema.ts";
import { fail } from "../errors.ts";
import { fleetVehicleOr404, serviceView } from "./fleet.ts";
import { byUrgency, plansForVehicle } from "./maintenance.ts";
import type { TripEvent } from "./live.ts";
import { orderCode } from "./work-orders.ts";

// La lista muestra los más recientes; con el simulador encendido, los de vía se acumulan.
export const INCIDENT_LIST_LIMIT = 100;

export type IncidentCategory = "mechanical" | "road";

export function categoryOf(kind: IncidentKind | null): IncidentCategory {
  return (ROAD_INCIDENT_KINDS as readonly string[]).includes(kind ?? "") ? "road" : "mechanical";
}

/** `INC-0031`. */
export function incidentCode(id: number): string {
  return `INC-${String(id).padStart(4, "0")}`;
}

function selectIncidents(db: Db | Tx) {
  return db
    .select({
      event: trip_events,
      vehicle: {
        id: vehicles.id,
        plate: vehicles.plate,
        type: vehicles.type,
        make: vehicles.make,
        model: vehicles.model,
        year: vehicles.year,
        base: vehicles.base,
      },
      trip: { id: trips.id, origin: trips.origin, destination: trips.destination },
      order: {
        id: work_orders.id,
        number: work_orders.number,
        description: work_orders.description,
        status: work_orders.status,
        started_at: work_orders.started_at,
      },
      assignee_name: users.name,
    })
    .from(trip_events)
    .innerJoin(vehicles, eq(vehicles.id, trip_events.vehicle_id))
    .leftJoin(trips, eq(trips.id, trip_events.trip_id))
    .leftJoin(work_orders, eq(work_orders.id, trip_events.work_order_id))
    .leftJoin(users, eq(users.id, work_orders.assignee_id));
}

type IncidentRow = Awaited<ReturnType<ReturnType<typeof selectIncidents>["all"]>>[number];

export function incidentOut({ event, vehicle, trip, order, assignee_name: assigneeName }: IncidentRow) {
  const stoppedMs = event.cleared_at ? event.cleared_at.getTime() - event.occurred_at.getTime() : null;
  return {
    id: event.id,
    code: incidentCode(event.id),
    incident_kind: event.incident_kind,
    category: categoryOf(event.incident_kind),
    severity: event.severity,
    status: event.status,
    source: event.source,
    reported_by: event.reported_by,
    place: event.place,
    detail: event.detail,
    delay_minutes: event.delay_minutes,
    occurred_at: event.occurred_at.toISOString(),
    cleared_at: event.cleared_at?.toISOString() ?? null,
    // Cuánto estuvo detenido, de que ocurrió a que se despejó.
    stopped_minutes: stoppedMs === null ? null : Math.max(Math.round(stoppedMs / 60_000), 0),
    resolution: event.resolution,
    vehicle,
    trip: trip?.id ? trip : null,
    work_order: order?.id
      ? {
          id: order.id,
          code: orderCode(order.number as number),
          description: order.description as string,
          status: order.status,
          started_at: order.started_at?.toISOString() ?? null,
          assignee_name: assigneeName,
        }
      : null,
  };
}

export type IncidentOut = ReturnType<typeof incidentOut>;

const isIncident = eq(trip_events.kind, "incident");

/** Los incidentes, del más nuevo al más viejo, y cuántos hay en cada estado. */
export function listIncidents(db: Db, filters: { status?: IncidentStatus; category?: IncidentCategory }) {
  const conditions: (SQL | undefined)[] = [
    isIncident,
    filters.status ? eq(trip_events.status, filters.status) : undefined,
    filters.category
      ? inArray(trip_events.incident_kind, [...(filters.category === "road" ? ROAD_INCIDENT_KINDS : MECHANICAL_INCIDENT_KINDS)])
      : undefined,
  ];
  const items = selectIncidents(db)
    .where(and(...conditions))
    .orderBy(desc(trip_events.occurred_at), desc(trip_events.id))
    .limit(INCIDENT_LIST_LIMIT)
    .all()
    .map(incidentOut);
  const byStatus = db
    .select({ status: trip_events.status, n: count() })
    .from(trip_events)
    .where(isIncident)
    .groupBy(trip_events.status)
    .all();
  const counts = { all: 0, pending: 0, ordered: 0, closed: 0 };
  for (const row of byStatus) {
    if (row.status) counts[row.status] = row.n;
    counts.all += row.n;
  }
  return { items, counts };
}

/** Los incidentes de un viaje, en el orden en que ocurrieron. */
export function tripIncidents(db: Db | Tx, tripId: number): IncidentOut[] {
  return selectIncidents(db)
    .where(and(isIncident, eq(trip_events.trip_id, tripId)))
    .orderBy(trip_events.occurred_at, trip_events.id)
    .all()
    .map(incidentOut);
}

export function getIncidentOr404(db: Db | Tx, incidentId: number): TripEvent {
  const event = db.select().from(trip_events).where(eq(trip_events.id, incidentId)).get();
  if (!event || event.kind !== "incident") fail(404, "Incidente no encontrado");
  return event;
}

export function loadIncidentOut(db: Db | Tx, incidentId: number): IncidentOut {
  const row = selectIncidents(db).where(eq(trip_events.id, incidentId)).get();
  if (!row || row.event.kind !== "incident") fail(404, "Incidente no encontrado");
  return incidentOut(row);
}

/** El incidente con lo que hace falta para decidir: los planes del vehículo, sus órdenes abiertas y a quién llamar. */
export function incidentDetail(db: Db, incidentId: number, today: string) {
  const incident = loadIncidentOut(db, incidentId);
  const vehicle = fleetVehicleOr404(db, incident.vehicle.id, today);
  const services = plansForVehicle(db, vehicle.id)
    .map((plan) => serviceView(plan, vehicle.odometer_km, today))
    .sort(byUrgency);
  return {
    ...incident,
    services,
    open_orders: vehicle.open_orders,
    driver: vehicle.driver,
    vehicle_state: vehicle.state,
    odometer_km: vehicle.odometer_km,
  };
}

export type NewIncident = {
  vehicleId: number;
  tripId: number | null;
  incidentKind: IncidentKind;
  severity: NonNullable<TripEvent["severity"]>;
  place: string;
  detail: string;
  occurredAt: Date;
  source: NonNullable<TripEvent["source"]>;
  reportedBy: string;
};

export function insertIncident(tx: Tx, fields: NewIncident): TripEvent {
  if (fields.occurredAt.getTime() > utcNow().getTime() + 60_000) fail(422, "El incidente no puede ser en el futuro");
  return tx
    .insert(trip_events)
    .values({
      vehicle_id: fields.vehicleId,
      trip_id: fields.tripId,
      kind: "incident",
      occurred_at: fields.occurredAt,
      place: fields.place,
      detail: fields.detail,
      incident_kind: fields.incidentKind,
      severity: fields.severity,
      status: "pending",
      source: fields.source,
      reported_by: fields.reportedBy,
    })
    .returning()
    .get();
}

/** Marca la decisión. Solo un incidente pendiente se decide. */
export function requirePending(event: TripEvent): void {
  if (event.status !== "pending") fail(409, "El incidente ya tiene una decisión");
}

export function markOrdered(tx: Tx, event: TripEvent, workOrderId: number): void {
  tx.update(trip_events).set({ status: "ordered", work_order_id: workOrderId }).where(eq(trip_events.id, event.id)).run();
}

export function markClosed(tx: Tx, event: TripEvent, resolution: string): void {
  tx.update(trip_events)
    .set({ status: "closed", resolution, cleared_at: event.cleared_at ?? utcNow() })
    .where(eq(trip_events.id, event.id))
    .run();
}
