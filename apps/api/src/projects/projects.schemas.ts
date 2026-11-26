import { charterSchema } from "@studio/shared";
import { z } from "zod";

export const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(120),
  /** Shared by every création: audience, tone, offer, dates… */
  context: z.string().max(5_000).default(""),
  brandId: z.string().uuid().optional(),
});
export type CreateProject = z.infer<typeof createProjectSchema>;

/** The charter is saved whole: the page sends it back with every change. */
export const updateProjectSchema = createProjectSchema.partial().extend({ charter: charterSchema.optional() });
export type UpdateProject = z.infer<typeof updateProjectSchema>;
