import { z } from "zod";

export const bookingServiceOptionSchema = z.object({
    id: z.uuid(),
    name: z.string(),
    durationMinutes: z.number().int().positive(),
    price: z.string(),
});

export const bookingStaffOptionSchema = z.object({
    id: z.uuid(),
    name: z.string(),
});

export const bookingSlotOptionSchema = z.object({
    staffId: z.uuid(),
    staffName: z.string(),
    startAt: z.iso.datetime(),
    endAt: z.iso.datetime(),
    localStartTime: z.string(),
    localEndTime: z.string(),
});

export const bookingContextSchema = z.strictObject({
    sessionId: z.uuid(),

    serviceId: z.uuid().optional(),
    staffId: z.uuid().optional(),

    date: z.iso.date().optional(),
    timezone: z.string().optional(),

    startAt: z.iso.datetime().optional(),
    endAt: z.iso.datetime().optional(),

    appointmentId: z.uuid().optional(),

    serviceOptions: z.array(
        bookingServiceOptionSchema,
    ).optional(),

    staffOptions: z.array(
        bookingStaffOptionSchema,
    ).optional(),

    slotOptions: z.array(
        bookingSlotOptionSchema,
    ).optional(),

    startedAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
});