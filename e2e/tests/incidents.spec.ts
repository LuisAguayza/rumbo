import { api, choose, expect, login, test } from "./helpers";

type Incident = { id: number; status: string; work_order: { id: number; code: string } | null };
type Order = { priority: string };
type LiveTrip = { id: number };

test("a stopping incident at the base: stopped in the fleet, on Hoy, then closed with a note", async ({ page, fleet }) => {
  const vehicle = await fleet.vehicle();
  await login(page, "fleet");
  await page.goto("/incidentes");

  await page.getByRole("button", { name: "Reportar incidente" }).click();
  await choose(page, "Vehículo", new RegExp(vehicle.plate));
  await page.getByRole("button", { name: "Falla eléctrica" }).click();
  await page.getByLabel("Qué dice").fill("No arranca, batería descargada");
  await page.getByRole("button", { name: "Reportar", exact: true }).click();

  await expect(page).toHaveURL(/incidentes\?id=\d+/);
  const id = Number(new URL(page.url()).searchParams.get("id"));
  const panel = page.getByLabel(/Detalle de INC-/);
  await expect(panel).toContainText("No arranca, batería descargada");
  await expect(panel).toContainText(`Base ${vehicle.base}`);

  // «Debe parar» por omisión: el vehículo queda detenido.
  await page.goto(`/vehiculos?vista=tabla&q=${encodeURIComponent(vehicle.model)}`);
  await expect(page.getByRole("row", { name: new RegExp(vehicle.plate) })).toContainText("Detenido");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Pendientes" }).locator("..").locator("..")).toContainText(vehicle.plate);

  await page.goto(`/incidentes?id=${id}`);
  await page.getByRole("radio", { name: "Cerrar sin orden" }).click();
  await page.getByLabel("Nota").fill("Se cargó la batería en la base");
  await page.getByRole("button", { name: "Cerrar sin orden" }).click();
  await expect(page.getByLabel(/Detalle de INC-/)).toContainText("Se cargó la batería en la base");

  const incident = await api<Incident>(page, "GET", `/incidents/${id}`);
  expect(incident.status).toBe("closed");
});

test("from En vivo: report an incident on a truck and open a high priority order", async ({ page, fleet }) => {
  const { vehicle, driver } = await fleet.vehicleWithDriver();
  await login(page, "fleet");
  const trip = await api<LiveTrip>(page, "POST", "/trips", {
    vehicle_id: vehicle.id,
    driver_id: driver.id,
    origin: "Cuenca",
    destination: "Guayaquil",
    departed_at: new Date().toISOString(),
  });
  try {
    await page.goto("/en-vivo");
    await page.getByRole("button", { name: new RegExp(`${vehicle.plate} · desde Cuenca`) }).click();
    await page.getByRole("button", { name: "Reportar incidente" }).click();
    await page.getByRole("button", { name: "Sobrecalentamiento" }).click();
    await page.getByLabel("Qué dice").fill("Frenos sobrecalentados, olor a quemado");
    await page.getByRole("button", { name: "Reportar", exact: true }).click();

    await expect(page.getByText("¿Qué hacemos?")).toBeVisible();
    await page.getByRole("button", { name: "Crear orden de trabajo" }).click();
    const orderLink = page.getByRole("link", { name: /OT-\d+ · Frenos sobrecalentados/ });
    await expect(orderLink).toBeVisible();

    const { items } = await api<{ items: (Incident & { vehicle: { id: number } })[] }>(page, "GET", "/incidents");
    const incident = items.find((i) => i.vehicle.id === vehicle.id);
    expect(incident?.status).toBe("ordered");
    const order = await api<Order>(page, "GET", `/work-orders/${incident?.work_order?.id}`);
    expect(order.priority).toBe("high");
  } finally {
    await api(page, "POST", `/trips/${trip.id}/close`, { arrived_at: new Date().toISOString(), end_km: 10200 });
  }
});

test("a mechanic reports but does not decide", async ({ page, fleet }) => {
  const vehicle = await fleet.vehicle();
  await login(page, "mechanic");
  const incident = await api<Incident>(page, "POST", "/incidents", {
    vehicle_id: vehicle.id,
    incident_kind: "tire",
    severity: "can_continue",
    detail: "Llanta trasera baja",
    source: "mechanic",
  });

  await page.goto(`/incidentes?id=${incident.id}`);
  await expect(page.getByLabel(/Detalle de INC-/)).toContainText("Llanta trasera baja");
  await expect(page.getByText("¿Qué hacemos?")).toHaveCount(0);
});
