CREATE TABLE IF NOT EXISTS `cycle_counts` (
	`id` int AUTO_INCREMENT NOT NULL,
	`itemCode` varchar(100) NOT NULL,
	`ozil` varchar(100) NOT NULL,
	`productName` varchar(255) NOT NULL,
	`systemQuantity` int NOT NULL,
	`countQuantity` int,
	`readCheckQuantity` int,
	`secondReadCheckQuantity` int,
	`stage` enum('count','read_check','second_read_check','completed') NOT NULL DEFAULT 'count',
	`status` enum('open','completed','variance') NOT NULL DEFAULT 'open',
	`performedBy` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `cycle_counts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `inventory_items` ADD `ozil` varchar(100) NOT NULL;--> statement-breakpoint
ALTER TABLE `order_items` ADD `ozil` varchar(100);--> statement-breakpoint
ALTER TABLE `receiving_items` ADD `ozil` varchar(100) NOT NULL;--> statement-breakpoint
ALTER TABLE `inventory_items` ADD CONSTRAINT `inventory_items_ozil_unique` UNIQUE(`ozil`);--> statement-breakpoint
ALTER TABLE `cycle_counts` ADD CONSTRAINT `cycle_counts_performedBy_users_id_fk` FOREIGN KEY (`performedBy`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `cycle_counts_item_code_idx` ON `cycle_counts` (`itemCode`);--> statement-breakpoint
CREATE INDEX `cycle_counts_stage_idx` ON `cycle_counts` (`stage`);--> statement-breakpoint
CREATE INDEX `cycle_counts_created_idx` ON `cycle_counts` (`createdAt`);