CREATE TABLE `runs` (
	`ticket` text PRIMARY KEY NOT NULL,
	`player` text NOT NULL,
	`started` integer NOT NULL,
	`checkpoint` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `runs_started` ON `runs` (`started`);--> statement-breakpoint
CREATE INDEX `runs_player` ON `runs` (`player`,`started`);--> statement-breakpoint
CREATE TABLE `scores` (
	`player` text NOT NULL,
	`mode` integer NOT NULL,
	`name` text NOT NULL,
	`score` integer NOT NULL,
	`wave` integer NOT NULL,
	`updated` integer NOT NULL,
	PRIMARY KEY(`player`, `mode`)
);
--> statement-breakpoint
CREATE INDEX `score_order` ON `scores` (`mode`,`score`,`wave`,`updated`);