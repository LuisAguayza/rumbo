import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import type { Db } from "../src/db/index.ts";
import { trip_events, users, work_orders } from "../src/db/schema.ts";
import { createPlan, depart, DEVICE_HEADERS, makeVehicle, test, type Client, type Vehicle } from "./helpers.ts";

const REPORT = {
  incident_kind: "overheating",
  severity: "must_stop",
  place: "Bajada a Molleturo",
  detail: "Olor a quemado y pedal largo",
  source: "driver",
  reported_by: "Oswaldo Uyaguari",
};

function report(client: Client, vehicle: Vehicle, fields: Record<string, unknown> = {}) {
  return client.post("/api/incidents", { vehicle_id: vehicle.id, ...REPORT, ...fields });
}

function row(db: Db, id: number) {
  return db.select().from(trip_events).where(eq(trip_events.id, id)).get();
}

function addOrder(db: Db, vehicle: Vehicle, fields: Partial<typeof work_orders.$inferInsert> = {}) {
  return db.insert(work_orders).values({ number: 7, vehicle_id: vehicle.id, description: "Frenos", ...fields }).returning().get();
}

describe("reporting", () => {
  test("on a trip, the incident belongs to the trip", async ({ client, db, login, onDuty }) => {
    login(undefined, { role: "fleet_manager" });
    const { vehicle } = onDuty();
    const trip = (await depart(client, vehicle.id)).body;

    const res = await report(client, vehicle);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      code: `INC-${String(res.body.id).padStart(4, "0")}`,
      incident_kind: "overheating",
      category: "mechanical",
      severity: "must_stop",
      status: "pending",
      source: "driver",
      reported_by: "Oswaldo Uyaguari",
      place: "Bajada a Molleturo",
      vehicle: { id: vehicle.id, plate: "ABC-1234" },
      trip: { id: trip.id, origin: "Cuenca", destination: "Guayaquil" },
      work_order: null,
    });
    expect(row(db, res.body.id)?.trip_id).toBe(trip.id);
  });

  test("at the base, it has no trip and the place defaults to the base", async ({ client, login, db }) => {
    login(undefined, { role: "mechanic" });
    const vehicle = makeVehicle(db, { base: "Guayaquil" });

    const res = await report(client, vehicle, { place: "", incident_kind: "electrical", severity: "can_continue", source: "mechanic" });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ trip: null, place: "Base Guayaquil", category: "mechanical" });
  });

  test("a stopping incident makes the vehicle stopped in the fleet", async ({ client, db, login }) => {
    login();
    const vehicle = makeVehicle(db);
    await report(client, vehicle);

    const [shown] = (await client.get("/api/fleet")).body.vehicles;

    expect(shown.state).toBe("stopped");
  });

  test("refuses a retired vehicle, no signal, an empty detail and the future", async ({ client, db, login }) => {
    login();
    const retired = makeVehicle(db, { plate: "OLD-0001", status: "retired" });
    const vehicle = makeVehicle(db);

    expect((await report(client, retired)).status).toBe(409);
    expect((await report(client, vehicle, { incident_kind: "no_signal" })).status).toBe(422);
    expect((await report(client, vehicle, { detail: " " })).status).toBe(422);
    expect((await report(client, vehicle, { source: "gps" })).status).toBe(422);
    expect((await report(client, vehicle, { occurred_at: "2099-01-01T00:00:00-05:00" })).status).toBe(422);
    expect((await client.post("/api/incidents", { ...REPORT, vehicle_id: 999 })).status).toBe(404);
  });

  test("needs a session", async ({ client, db }) => {
    expect((await report(client, makeVehicle(db))).status).toBe(401);
  });

  test("publishes the incident", async ({ client, db, login, broadcaster }) => {
    login();
    const vehicle = makeVehicle(db);
    const subscription = broadcaster.subscribe();

    const res = await report(client, vehicle);

    expect(await subscription.next(0)).toBe(
      `event: incident\ndata: {"id":${res.body.id},"vehicle_id":${vehicle.id}}\n\n`,
    );
    subscription.close();
  });
});

describe("the list", () => {
  test("newest first, filtered by status and category, with counts", async ({ client, login, onDuty }) => {
    login();
    const { vehicle } = onDuty();
    const trip = (await depart(client, vehicle.id)).body;
    const road = (
      await client.post(
        "/api/telemetry/events",
        { trip_id: trip.id, kind: "incident", detail: "Derrumbe", incident_kind: "road_blocked" },
        { headers: DEVICE_HEADERS },
      )
    ).body;
    const mechanical = (await report(client, vehicle)).body;

    const all = (await client.get("/api/incidents")).body;
    expect(all.items.map((i: { id: number }) => i.id)).toEqual([mechanical.id, road.id]);
    expect(all.counts).toEqual({ all: 2, pending: 2, ordered: 0, closed: 0 });

    const roadOnly = (await client.get("/api/incidents?category=road")).body;
    expect(roadOnly.items.map((i: { id: number }) => i.id)).toEqual([road.id]);
    expect(roadOnly.counts.all).toBe(2);

    const closed = (await client.get("/api/incidents?status=closed")).body;
    expect(closed.items).toEqual([]);
  });

  test("other trip events are not incidents", async ({ client, login, onDuty }) => {
    login();
    const { vehicle } = onDuty();
    const trip = (await depart(client, vehicle.id)).body;

    const res = await client.get("/api/incidents");

    expect(res.body.items).toEqual([]);
    expect((await client.get(`/api/incidents/${trip.id}`)).status).toBe(404);
  });
});

