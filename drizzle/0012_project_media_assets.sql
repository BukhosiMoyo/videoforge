ALTER TABLE `renderJobs` ADD `localMediaAssetIds` json;--> statement-breakpoint
CREATE TABLE `projectMediaAssets` (
	`id` int AUTO_INCREMENT NOT NULL,
	`projectId` int NOT NULL,
	`userId` int NOT NULL,
	`type` enum('image','video') NOT NULL,
	`originalName` varchar(255) NOT NULL,
	`mimeType` varchar(128),
	`localPath` text NOT NULL,
	`posterPath` text,
	`fileSizeMb` float,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `projectMediaAssets_id` PRIMARY KEY(`id`)
);
