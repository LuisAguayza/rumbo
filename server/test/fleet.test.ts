import { describe, expect } from "vitest";
import type { Db } from "../src/db/index.ts";
import { maintenance_records, odometer_readings, trip_events, work_orders } from "../src/db/schema.ts";
import { fleetState } from "../src/services/fleet.ts";
import { atEcuador, createPlan, depart, makeVehicle, test, type Vehicle } from "./helpers.ts";

const NONE = { stoppingIncident: false, orderInProgress: false, openTrip: false };

describe("fleetState: first match wins", () => {
  test("retired beats everything", () => {
    expect(fleetState("retired", { stoppingIncident: true, orderInProgress: true, openTrip: true })).toBe("retired");
  });
  test("out of service or a stopping incident is stopped", () => {
    expect(fleetState("out_of_service", NONE)).toBe("stopped");
    expect(fleetState("active", { ...NONE, stoppingIncident: true, orderInProgress: true })).toBe("stopped");
  });
  test("in shop or an order in progress is in the shop", () => {
    expect(fleetState("in_shop", NONE)).toBe("in_shop");
    expect(fleetState("active", { ...NONE, orderInProgress: true, openTrip: true })).toBe("in_shop");
  });
  test("an open trip is on route, otherwise operational", () => {
    expect(fleetState("active", { ...NONE, openTrip: true })).toBe("on_route");
    expect(fleetState("active", NONE)).toBe("operational");
  });
});

function addOrder(db: Db, vehicle: Vehicle, fields: Partial<typeof work_orders.$inferInsert> = {}) {
  return db
    .insert(work_orders)
    .values({ number: fields.number ?? 1, vehicle_id: vehicle.id, description: "Frenos", ...fields })
    .returning()
    .get();
}

function addIncident(db: Db, vehicle: Vehicle, fields: Partial<typeof trip_events.$inferInsert> = {}) {
  return db
    .insert(trip_events)
    .values({
      vehicle_id: vehicle.id,
      kind: "incident",
      place: "Base Cuenca",
      detail: "No arranca",
      incident_kind: "electrical",
      severity: "must_stop",
      status: "pending",
      source: "manager",
      ...fields,
    })
    .returning()
    .get();
}

test("the fleet comes worst first, with state, worst service and order", async ({ client, db, login, onDuty }) => {
  atEcuador("2026-12-03T10:00");
  login(undefined, { role: "fleet_manager" });
  const calm = makeVehicle(db, { plate: "AAA-0001" });
  const late = makeVehicle(db, { plate: "ZZZ-0009" });
  const shop = makeVehicle(db, { plate: "BBB-0002", status: "in_shop" });
  makeVehicle(db, { plate: "CCC-0003", status: "out_of_service" });
  makeVehicle(db, { plate: "DDD-0004", status: "retired" });
  const { vehicle: driving } = onDuty({ plate: "EEE-0005", cedula: "0102030405" });
  await depart(client, driving.id);
  // Frenos vencidos por 1.500 km en ZZZ; aceite al día en AAA.
  createPlan(db, late.id, { kind: "brakes", interval_km: 20_000, last_done_km: 78_500, last_done_on: "2026-10-01" });
  createPlan(db, calm.id, { kind: "oil", interval_km: 5_000, last_done_km: 99_000, last_done_on: "2026-11-01" });
  addOrder(db, shop, { status: "in_progress", started_at: new Date("2026-11-30T15:00:00Z") });

  const res = await client.get("/api/fleet");

  expect(res.status).toBe(200);
  const fleet = res.body.vehicles as { plate: string; state: string }[];
  expect(fleet.map((v) => [v.plate, v.state])).toEqual([
    ["CCC-0003", "stopped"],
    ["BBB-0002", "in_shop"],
    ["EEE-0005", "on_route"],
    ["ZZZ-0009", "operational"],
    ["AAA-0001", "operational"],
    ["DDD-0004", "retired"],
  ]);
  const zzz = res.body.vehicles[3];
  expect(zzz.worst_service).toMatchObject({ kind: "brakes", kind_label: "Frenos", status: "overdue", km_left: -1_500, km_used: 21_500 });
  expect(zzz.overdue_services).toEqual(["Frenos"]);
  expect(res.body.vehicles[1].work_order).toMatchObject({ code: "OT-0001", status: "in_progress" });
  expect(res.body.vehicles[2].trip).toMatchObject({ origin: "Cuenca", destination: "Guayaquil", driver_name: "Marco Pesántez" });
  expect(res.body.vehicles[2].driver).toMatchObject({ name: "Marco Pesántez" });
});

