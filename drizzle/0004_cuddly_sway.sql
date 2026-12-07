CREATE TABLE `internal_credentials` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`username` varchar(80) NOT NULL,
	`passwordHash` varchar(255) NOT NULL,
	`mustChangePassword` int NOT NULL DEFAULT 1,
	`active` int NOT NULL DEFAULT 1,
	`lastPasswordResetAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `internal_credentials_id` PRIMARY KEY(`id`),
	CONSTRAINT `internal_credentials_userId_unique` UNIQUE(`userId`),
	CONSTRAINT `internal_credentials_username_unique` UNIQUE(`username`)
);
--> statement-breakpoint
CREATE TABLE `receiving_items` (
	`id` int AUTO_INCREMENT NOT NULL,
	`sessionId` int NOT NULL,
	`itemCode` varchar(100) NOT NULL,
	`barcode` varchar(128),
	`productName` varchar(255) NOT NULL,
	`expectedQuantity` int,
	`receivedQuantity` int NOT NULL DEFAULT 0,
	`putAwayQuantity` int NOT NULL DEFAULT 0,
	`stockLocationCode` varchar(64),
	`issueType` enum('short_received','damage_on_receiving','wrong_item','system_issue','missing_from_shipment'),
	`reference` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `receiving_items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `receiving_sessions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`receivingNumber` varchar(40) NOT NULL,
	`invoiceReference` varchar(120) NOT NULL,
	`supplier` varchar(255) NOT NULL,
	`receivingDate` timestamp NOT NULL,
	`reference` text,
	`status` enum('open','putaway','completed','issue') NOT NULL DEFAULT 'open',
	`createdBy` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `receiving_sessions_id` PRIMARY KEY(`id`),
	CONSTRAINT `receiving_sessions_receivingNumber_unique` UNIQUE(`receivingNumber`)
);
--> statement-breakpoint
CREATE TABLE `stock_movements` (
	`id` int AUTO_INCREMENT NOT NULL,
	`itemCode` varchar(100) NOT NULL,
	`movementType` enum('receive','putaway','out','transfer','adjustment','damage') NOT NULL,
	`fromLocationCode` varchar(64),
	`toLocationCode` varchar(64),
	`quantity` int NOT NULL,
	`referenceType` varchar(40),
	`referenceId` varchar(80),
	`reason` varchar(120),
	`performedBy` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `stock_movements_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `system_issues` (
	`id` int AUTO_INCREMENT NOT NULL,
	`orderId` int,
	`itemCode` varchar(100),
	`issueType` enum('missing','damage','short_delivery','system_issue') NOT NULL,
	`description` text NOT NULL,
	`status` enum('open','resolved') NOT NULL DEFAULT 'open',
	`createdBy` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`resolvedAt` timestamp,
	CONSTRAINT `system_issues_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `inventory_items` ADD `productSpecifications` text;--> statement-breakpoint
ALTER TABLE `inventory_items` ADD `receivedQuantity` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `inventory_items` ADD `currentState` enum('available','reserved','damaged','out_of_stock') DEFAULT 'out_of_stock' NOT NULL;--> statement-breakpoint
ALTER TABLE `order_items` ADD `productSpecifications` text;--> statement-breakpoint
ALTER TABLE `internal_credentials` ADD CONSTRAINT `internal_credentials_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `receiving_items` ADD CONSTRAINT `receiving_items_sessionId_receiving_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `receiving_sessions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `receiving_sessions` ADD CONSTRAINT `receiving_sessions_createdBy_users_id_fk` FOREIGN KEY (`createdBy`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_performedBy_users_id_fk` FOREIGN KEY (`performedBy`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `system_issues` ADD CONSTRAINT `system_issues_orderId_orders_id_fk` FOREIGN KEY (`orderId`) REFERENCES `orders`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `system_issues` ADD CONSTRAINT `system_issues_createdBy_users_id_fk` FOREIGN KEY (`createdBy`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `internal_credentials_username_idx` ON `internal_credentials` (`username`);--> statement-breakpoint
CREATE INDEX `receiving_items_session_idx` ON `receiving_items` (`sessionId`);--> statement-breakpoint
CREATE INDEX `receiving_items_item_code_idx` ON `receiving_items` (`itemCode`);--> statement-breakpoint
CREATE INDEX `receiving_sessions_status_idx` ON `receiving_sessions` (`status`);--> statement-breakpoint
CREATE INDEX `receiving_sessions_created_idx` ON `receiving_sessions` (`createdAt`);--> statement-breakpoint
CREATE INDEX `stock_movements_item_idx` ON `stock_movements` (`itemCode`);--> statement-breakpoint
CREATE INDEX `stock_movements_created_idx` ON `stock_movements` (`createdAt`);--> statement-breakpoint
CREATE INDEX `system_issues_order_idx` ON `system_issues` (`orderId`);--> statement-breakpoint
CREATE INDEX `system_issues_type_idx` ON `system_issues` (`issueType`);