describe("the detail", () => {
  test("brings the plans worst first, the open orders and the driver", async ({ client, db, login, onDuty }) => {
    login();
    const { vehicle } = onDuty();
    createPlan(db, vehicle.id, { kind: "oil", interval_km: 10_000, last_done_km: 119_000, last_done_on: "2026-11-20" });
    createPlan(db, vehicle.id, { kind: "brakes", interval_km: 20_000, last_done_km: 99_000, last_done_on: "2026-06-01" });
    const order = addOrder(db, vehicle);
    const incident = (await report(client, vehicle)).body;

    const res = await client.get(`/api/incidents/${incident.id}`);

    expect(res.status).toBe(200);
    expect(res.body.services.map((s: { kind: string }) => s.kind)).toEqual(["brakes", "oil"]);
    expect(res.body.open_orders).toEqual([expect.objectContaining({ id: order.id, code: "OT-0007" })]);
    expect(res.body.driver).toMatchObject({ name: "Marco Pesántez" });
    expect(res.body.vehicle_state).toBe("stopped");
  });
});

describe("deciding", () => {
  test("creating an order: high priority when it had to stop", async ({ client, db, login }) => {
    login(undefined, { role: "fleet_manager" });
    const vehicle = makeVehicle(db);
    const plan = createPlan(db, vehicle.id, { kind: "brakes" });
    const incident = (await report(client, vehicle)).body;

    const res = await client.post(`/api/incidents/${incident.id}/decision`, {
      action: "create_order",
      description: "Frenos sobrecalentados: revisar pastillas y discos",
      plan_id: plan.id,
    });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "ordered", work_order: { code: "OT-0001", status: "open" } });
    const order = db.select().from(work_orders).get();
    expect(order).toMatchObject({ vehicle_id: vehicle.id, priority: "high", plan_id: plan.id });
    // Ya no lo detiene: la decisión está tomada.
    const [shown] = (await client.get("/api/fleet")).body.vehicles;
    expect(shown.state).toBe("operational");
  });

  test("an incident that lets it go on gives a medium priority order", async ({ client, db, login }) => {
    login(undefined, { role: "fleet_manager" });
    const vehicle = makeVehicle(db);
    const incident = (await report(client, vehicle, { severity: "can_continue" })).body;

    await client.post(`/api/incidents/${incident.id}/decision`, { action: "create_order", description: "Stop derecho" });

    expect(db.select().from(work_orders).get()?.priority).toBe("medium");
  });

  test("joining an open order of the same vehicle", async ({ client, db, login }) => {
    login(undefined, { role: "fleet_manager" });
    const vehicle = makeVehicle(db);
    const other = makeVehicle(db, { plate: "XYZ-9876" });
    const order = addOrder(db, vehicle, { status: "in_progress" });
    const foreign = addOrder(db, other, { number: 8 });
    const done = addOrder(db, vehicle, { number: 9, status: "completed" });
    const incident = (await report(client, vehicle)).body;
    const decide = (id: number) => client.post(`/api/incidents/${incident.id}/decision`, { action: "join_order", work_order_id: id });

    expect((await decide(foreign.id)).status).toBe(422);
    expect((await decide(done.id)).status).toBe(422);
    const res = await decide(order.id);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "ordered", work_order: { id: order.id } });
  });

  test("closing without an order keeps the note and clears it", async ({ client, db, login }) => {
    login(undefined, { role: "fleet_manager" });
    const vehicle = makeVehicle(db);
    const incident = (await report(client, vehicle)).body;

    const res = await client.post(`/api/incidents/${incident.id}/decision`, { action: "close", resolution: "Se enfrió y siguió" });

    expect(res.body).toMatchObject({ status: "closed", resolution: "Se enfrió y siguió" });
    expect(row(db, incident.id)?.cleared_at).not.toBeNull();
    expect((await client.post(`/api/incidents/${incident.id}/decision`, { action: "close", resolution: "Otra" })).status).toBe(409);
  });

  test("only managers decide, and a note is needed to close", async ({ client, db, login }) => {
    const mechanic = login("taller@rumbo.ec", { role: "mechanic" });
    const vehicle = makeVehicle(db);
    const incident = (await report(client, vehicle)).body;

    const res = await client.post(`/api/incidents/${incident.id}/decision`, { action: "close", resolution: "x" });

    expect(res.status).toBe(403);
    db.update(users).set({ role: "fleet_manager" }).where(eq(users.id, mechanic.id)).run();
    expect((await client.post(`/api/incidents/${incident.id}/decision`, { action: "close", resolution: "" })).status).toBe(422);
    expect((await client.post(`/api/incidents/${incident.id}/decision`, { action: "panic" })).status).toBe(422);
    expect((await client.post(`/api/incidents/999/decision`, { action: "close", resolution: "x" })).status).toBe(404);
  });
});
