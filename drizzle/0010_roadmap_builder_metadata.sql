ALTER TABLE `roadmapPages` ADD `videoGoal` text;--> statement-breakpoint
ALTER TABLE `roadmapPages` ADD `audience` text;--> statement-breakpoint
ALTER TABLE `roadmapPages` ADD `priorityLevel` enum('high','medium','low');--> statement-breakpoint
ALTER TABLE `roadmapPages` ADD `recommendedFormats` json;--> statement-breakpoint
ALTER TABLE `roadmapPages` ADD `source` enum('website','ideas','manual');--> statement-breakpoint
ALTER TABLE `roadmapPages` ADD `reason` text;
