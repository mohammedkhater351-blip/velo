CREATE TABLE `user_issue_mentions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`issueId` int NOT NULL,
	`userId` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `user_issue_mentions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `user_issue_replies` (
	`id` int AUTO_INCREMENT NOT NULL,
	`issueId` int NOT NULL,
	`authorId` int NOT NULL,
	`body` text NOT NULL,
	`attachmentName` varchar(255),
	`attachmentUrl` varchar(1024),
	`attachmentType` varchar(120),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `user_issue_replies_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `user_issues` (
	`id` int AUTO_INCREMENT NOT NULL,
	`createdBy` int NOT NULL,
	`assignedTo` int NOT NULL,
	`subject` varchar(255) NOT NULL,
	`description` text NOT NULL,
	`priority` enum('low','normal','high','urgent') NOT NULL DEFAULT 'normal',
	`status` enum('sent','failed','read','replied','closed') NOT NULL DEFAULT 'sent',
	`attachmentName` varchar(255),
	`attachmentUrl` varchar(1024),
	`attachmentType` varchar(120),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `user_issues_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `users` ADD `userLabel` varchar(255);--> statement-breakpoint
ALTER TABLE `users` ADD `profilePhotoUrl` varchar(1024);--> statement-breakpoint
ALTER TABLE `user_issue_mentions` ADD CONSTRAINT `user_issue_mentions_issueId_user_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `user_issues`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_issue_mentions` ADD CONSTRAINT `user_issue_mentions_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_issue_replies` ADD CONSTRAINT `user_issue_replies_issueId_user_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `user_issues`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_issue_replies` ADD CONSTRAINT `user_issue_replies_authorId_users_id_fk` FOREIGN KEY (`authorId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_issues` ADD CONSTRAINT `user_issues_createdBy_users_id_fk` FOREIGN KEY (`createdBy`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_issues` ADD CONSTRAINT `user_issues_assignedTo_users_id_fk` FOREIGN KEY (`assignedTo`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `user_issue_mentions_issue_idx` ON `user_issue_mentions` (`issueId`);--> statement-breakpoint
CREATE INDEX `user_issue_mentions_user_idx` ON `user_issue_mentions` (`userId`);--> statement-breakpoint
CREATE INDEX `user_issue_replies_issue_idx` ON `user_issue_replies` (`issueId`);--> statement-breakpoint
CREATE INDEX `user_issue_replies_author_idx` ON `user_issue_replies` (`authorId`);--> statement-breakpoint
CREATE INDEX `user_issues_created_by_idx` ON `user_issues` (`createdBy`);--> statement-breakpoint
CREATE INDEX `user_issues_assigned_to_idx` ON `user_issues` (`assignedTo`);--> statement-breakpoint
CREATE INDEX `user_issues_status_idx` ON `user_issues` (`status`);