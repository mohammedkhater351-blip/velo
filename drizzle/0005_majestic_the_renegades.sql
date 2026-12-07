CREATE TABLE `crm_message_logs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`orderId` int NOT NULL,
	`channel` enum('store_service') NOT NULL DEFAULT 'store_service',
	`status` enum('pending','sent','failed','blocked') NOT NULL DEFAULT 'pending',
	`messageText` text NOT NULL,
	`attemptNumber` int NOT NULL DEFAULT 1,
	`requestedBy` int,
	`approvedBy` int,
	`failureReason` text,
	`sentAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `crm_message_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `crm_message_logs` ADD CONSTRAINT `crm_message_logs_orderId_orders_id_fk` FOREIGN KEY (`orderId`) REFERENCES `orders`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `crm_message_logs` ADD CONSTRAINT `crm_message_logs_requestedBy_users_id_fk` FOREIGN KEY (`requestedBy`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `crm_message_logs` ADD CONSTRAINT `crm_message_logs_approvedBy_users_id_fk` FOREIGN KEY (`approvedBy`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `crm_message_logs_order_idx` ON `crm_message_logs` (`orderId`);--> statement-breakpoint
CREATE INDEX `crm_message_logs_status_idx` ON `crm_message_logs` (`status`);