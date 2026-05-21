import { z } from "zod";
import fs from "fs/promises";
import path from "path";
import { protectedProcedure, router } from "../_core/trpc";
import { createVoiceProfile, getVoiceProfiles, getVoiceProfilesForProject } from "../db";
import { generateTTSAudio } from "../_core/videoRenderer";

export const OPENAI_VOICES = [
  { id: "coral",   name: "Coral",   gender: "Female", accent: "Conversational", character: "Warm, natural, approachable" },
  { id: "marin",   name: "Marin",   gender: "Male",   accent: "Premium",        character: "Polished, clear, high quality" },
  { id: "cedar",   name: "Cedar",   gender: "Male",   accent: "Premium",        character: "Calm, confident, high quality" },
  { id: "verse",   name: "Verse",   gender: "Male",   accent: "Conversational", character: "Expressive, engaging, modern" },
  { id: "nova",    name: "Nova",    gender: "Female", accent: "American",       character: "Bright, clear, friendly" },
  { id: "sage",    name: "Sage",    gender: "Female", accent: "Conversational", character: "Measured, calm, thoughtful" },
  { id: "onyx",    name: "Onyx",    gender: "Male",   accent: "American",       character: "Deep, authoritative, confident" },
  { id: "shimmer", name: "Shimmer", gender: "Female", accent: "American",       character: "Light, upbeat, polished" },
] as const;

export const voicesRouter = router({
  list: protectedProcedure.query(() => OPENAI_VOICES),

  preview: protectedProcedure
    .input(
      z.object({
        voiceId: z.string(),
        speed: z.number().min(0.5).max(2.0).default(1.0),
      })
    )
    .mutation(async ({ input }) => {
      const voice = OPENAI_VOICES.find(v => v.id === input.voiceId);
      if (!voice) throw new Error("Voice not found");

      const previewDir = path.resolve(process.cwd(), "output", "voice-previews");
      await fs.mkdir(previewDir, { recursive: true });
      const speedKey = input.speed.toFixed(1).replace(".", "_");
      const filename = `${voice.id}_${speedKey}.mp3`;
      const outputPath = path.join(previewDir, filename);

      try {
        await fs.access(outputPath);
      } catch {
        await generateTTSAudio(
          `Hi, this is ${voice.name}. Here is how your video narration will sound for a warm, conversational Symaxx marketing video.`,
          voice.id,
          input.speed,
          outputPath
        );
      }

      return { url: `/api/voices/preview/${filename}` };
    }),

  getSavedProfiles: protectedProcedure.query(({ ctx }) =>
    getVoiceProfiles(ctx.user.id)
  ),

  getSavedProfilesForProject: protectedProcedure
    .input(z.object({ projectId: z.number() }))
    .query(({ ctx, input }) =>
      getVoiceProfilesForProject(ctx.user.id, input.projectId)
    ),

  saveProfile: protectedProcedure
    .input(
      z.object({
        voiceId: z.string(),
        voiceName: z.string(),
        speed: z.number().min(0.5).max(2.0).default(1.2),
        pitch: z.number().min(0.5).max(2.0).default(1.0),
        projectId: z.number().optional(),
        isDefault: z.boolean().default(false),
      })
    )
    .mutation(({ ctx, input }) =>
      createVoiceProfile({
        ...input,
        userId: ctx.user.id,
        isDefault: input.isDefault ? 1 : 0,
      })
    ),
});
