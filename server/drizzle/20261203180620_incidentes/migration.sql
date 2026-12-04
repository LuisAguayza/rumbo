PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_trip_events` (
	`id` integer PRIMARY KEY,
	`trip_id` integer,
	`kind` text NOT NULL,
	`occurred_at` text NOT NULL,
	`place` text NOT NULL,
	`detail` text NOT NULL,
	`delay_minutes` integer,
	`cleared_at` text,
	`vehicle_id` integer NOT NULL,
	`incident_kind` text,
	`severity` text,
	`status` text,
	`source` text,
	`work_order_id` integer,
	`reported_by` text DEFAULT '' NOT NULL,
	`resolution` text,
	CONSTRAINT `fk_trip_events_trip_id_trips_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_trip_events_vehicle_id_vehicles_id_fk` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`),
	CONSTRAINT `fk_trip_events_work_order_id_work_orders_id_fk` FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`)
);
--> statement-breakpoint
-- A mano: el vehículo sale del viaje, y los incidentes que ya había (todos del GPS)
-- quedan como paradas de vía que no detienen al vehículo: cerrados si se despejaron.
INSERT INTO `__new_trip_events`(`id`, `trip_id`, `kind`, `occurred_at`, `place`, `detail`, `delay_minutes`, `cleared_at`, `vehicle_id`, `incident_kind`, `severity`, `status`, `source`) SELECT e.`id`, e.`trip_id`, e.`kind`, e.`occurred_at`, e.`place`, e.`detail`, e.`delay_minutes`, e.`cleared_at`, t.`vehicle_id`, CASE WHEN e.`kind` = 'incident' THEN 'long_stop' END, CASE WHEN e.`kind` = 'incident' THEN 'can_continue' END, CASE WHEN e.`kind` = 'incident' THEN (CASE WHEN e.`cleared_at` IS NULL THEN 'pending' ELSE 'closed' END) END, CASE WHEN e.`kind` = 'incident' THEN 'gps' END FROM `trip_events` e JOIN `trips` t ON t.`id` = e.`trip_id`;--> statement-breakpoint
DROP TABLE `trip_events`;--> statement-breakpoint
ALTER TABLE `__new_trip_events` RENAME TO `trip_events`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `ix_trip_events_trip_id` ON `trip_events` (`trip_id`);--> statement-breakpoint
CREATE INDEX `ix_trip_events_occurred_at` ON `trip_events` (`occurred_at`);--> statement-breakpoint
CREATE INDEX `ix_trip_events_vehicle_id` ON `trip_events` (`vehicle_id`);--> statement-breakpoint
CREATE INDEX `ix_trip_events_kind_status` ON `trip_events` (`kind`,`status`);