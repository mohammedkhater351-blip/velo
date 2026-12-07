CREATE TABLE `customer_complaints` (
	`id` int AUTO_INCREMENT NOT NULL,
	`orderId` int NOT NULL,
	`itemCode` varchar(100),
	`customerName` varchar(255) NOT NULL,
	`customerPhone` varchar(40) NOT NULL,
	`issueDescription` text NOT NULL,
	`photoUrl` varchar(1024),
	`photoName` varchar(255),
	`status` enum('open','reviewed','resolved') NOT NULL DEFAULT 'open',
	`createdBy` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `customer_complaints_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `printers` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(120) NOT NULL,
	`paperSize` varchar(32) NOT NULL DEFAULT 'a6',
	`printerType` enum('thermal','a4') NOT NULL DEFAULT 'thermal',
	`isDefault` int NOT NULL DEFAULT 0,
	`active` int NOT NULL DEFAULT 1,
	`createdBy` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `printers_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `receiving_items` ADD `productImageUrl` varchar(1024);--> statement-breakpoint
ALTER TABLE `customer_complaints` ADD CONSTRAINT `customer_complaints_orderId_orders_id_fk` FOREIGN KEY (`orderId`) REFERENCES `orders`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `customer_complaints` ADD CONSTRAINT `customer_complaints_createdBy_users_id_fk` FOREIGN KEY (`createdBy`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `printers` ADD CONSTRAINT `printers_createdBy_users_id_fk` FOREIGN KEY (`createdBy`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `customer_complaints_order_idx` ON `customer_complaints` (`orderId`);--> statement-breakpoint
CREATE INDEX `customer_complaints_status_idx` ON `customer_complaints` (`status`);--> statement-breakpoint
CREATE INDEX `printers_default_idx` ON `printers` (`isDefault`);--> statement-breakpoint
CREATE INDEX `printers_active_idx` ON `printers` (`active`);