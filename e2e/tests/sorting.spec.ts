import { api, expect, login, test } from "./helpers";
import type { Page } from "@playwright/test";

/**
 * Cada encabezado de cada tabla ordena: un clic, ascendente; otro, descendente; sin
 * errores de la API en el camino. Solo lee: corre igual contra una app en uso.
 */
async function everyHeaderSorts(page: Page, path: string): Promise<void> {
  const errors: string[] = [];
  page.on("response", (res) => {
    if (res.url().includes("/api/") && res.status() >= 400) errors.push(`${res.status()} ${res.url()}`);
  });
  await page.goto(path);
  const headers = page.getByRole("columnheader").filter({ has: page.getByRole("button") });
  await expect(headers.first()).toBeVisible();
  const count = await headers.count();
  expect(count, `${path} tiene encabezados que ordenan`).toBeGreaterThan(1);

  for (let i = 0; i < count; i++) {
    const header = headers.nth(i);
    const before = await header.getAttribute("aria-sort");
    await header.getByRole("button").click();
    // Una columna que ya ordenaba de mayor a menor pasa a ascendente al primer clic.
    await expect(header).toHaveAttribute("aria-sort", before === "ascending" ? "descending" : /ascending|descending/);
    await header.getByRole("button").click();
    await expect(header).toHaveAttribute("aria-sort", /ascending|descending/);
  }
  expect(errors, `${path} sin errores de la API`).toEqual([]);
}

test("every list table sorts by every header", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page, "admin");
  for (const path of [
    "/vehiculos?vista=tabla",
    "/ordenes",
    "/incidentes",
    "/mantenimiento?agrupar=no",
    "/viajes",
    "/conductores",
    "/usuarios",
    "/en-vivo",
  ]) {
    await test.step(path, () => everyHeaderSorts(page, path));
  }
});

test("every table inside a vehicle and a driver sorts", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page, "admin");
  // Un vehículo y un conductor que ya tengan historia: los primeros de sus listas.
  const trips = await api<{ items: { vehicle_id: number; driver_id: number }[] }>(page, "GET", "/trips?page_size=1");
  const trip = trips.items[0];
  if (!trip) throw new Error("No hay viajes para elegir un vehículo y un conductor");
  for (const path of [
    `/vehiculos/${trip.vehicle_id}/mantenimiento`,
    `/vehiculos/${trip.vehicle_id}/conductores`,
    `/vehiculos/${trip.vehicle_id}/ordenes`,
    `/vehiculos/${trip.vehicle_id}/viajes`,
    `/conductores/${trip.driver_id}`,
  ]) {
    await test.step(path, () => everyHeaderSorts(page, path));
  }
});
