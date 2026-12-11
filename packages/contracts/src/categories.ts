// ProvisionCategoriesResponse: master categories created vs. already present.

import { z } from 'zod';

export const ProvisionCategoriesResponseSchema = z.object({
  created: z.array(z.string()),
  existing: z.array(z.string()),
});
export type ProvisionCategoriesResponse = z.infer<typeof ProvisionCategoriesResponseSchema>;
