import { z } from "zod";
import { INCIDENT_KINDS, INCIDENT_SEVERITIES, INCIDENT_STATUSES } from "../db/schema.ts";
import { dateTimeWithZone, idParam, int, intField } from "./common.ts";

const id = intField(int());

export const incidentParam = z.object({ incident_id: idParam() });

export const incidentListQuery = z.object({
  status: z.enum(INCIDENT_STATUSES).optional(),
  category: z.enum(["mechanical", "road"]).optional(),
});

// «Sin señal» solo lo detecta el GPS: nadie lo reporta a mano.
const reportedKinds = INCIDENT_KINDS.filter((kind) => kind !== "no_signal") as [string, ...string[]];

export const incidentCreate = z.strictObject({
  vehicle_id: id,
  incident_kind: z.enum(reportedKinds as unknown as typeof INCIDENT_KINDS),
  severity: z.enum(INCIDENT_SEVERITIES),
  place: z.string().trim().max(60).default(""),
  detail: z.string().trim().min(1).max(200),
  // Sin hora, ahora; con hora, tiene que traer zona.
  occurred_at: dateTimeWithZone.nullable().default(null),
  source: z.enum(["driver", "mechanic", "manager"]),
  reported_by: z.string().trim().max(80).default(""),
});

export const incidentDecision = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("create_order"),
    description: z.string().trim().min(1).max(500),
    plan_id: id.nullable().default(null),
    assignee_id: id.nullable().default(null),
  }),
  z.strictObject({ action: z.literal("join_order"), work_order_id: id }),
  z.strictObject({ action: z.literal("close"), resolution: z.string().trim().min(1).max(200) }),
]);
