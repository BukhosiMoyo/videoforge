import { z } from "zod";
import fs from "fs/promises";
import path from "path";
import { protectedProcedure, router } from "../_core/trpc";
import { createVoiceProfile, getVoiceProfiles, getVoiceProfilesForProject } from "../db";
import { generateTTSAudio } from "../_core/videoRenderer";

export const KOKORO_VOICES = [
  { id: "am_onyx",   name: "Onyx",   gender: "Male",   accent: "American", character: "Deep, authoritative, confident" },
  { id: "am_liam",   name: "Liam",   gender: "Male",   accent: "American", character: "Energetic, clear, engaging" },
  { id: "bm_george", name: "George", gender: "Male",   accent: "British",  character: "Warm, measured, professional" },
  { id: "bm_daniel", name: "Daniel", gender: "Male",   accent: "British",  character: "Clear, neutral, corporate" },
  { id: "bm_lewis",  name: "Lewis",  gender: "Male",   accent: "British",  character: "Smooth, premium, refined" },
  { id: "af_sarah",  name: "Sarah",  gender: "Female", accent: "American", character: "Clear, professional, versatile" },
  { id: "af_nicole", name: "Nicole", gender: "Female", accent: "American", character: "Warm, conversational, approachable" },
  { id: "bf_emma",   name: "Emma",   gender: "Female", accent: "British",  character: "Crisp, authoritative, polished" },
] as const;

export const voicesRouter = router({
  list: protectedProcedure.query(() => KOKORO_VOICES),

  preview: protectedProcedure
    .input(
      z.object({
        voiceId: z.string(),
        speed: z.number().min(0.5).max(2.0).default(1.0),
      })
    )
    .mutation(async ({ input }) => {
      const voice = KOKORO_VOICES.find(v => v.id === input.voiceId);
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
          `Hi, this is ${voice.name}. This is a high quality sample voice for your VideoForge social media video narration.`,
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
