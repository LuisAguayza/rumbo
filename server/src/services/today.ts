// «Hoy»: el estado de la flota y lo que hay que decidir, para el tablero. Todo sale de
// la flota ya deducida (services/fleet.ts): aquí solo se cuenta y se escoge.

import { and, count, eq, gte, inArray, isNotNull, isNull, lt, sum } from "drizzle-orm";
import { addDays, daysBetween, utcNow } from "../clock.ts";
import type { Db } from "../db/index.ts";
import {
  assignments,
  drivers,
  maintenance_records,
  MECHANICAL_INCIDENT_KINDS,
  trip_events,
  trips,
  vehicles,
  work_orders,
  type Role,
} from "../db/schema.ts";
import { fromCents } from "../money.ts";
import { fullName } from "./drivers.ts";
import { fleetVehicles, type FleetVehicle } from "./fleet.ts";
import { incidentCode } from "./incidents.ts";
import { byUrgency } from "./maintenance.ts";
import { orderCode } from "./work-orders.ts";

// Una licencia «por vencer» vence dentro de estos días.
export const LICENSE_SOON_DAYS = 30;
// Cuántos servicios atrasados lista «Hoy».
export const MOST_OVERDUE = 6;

const DAY_MS = 24 * 60 * 60 * 1000;
const SEVERITY_ORDER = { out_of_service: 0, must_stop: 1, can_continue: 2 } as const;

type VehicleRef = Pick<FleetVehicle, "id" | "plate" | "type" | "make" | "model">;

function ref(vehicle: FleetVehicle): VehicleRef {
  return { id: vehicle.id, plate: vehicle.plate, type: vehicle.type, make: vehicle.make, model: vehicle.model };
}

/** Lo que el mecánico también ve: los servicios más atrasados y lo que está en el taller. */
function shopView(fleet: FleetVehicle[]) {
  const overdue = fleet
    .filter((v) => v.state !== "retired")
    .flatMap((vehicle) => vehicle.services.map((service) => ({ vehicle, service })))
    .filter((item) => item.service.status === "overdue")
    .sort((a, b) => byUrgency(a.service, b.service));
  const now = utcNow().getTime();
  return {
    most_overdue: {
      total: overdue.length,
      items: overdue.slice(0, MOST_OVERDUE).map(({ vehicle, service }) => ({
        vehicle: ref(vehicle),
        service,
        work_order: vehicle.work_order,
      })),
    },
    // Un vehículo puede estar en taller sin orden (lo marcó el jefe de flota a mano).
    in_shop: fleet
      .filter((v) => v.state === "in_shop")
      .map((vehicle) => {
        const order = vehicle.work_order;
        const since = order ? new Date(order.started_at ?? order.opened_at).getTime() : null;
        return {
          vehicle: ref(vehicle),
          work_order: order,
          days: since === null ? null : Math.max(Math.floor((now - since) / DAY_MS), 0),
          overdue_services: vehicle.overdue_services,
        };
      })
      .sort((a, b) => (b.days ?? -1) - (a.days ?? -1)),
  };
}

/** El tablero de un rol. El mecánico ve solo el taller; los demás, todo. */
export function today(db: Db, day: string, role: Role) {
  const fleet = fleetVehicles(db, day);
  const shop = shopView(fleet);
  if (role === "mechanic") return shop;

  const working = fleet.filter((v) => v.state !== "retired");
  const byState = { stopped: 0, in_shop: 0, on_route: 0, operational: 0 };
  for (const v of working) byState[v.state as keyof typeof byState] += 1;

  const overduePlans = working.flatMap((v) => v.services.filter((s) => s.status === "overdue"));
  const kindCounts = new Map<string, number>();
  for (const plan of overduePlans) kindCounts.set(plan.kind_label, (kindCounts.get(plan.kind_label) ?? 0) + 1);

  return {
    fleet: { total: working.length, by_state: byState, available: byState.on_route + byState.operational },
    overdue: {
      plans: overduePlans.length,
      vehicles: working.filter((v) => v.overdue_services.length > 0).length,
      top_kinds: [...kindCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 3)
        .map(([label, n]) => ({ label, count: n })),
    },
    orders: openOrders(db),
    spend: spend(db, day),
    to_decide: {
      incidents: pendingIncidents(working),
      licenses: licenseProblems(db, day),
    },
    ...shop,
    on_route: working
      .filter((v) => v.trip)
      .map((vehicle) => ({ vehicle: ref(vehicle), trip: vehicle.trip, state: vehicle.state })),
  };
}

/** Los incidentes mecánicos pendientes, los que detienen primero, con el peor servicio del vehículo. */
function pendingIncidents(fleet: FleetVehicle[]) {
  return fleet
    .filter((v) => v.incident && (MECHANICAL_INCIDENT_KINDS as readonly string[]).includes(v.incident.incident_kind ?? ""))
    .map((vehicle) => {
      const incident = vehicle.incident as NonNullable<FleetVehicle["incident"]>;
      return { ...incident, code: incidentCode(incident.id), vehicle: ref(vehicle), worst_service: vehicle.worst_service };
    })
    .sort(
      (a, b) =>
        SEVERITY_ORDER[a.severity ?? "can_continue"] - SEVERITY_ORDER[b.severity ?? "can_continue"] ||
        b.occurred_at.localeCompare(a.occurred_at),
    );
}

