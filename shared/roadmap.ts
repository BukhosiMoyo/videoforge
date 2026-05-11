import { z } from "zod";

export const roadmapFormatSchema = z.enum(["16:9", "9:16", "1:1"]);
export const roadmapPrioritySchema = z.enum(["high", "medium", "low"]);

export const roadmapSuggestionSchema = z.object({
  title: z.string().min(1).max(255),
  pageUrl: z.string().max(512).optional(),
  videoGoal: z.string().min(1).max(2000),
  audience: z.string().max(1000).optional(),
  priority: roadmapPrioritySchema,
  recommendedFormats: z.array(roadmapFormatSchema).min(1).max(3),
  reason: z.string().min(1).max(2000),
  selected: z.boolean(),
});

export type RoadmapFormat = z.infer<typeof roadmapFormatSchema>;
export type RoadmapPriority = z.infer<typeof roadmapPrioritySchema>;
export type RoadmapSuggestion = z.infer<typeof roadmapSuggestionSchema>;
