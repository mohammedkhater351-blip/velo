ALTER TABLE `orders` ADD `orderType` enum('b2c','b2b') DEFAULT 'b2c' NOT NULL;--> statement-breakpoint
CREATE INDEX `orders_order_type_idx` ON `orders` (`orderType`);