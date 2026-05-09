ALTER TABLE `renderJobs` ADD `presenterId` int;--> statement-breakpoint
ALTER TABLE `renderJobs` ADD `avatarEngine` enum('animated','sadtalker','heygen') DEFAULT 'animated';--> statement-breakpoint
ALTER TABLE `renderJobs` ADD `heygenVideoId` varchar(128);