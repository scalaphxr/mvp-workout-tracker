import { z } from 'zod';

export const MAX_FOOD_MEDIA_BYTES = 3 * 1024 * 1024;
export const MAX_FOOD_GRAMS = 5000;

const mediaData = z.string().min(4).max(4 * Math.ceil(MAX_FOOD_MEDIA_BYTES / 3)).refine(
  (value) => value.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(value),
  'Expected base64 media',
);
const locale = z.enum(['ru', 'en']);

export const FoodRecognitionRequestSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('photo'), locale, data: mediaData }),
  z.object({ mode: z.literal('voice'), locale, data: mediaData, format: z.enum(['m4a', 'webm', 'ogg', 'wav']) }),
]);

export const FoodCandidateSchema = z.object({
  query: z.string().trim().min(1).max(160),
  grams: z.number().positive().max(MAX_FOOD_GRAMS).nullable(),
  estimated: z.boolean(),
});

export const FoodRecognitionResponseSchema = z.object({
  items: z.array(FoodCandidateSchema).max(16),
  transcript: z.string().max(1500).nullable(),
});
export const FoodRecognitionStatusSchema = z.object({ available: z.boolean() });

export type FoodRecognitionRequest = z.infer<typeof FoodRecognitionRequestSchema>;
export type FoodRecognitionResponse = z.infer<typeof FoodRecognitionResponseSchema>;
