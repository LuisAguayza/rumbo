import { expect, login, test, USERS } from "./helpers";

test("admin sees the whole of Hoy and the users section", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Hoy", exact: true })).toBeVisible();
  for (const figure of ["Disponibles", "Servicios vencidos", "Órdenes abiertas"]) {
    await expect(page.getByText(figure, { exact: true })).toBeVisible();
  }
  for (const section of ["Pendientes", "Servicios más atrasados", "En el taller", "En ruta"]) {
    await expect(page.getByRole("heading", { name: section, exact: true })).toBeVisible();
  }
  await expect(page.getByText(USERS.admin.role, { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Usuarios" })).toBeVisible();
});

test("fleet manager sees Hoy without the users section", async ({ page }) => {
  await login(page, "fleet");
  await page.goto("/");
  await expect(page.getByText("Disponibles", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pendientes" })).toBeVisible();
  await expect(page.getByText(USERS.fleet.role, { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Órdenes de trabajo" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Incidentes" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Usuarios" })).toHaveCount(0);
});

test("mechanic sees only the shop part of Hoy", async ({ page }) => {
  await login(page, "mechanic");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Servicios más atrasados" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "En el taller" })).toBeVisible();
  await expect(page.getByText(USERS.mechanic.role, { exact: true })).toBeVisible();
  await expect(page.getByText("Disponibles", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Pendientes" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Crear orden" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Usuarios" })).toHaveCount(0);
});
