ALTER TABLE `projects` ADD `musicMood` enum('cinematic','uplifting','corporate','motivational','tech','minimal') DEFAULT 'corporate';--> statement-breakpoint
ALTER TABLE `projects` ADD `defaultFormats` json DEFAULT ('["16:9","9:16"]');--> statement-breakpoint
ALTER TABLE `projects` ADD `defaultRenderQuality` enum('preview','draft','high') DEFAULT 'draft';