/** Las órdenes abiertas o en curso: cuántas, cuántos días llevan en promedio y cuáles no tienen mecánico. */
export function openOrders(db: Db) {
  const rows = db
    .select({ id: work_orders.id, number: work_orders.number, opened_at: work_orders.opened_at, assignee_id: work_orders.assignee_id })
    .from(work_orders)
    .where(inArray(work_orders.status, ["open", "in_progress"]))
    .orderBy(work_orders.number)
    .all();
  const now = utcNow().getTime();
  const days = rows.map((row) => (now - row.opened_at.getTime()) / DAY_MS);
  return {
    open: rows.length,
    average_days: rows.length ? Math.round((days.reduce((a, b) => a + b, 0) / rows.length) * 10) / 10 : null,
    unassigned: rows.filter((row) => row.assignee_id === null).map((row) => ({ id: row.id, code: orderCode(row.number) })),
  };
}

/** Los conductores activos con la licencia vencida o por vencer, y el vehículo que tienen asignado. */
export function licenseProblems(db: Db, day: string) {
  return db
    .select({ driver: drivers, vehicle_id: vehicles.id, plate: vehicles.plate, type: vehicles.type })
    .from(drivers)
    .leftJoin(assignments, and(eq(assignments.driver_id, drivers.id), isNull(assignments.ends_on)))
    .leftJoin(vehicles, eq(vehicles.id, assignments.vehicle_id))
    .where(and(eq(drivers.active, true), lt(drivers.license_expires_on, addDays(day, LICENSE_SOON_DAYS + 1))))
    .orderBy(drivers.license_expires_on, drivers.id)
    .all()
    .map((row) => ({
      driver_id: row.driver.id,
      name: fullName(row.driver),
      license_type: row.driver.license_type,
      expires_on: row.driver.license_expires_on,
      days_left: daysBetween(day, row.driver.license_expires_on),
      vehicle: row.vehicle_id ? { id: row.vehicle_id, plate: row.plate as string, type: row.type } : null,
    }));
}

/**
 * Lo gastado en mantenimiento en el último mes completo y en el anterior: los servicios
 * registrados más las órdenes completadas sin plan (las que tienen plan ya están en
 * los servicios).
 */
export function spend(db: Db, day: string) {
  const last = shiftMonth(day.slice(0, 7), -1);
  const previous = shiftMonth(last, -1);
  return { month: last, usd: spendIn(db, last), previous_month: previous, previous_usd: spendIn(db, previous) };
}

function spendIn(db: Db, month: string): string {
  const start = `${month}-01`;
  const end = `${shiftMonth(month, 1)}-01`;
  // performed_on es YYYY-MM-DD: el texto ordena como la fecha.
  const records = db
    .select({ cents: sum(maintenance_records.cost_cents) })
    .from(maintenance_records)
    .where(and(gte(maintenance_records.performed_on, start), lt(maintenance_records.performed_on, end)))
    .get();
  // Las órdenes guardan UTC; el mes se corta a la medianoche de Ecuador (UTC−5).
  const orders = db
    .select({ labor: sum(work_orders.labor_cents), parts: sum(work_orders.parts_cents) })
    .from(work_orders)
    .where(
      and(
        eq(work_orders.status, "completed"),
        isNull(work_orders.plan_id),
        isNotNull(work_orders.completed_at),
        gte(work_orders.completed_at, new Date(`${start}T05:00:00.000Z`)),
        lt(work_orders.completed_at, new Date(`${end}T05:00:00.000Z`)),
      ),
    )
    .get();
  return fromCents(Number(records?.cents ?? 0) + Number(orders?.labor ?? 0) + Number(orders?.parts ?? 0));
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** Los números del menú: órdenes abiertas (las suyas, para un mecánico), incidentes por decidir, viajes en curso y licencias. */
export function navCounts(db: Db, day: string, user: { id: number; role: Role }) {
  const orders = db
    .select({ n: count() })
    .from(work_orders)
    .where(
      and(
        inArray(work_orders.status, ["open", "in_progress"]),
        user.role === "mechanic" ? eq(work_orders.assignee_id, user.id) : undefined,
      ),
    )
    .get();
  const incidents = db
    .select({ n: count() })
    .from(trip_events)
    .where(
      and(
        eq(trip_events.kind, "incident"),
        eq(trip_events.status, "pending"),
        inArray(trip_events.incident_kind, [...MECHANICAL_INCIDENT_KINDS]),
      ),
    )
    .get();
  const live = db.select({ n: count() }).from(trips).where(isNull(trips.arrived_at)).get();
  return {
    open_orders: orders?.n ?? 0,
    pending_incidents: incidents?.n ?? 0,
    live_trips: live?.n ?? 0,
    license_problems: licenseProblems(db, day).length,
  };
}
