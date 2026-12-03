import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { Hono } from "hono";
import type { AppEnv } from "../app.ts";
import { requireToken } from "../auth.ts";
import { createMcpServer } from "../mcp/server.ts";

/**
 * /mcp: el servidor MCP, con el transporte HTTP «streamable» del SDK. Sin sesiones:
 * cada petición arma su servidor y su transporte, con el usuario del token. Responde
 * JSON en vez de un stream de eventos: las herramientas de Rumbo contestan de una vez.
 */
export function mcpRoutes(): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();
  routes.all("/", requireToken, async (c) => {
    const server = createMcpServer({ db: c.var.db, user: c.var.user });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    try {
      return await transport.handleRequest(c.req.raw);
    } finally {
      await server.close();
    }
  });
  return routes;
}
