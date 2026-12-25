import { z } from 'zod';

export const FuelLogCreateSchema = z.object({
  date: z.string().datetime(),
  odometer: z.number().int().nonnegative(),
  quantity: z.number().positive(),
  price: z.number().positive(),
  totalCost: z.number().positive(),
  /** Whether this fill topped the tank off. Not used by the economy calculation. */
  isFullTank: z.boolean().optional(),
  /** Of the fuel, as the pump shows it, in kg/m³. */
  density: z.number().positive().max(2000).optional(),
  paymentMethod: z.string().trim().min(1).max(40).optional(),
  location: z.string().trim().min(1).max(120).optional(),
  notes: z.string().trim().min(1).optional(),
});

/** What creating a fuel log accepts: the fields, plus an id a client may make itself. */
export const FuelLogCreateRequestSchema = FuelLogCreateSchema.extend({
  id: z.string().uuid().optional(),
});

export const FuelLogUpdateSchema = FuelLogCreateSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  {
    message: 'At least one fuel log field must be provided',
  },
);

export const FuelLogSchema = FuelLogCreateSchema.extend({
  id: z.string().trim().min(1),
  vehicleId: z.string().trim().min(1),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  /** The version `If-Match` checks. Omitted by older API versions. */
  revision: z.number().int().nonnegative().optional(),
});

export type CreateFuelLogInput = z.infer<typeof FuelLogCreateSchema>;
export type CreateFuelLogRequest = z.infer<typeof FuelLogCreateRequestSchema>;
export type UpdateFuelLogInput = z.infer<typeof FuelLogUpdateSchema>;
export type FuelLog = z.infer<typeof FuelLogSchema>;
