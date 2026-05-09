CREATE TABLE `presenterProfiles` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`projectId` int,
	`name` varchar(255) NOT NULL,
	`mediaType` enum('photo','video') DEFAULT 'photo',
	`originalStorageKey` text,
	`processedStorageKey` text,
	`backgroundChoice` enum('original','office','studio','gradient','custom') DEFAULT 'original',
	`customBackgroundKey` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `presenterProfiles_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `projects` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`name` varchar(255) NOT NULL,
	`pageUrl` varchar(512),
	`pageSlug` varchar(128),
	`brandPrimary` varchar(16) DEFAULT '#7C3AED',
	`brandSecondary` varchar(16) DEFAULT '#F59E0B',
	`brandBackground` varchar(16) DEFAULT '#0F0F1A',
	`tone` enum('professional','conversational','energetic','educational','authoritative') DEFAULT 'professional',
	`targetAudience` text,
	`conversionGoal` text,
	`description` text,
	`status` enum('active','archived') DEFAULT 'active',
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `projects_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `renderJobs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`projectId` int NOT NULL,
	`scriptId` int NOT NULL,
	`userId` int NOT NULL,
	`voiceId` varchar(64),
	`voiceSpeed` float DEFAULT 1.2,
	`format` enum('16:9','9:16','1:1') DEFAULT '16:9',
	`quality` enum('draft','high') DEFAULT 'draft',
	`status` enum('queued','rendering','complete','failed') DEFAULT 'queued',
	`progress` int DEFAULT 0,
	`errorMessage` text,
	`outputPath` text,
	`outputStorageKey` text,
	`durationSeconds` float,
	`fileSizeMb` float,
	`estimatedCompletionSeconds` int,
	`startedAt` timestamp,
	`completedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `renderJobs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `roadmapPages` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`priority` int NOT NULL,
	`pageName` varchar(255) NOT NULL,
	`pageSlug` varchar(128) NOT NULL,
	`pageUrl` varchar(512),
	`projectId` int,
	`scriptStatus` enum('none','draft','approved') DEFAULT 'none',
	`renderStatus` enum('none','queued','rendering','complete') DEFAULT 'none',
	`videoId` int,
	`notes` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `roadmapPages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `scenes` (
	`id` int AUTO_INCREMENT NOT NULL,
	`scriptId` int NOT NULL,
	`position` int NOT NULL DEFAULT 0,
	`title` varchar(255),
	`narration` text NOT NULL,
	`visualNotes` text,
	`durationEstimate` float DEFAULT 0,
	`charCount` int DEFAULT 0,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `scenes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `scripts` (
	`id` int AUTO_INCREMENT NOT NULL,
	`projectId` int NOT NULL,
	`userId` int NOT NULL,
	`title` varchar(255) NOT NULL,
	`status` enum('draft','enhanced','approved','archived') DEFAULT 'draft',
	`totalDurationEstimate` float DEFAULT 0,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `scripts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `videos` (
	`id` int AUTO_INCREMENT NOT NULL,
	`projectId` int NOT NULL,
	`renderJobId` int,
	`userId` int NOT NULL,
	`title` varchar(255) NOT NULL,
	`format` enum('16:9','9:16','1:1') DEFAULT '16:9',
	`durationSeconds` float,
	`fileSizeMb` float,
	`localPath` text,
	`storageKey` text,
	`thumbnailStorageKey` text,
	`voiceId` varchar(64),
	`pageSlug` varchar(128),
	`notes` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `videos_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `voiceProfiles` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`projectId` int,
	`voiceId` varchar(64) NOT NULL,
	`voiceName` varchar(128) NOT NULL,
	`speed` float DEFAULT 1.2,
	`pitch` float DEFAULT 1,
	`isDefault` int DEFAULT 0,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `voiceProfiles_id` PRIMARY KEY(`id`)
);
