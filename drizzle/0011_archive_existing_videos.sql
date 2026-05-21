ALTER TABLE `videos` ADD `status` enum('active','archived') DEFAULT 'active';--> statement-breakpoint
UPDATE `videos` SET `status` = 'archived';