test("a pending incident that stops the vehicle makes it stopped; one that does not, does not", async ({ client, db, login }) => {
  login();
  const stopped = makeVehicle(db, { plate: "AAA-0001" });
  const fine = makeVehicle(db, { plate: "BBB-0002" });
  const closed = makeVehicle(db, { plate: "CCC-0003" });
  addIncident(db, stopped);
  addIncident(db, fine, { severity: "can_continue" });
  addIncident(db, closed, { status: "closed" });

  const fleet = (await client.get("/api/fleet")).body.vehicles as { plate: string; state: string; incident: unknown }[];

  const byPlate = Object.fromEntries(fleet.map((v) => [v.plate, v]));
  expect(byPlate["AAA-0001"]).toMatchObject({ state: "stopped", incident: { severity: "must_stop", detail: "No arranca" } });
  expect(byPlate["BBB-0002"]).toMatchObject({ state: "operational", incident: { severity: "can_continue" } });
  expect(byPlate["CCC-0003"]).toMatchObject({ state: "operational", incident: null });
});

test("the current order is the one in progress, else the oldest open one", async ({ client, db, login }) => {
  login();
  const vehicle = makeVehicle(db);
  addOrder(db, vehicle, { number: 1, opened_at: new Date("2026-11-01T12:00:00Z") });
  addOrder(db, vehicle, { number: 2, opened_at: new Date("2026-11-02T12:00:00Z") });
  addOrder(db, vehicle, { number: 3, status: "completed" });

  const [shown] = (await client.get("/api/fleet")).body.vehicles;

  expect(shown.work_order.code).toBe("OT-0001");
  expect(shown.open_orders.map((o: { code: string }) => o.code)).toEqual(["OT-0001", "OT-0002"]);
});

test("the fleet needs a session", async ({ client }) => {
  expect((await client.get("/api/fleet")).status).toBe(401);
});

describe("the vehicle overview", () => {
  test("plans worst first, a year of km and cost, and a timeline", async ({ client, db, login }) => {
    atEcuador("2026-12-03T10:00");
    login();
    const vehicle = makeVehicle(db, { odometer_km: 140_000 });
    createPlan(db, vehicle.id, { kind: "oil", interval_km: 5_000, last_done_km: 139_000, last_done_on: "2026-11-20" });
    createPlan(db, vehicle.id, { kind: "brakes", interval_km: 20_000, last_done_km: 118_000, last_done_on: "2026-06-01" });
    db.insert(odometer_readings)
      .values([
        { vehicle_id: vehicle.id, reading_km: 100_000, recorded_at: new Date("2025-11-01T15:00:00Z"), source: "initial" },
        { vehicle_id: vehicle.id, reading_km: 140_000, recorded_at: new Date("2026-12-01T15:00:00Z"), source: "manual" },
      ])
      .run();
    db.insert(maintenance_records)
      .values([
        { vehicle_id: vehicle.id, kind: "oil", performed_on: "2026-11-20", odometer_km: 139_000, shop: "Taller interno", cost_cents: 10_000 },
        { vehicle_id: vehicle.id, kind: "brakes", performed_on: "2025-06-01", odometer_km: 98_000, shop: "Frenos del Sur", cost_cents: 50_000 },
      ])
      .run();
    addIncident(db, vehicle, { occurred_at: new Date("2026-12-02T12:00:00Z") });

    const res = await client.get(`/api/fleet/${vehicle.id}`);

    expect(res.status).toBe(200);
    expect(res.body.services.map((s: { kind: string; status: string }) => [s.kind, s.status])).toEqual([
      ["brakes", "overdue"],
      ["oil", "ok"],
    ]);
    // De 100.000 km hace un año a 140.000; solo el servicio de este año cuenta.
    expect(res.body.year).toMatchObject({ km: 40_000, since_km: 100_000, cost_usd: "100.00", cost_per_km_usd: "0.003" });
    expect(res.body.timeline.map((item: { type: string }) => item.type)).toEqual(["incident", "record", "record"]);
    expect(res.body.vehicle.state).toBe("stopped");
  });

  test("an unknown vehicle is 404", async ({ client, login }) => {
    login();
    expect((await client.get("/api/fleet/999")).status).toBe(404);
  });

  test("a vehicle with no readings has no year", async ({ client, db, login }) => {
    login();
    const vehicle = makeVehicle(db);
    const res = await client.get(`/api/fleet/${vehicle.id}`);
    expect(res.body.year).toMatchObject({ km: 0, since_km: null, cost_per_km_usd: null });
  });
});
