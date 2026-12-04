import { choose, expect, login, test } from "./helpers";

test("maintenance groups by state, vehicle or service, and the groups fold", async ({ page }) => {
  await login(page, "fleet");
  await page.goto("/mantenimiento");

  // Por estado: lo vencido y lo por vencer abiertos; lo al día, plegado.
  const overdue = page.getByRole("button", { name: /^Vencidos/ });
  const ok = page.getByRole("button", { name: /^Al día/ });
  await expect(overdue).toHaveAttribute("aria-expanded", "true");
  await expect(ok).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("link", { name: "Crear orden" }).first()).toBeVisible();
  await overdue.click();
  await expect(overdue).toHaveAttribute("aria-expanded", "false");

  await choose(page, "Agrupar", "Agrupar por servicio");
  await expect(page).toHaveURL(/agrupar=servicio/);
  const brakes = page.getByRole("button", { name: /^Frenos/ });
  await expect(brakes).toHaveAttribute("aria-expanded", "false");
  await brakes.click();
  await expect(brakes).toHaveAttribute("aria-expanded", "true");
  // Agrupado por servicio, la columna del servicio sobra.
  await expect(page.getByRole("columnheader", { name: "Servicio" })).toHaveCount(0);

  await choose(page, "Agrupar", "Agrupar por vehículo");
  await page.getByRole("button", { name: "Abrir todo" }).click();
  await expect(page.getByRole("button", { name: "Plegar todo" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Vehículo" })).toHaveCount(0);
});

test("maintenance sorts by its headers and can come filtered from Hoy", async ({ page }) => {
  await login(page, "fleet");
  await page.goto("/mantenimiento?estado=overdue&agrupar=no");

  await expect(page.getByRole("tab", { name: /Vencidos/, selected: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Al día" })).toHaveCount(0);
  await page.getByRole("button", { name: "Última vez" }).click();
  await expect(page.getByRole("columnheader", { name: "Última vez" })).toHaveAttribute("aria-sort", "ascending");
});
