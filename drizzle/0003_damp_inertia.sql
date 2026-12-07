CREATE TABLE `gl_batches` (
	`id` int AUTO_INCREMENT NOT NULL,
	`glNumber` varchar(32) NOT NULL,
	`maxOrders` int NOT NULL DEFAULT 50,
	`orderCount` int NOT NULL DEFAULT 0,
	`totalUnits` int NOT NULL DEFAULT 0,
	`status` enum('created','picking','sorting','completed') NOT NULL DEFAULT 'created',
	`createdBy` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `gl_batches_id` PRIMARY KEY(`id`),
	CONSTRAINT `gl_batches_glNumber_unique` UNIQUE(`glNumber`)
);
--> statement-breakpoint
CREATE TABLE `gl_orders` (
	`id` int AUTO_INCREMENT NOT NULL,
	`glId` int NOT NULL,
	`orderId` int NOT NULL,
	`orderLocationCode` varchar(64),
	`status` enum('queued','picking','sorting','done','missing','waiting_customer') NOT NULL DEFAULT 'queued',
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `gl_orders_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `inventory_items` (
	`id` int AUTO_INCREMENT NOT NULL,
	`sku` varchar(100) NOT NULL,
	`barcode` varchar(128) NOT NULL,
	`productName` varchar(255) NOT NULL,
	`productImageUrl` varchar(1024),
	`stockLocationId` int,
	`quantity` int NOT NULL DEFAULT 0,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `inventory_items_id` PRIMARY KEY(`id`),
	CONSTRAINT `inventory_items_sku_unique` UNIQUE(`sku`),
	CONSTRAINT `inventory_items_barcode_unique` UNIQUE(`barcode`)
);
--> statement-breakpoint
CREATE TABLE `missing_items` (
	`id` int AUTO_INCREMENT NOT NULL,
	`glId` int NOT NULL,
	`orderId` int NOT NULL,
	`sku` varchar(100),
	`productName` varchar(255) NOT NULL,
	`expectedQuantity` int NOT NULL,
	`scannedQuantity` int NOT NULL DEFAULT 0,
	`missingQuantity` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `missing_items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `picking_scans` (
	`id` int AUTO_INCREMENT NOT NULL,
	`glId` int NOT NULL,
	`orderId` int NOT NULL,
	`sku` varchar(100) NOT NULL,
	`stockLocationCode` varchar(64),
	`orderLocationCode` varchar(64),
	`scanType` enum('picking','sorting') NOT NULL,
	`quantity` int NOT NULL DEFAULT 1,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `picking_scans_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `print_events` (
	`id` int AUTO_INCREMENT NOT NULL,
	`orderId` int NOT NULL,
	`glId` int,
	`printType` enum('initial','reprint') NOT NULL,
	`paperSize` varchar(32) NOT NULL,
	`createdBy` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `print_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `stock_locations` (
	`id` int AUTO_INCREMENT NOT NULL,
	`code` varchar(64) NOT NULL,
	`locationType` enum('stock','order') NOT NULL,
	`active` int NOT NULL DEFAULT 1,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `stock_locations_id` PRIMARY KEY(`id`),
	CONSTRAINT `stock_locations_code_unique` UNIQUE(`code`)
);
--> statement-breakpoint
ALTER TABLE `orders` MODIFY COLUMN `paymentMethod` enum('cod','credit_card','vodafone_cash','instapay') NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` MODIFY COLUMN `status` enum('new','confirmed','preparing','picking','sorting','waiting_customer','shipped','delivered','done','missing','cancelled') NOT NULL DEFAULT 'new';--> statement-breakpoint
ALTER TABLE `users` MODIFY COLUMN `role` enum('customer','staff','leader','admin') NOT NULL DEFAULT 'customer';--> statement-breakpoint
ALTER TABLE `order_items` ADD `sku` varchar(100);--> statement-breakpoint
ALTER TABLE `order_items` ADD `productImageUrl` varchar(1024);--> statement-breakpoint
ALTER TABLE `gl_batches` ADD CONSTRAINT `gl_batches_createdBy_users_id_fk` FOREIGN KEY (`createdBy`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gl_orders` ADD CONSTRAINT `gl_orders_glId_gl_batches_id_fk` FOREIGN KEY (`glId`) REFERENCES `gl_batches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gl_orders` ADD CONSTRAINT `gl_orders_orderId_orders_id_fk` FOREIGN KEY (`orderId`) REFERENCES `orders`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `inventory_items` ADD CONSTRAINT `inventory_items_stockLocationId_stock_locations_id_fk` FOREIGN KEY (`stockLocationId`) REFERENCES `stock_locations`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `missing_items` ADD CONSTRAINT `missing_items_glId_gl_batches_id_fk` FOREIGN KEY (`glId`) REFERENCES `gl_batches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `missing_items` ADD CONSTRAINT `missing_items_orderId_orders_id_fk` FOREIGN KEY (`orderId`) REFERENCES `orders`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `picking_scans` ADD CONSTRAINT `picking_scans_glId_gl_batches_id_fk` FOREIGN KEY (`glId`) REFERENCES `gl_batches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `picking_scans` ADD CONSTRAINT `picking_scans_orderId_orders_id_fk` FOREIGN KEY (`orderId`) REFERENCES `orders`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `print_events` ADD CONSTRAINT `print_events_orderId_orders_id_fk` FOREIGN KEY (`orderId`) REFERENCES `orders`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `print_events` ADD CONSTRAINT `print_events_glId_gl_batches_id_fk` FOREIGN KEY (`glId`) REFERENCES `gl_batches`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `print_events` ADD CONSTRAINT `print_events_createdBy_users_id_fk` FOREIGN KEY (`createdBy`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `gl_batches_status_idx` ON `gl_batches` (`status`);--> statement-breakpoint
CREATE INDEX `gl_batches_created_idx` ON `gl_batches` (`createdAt`);--> statement-breakpoint
CREATE INDEX `gl_orders_gl_idx` ON `gl_orders` (`glId`);--> statement-breakpoint
CREATE INDEX `gl_orders_order_idx` ON `gl_orders` (`orderId`);--> statement-breakpoint
CREATE INDEX `inventory_location_idx` ON `inventory_items` (`stockLocationId`);--> statement-breakpoint
CREATE INDEX `missing_items_gl_idx` ON `missing_items` (`glId`);--> statement-breakpoint
CREATE INDEX `missing_items_order_idx` ON `missing_items` (`orderId`);--> statement-breakpoint
CREATE INDEX `picking_scans_gl_idx` ON `picking_scans` (`glId`);--> statement-breakpoint
CREATE INDEX `picking_scans_order_idx` ON `picking_scans` (`orderId`);--> statement-breakpoint
CREATE INDEX `print_events_order_idx` ON `print_events` (`orderId`);--> statement-breakpoint
CREATE INDEX `stock_locations_type_idx` ON `stock_locations` (`locationType`);