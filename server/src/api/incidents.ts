import { eq } from "drizzle-orm";
import { Hono } from "hono";
import type { AppEnv } from "../app.ts";
import { FLEET_MANAGERS, requireRole, requireSession } from "../auth.ts";
import { localToday, utcNow } from "../clock.ts";
import type { Db } from "../db/index.ts";
import { work_orders } from "../db/schema.ts";
import { fail, validate } from "../errors.ts";
import { incidentCreate, incidentDecision, incidentListQuery, incidentParam } from "../schemas/incidents.ts";
import type { Broadcaster } from "../services/broadcast.ts";
import {
  getIncidentOr404,
  incidentDetail,
  insertIncident,
  listIncidents,
  loadIncidentOut,
  markClosed,
  markOrdered,
  requirePending,
} from "../services/incidents.ts";
import { eventView, loadLiveTrip, tripView } from "../services/live.ts";
import { openTripOf } from "../services/trips.ts";
import { getVehicleOr404 } from "../services/vehicles.ts";
import { createOrder } from "../services/work-orders.ts";

/**
 * Avisa a «En vivo», «Hoy» y «Incidentes»: el incidente cambió. Si es de un viaje en
 * curso, también el viaje, que lleva sus incidentes abiertos.
 */
function publish(db: Db, broadcaster: Broadcaster, incidentId: number, withEvent = false): void {
  const event = getIncidentOr404(db, incidentId);
  broadcaster.publish("incident", { id: incidentId, vehicle_id: event.vehicle_id });
  if (event.trip_id === null) return;
  const row = loadLiveTrip(db, event.trip_id);
  if (withEvent) broadcaster.publish("event", eventView(event, row.trip, row.plate));
  if (row.trip.arrived_at === null) broadcaster.publish("trip", tripView(db, row));
}

/** /api/incidents: los incidentes, reportarlos y decidir qué se hace con ellos. */
export function incidentRoutes(): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  routes.get("/", requireSession, validate({ query: incidentListQuery }), (c) =>
    c.json(listIncidents(c.var.db, c.req.valid("query"))),
  );

  routes.get("/:incident_id", requireSession, validate({ param: incidentParam }), (c) =>
    c.json(incidentDetail(c.var.db, c.req.valid("param").incident_id, localToday())),
  );

  // Reporta cualquiera: el jefe de flota, un mecánico o el administrador.
  routes.post("/", requireSession, validate({ json: incidentCreate }), (c) => {
    const { db, broadcaster } = c.var;
    const data = c.req.valid("json");
    const event = db.transaction((tx) => {
      const vehicle = getVehicleOr404(tx, data.vehicle_id);
      if (vehicle.status === "retired") fail(409, "El vehículo está dado de baja");
      return insertIncident(tx, {
        vehicleId: vehicle.id,
        // En un viaje en curso, el incidente es de ese viaje; si no, de la base.
        tripId: openTripOf(tx, vehicle.id)?.id ?? null,
        incidentKind: data.incident_kind,
        severity: data.severity,
        place: data.place || `Base ${vehicle.base}`,
        detail: data.detail,
        occurredAt: data.occurred_at ?? utcNow(),
        source: data.source,
        reportedBy: data.reported_by,
      });
    });
    publish(db, broadcaster, event.id, true);
    return c.json(loadIncidentOut(db, event.id), 201);
  });

  routes.post(
    "/:incident_id/decision",
    requireSession,
    requireRole(...FLEET_MANAGERS),
    validate({ param: incidentParam, json: incidentDecision }),
    (c) => {
      const { db, broadcaster } = c.var;
      const { incident_id: incidentId } = c.req.valid("param");
      const decision = c.req.valid("json");
      db.transaction((tx) => {
        const event = getIncidentOr404(tx, incidentId);
        requirePending(event);
        if (decision.action === "create_order") {
          const order = createOrder(tx, {
            vehicle_id: event.vehicle_id,
            plan_id: decision.plan_id,
            description: decision.description,
            // Si el vehículo tuvo que parar, la orden es urgente.
            priority: event.severity === "can_continue" ? "medium" : "high",
            assignee_id: decision.assignee_id,
          });
          markOrdered(tx, event, order.id);
        } else if (decision.action === "join_order") {
          const order = tx.select().from(work_orders).where(eq(work_orders.id, decision.work_order_id)).get();
          if (!order || order.vehicle_id !== event.vehicle_id || !["open", "in_progress"].includes(order.status)) {
            fail(422, "La orden no está abierta en este vehículo");
          }
          markOrdered(tx, event, order.id);
        } else {
          markClosed(tx, event, decision.resolution);
        }
      });
      publish(db, broadcaster, incidentId);
      return c.json(loadIncidentOut(db, incidentId));
    },
  );

  return routes;
}
