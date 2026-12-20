import { DayOfWeek } from "@prisma/client";
import { z } from "zod";

const nameSchema = z
    .string()
    .trim()
    .min(2, "Name must have at least 2 characters")
    .max(100, "Name cannot exceed 100 characters");

const emailSchema = z
    .email("Invalid email address")
    .trim()
    .max(254)
    .transform((value) => value.toLowerCase())
    .nullable()
    .optional();

const phoneSchema = z
    .string()
    .trim()
    .min(7, "Phone number is too short")
    .max(20, "Phone number is too long")
    .nullable()
    .optional();

export const createStaffSchema = z
    .object({
        name: nameSchema,
        email: emailSchema,
        phone: phoneSchema,
    });

export const updateStaffSchema = z
    .object({
        name: nameSchema.optional(),
        email: emailSchema,
        phone: phoneSchema,
    })
    .refine(
        (data) => 
            data.name !== undefined ||
            data.email !== undefined ||
            data.phone !== undefined,
            {
                message: "At least one field must be provided",
            },
    );

export const staffIdParamsSchema = z
    .object({
        staffId: z.string("Invalid staff ID"),
    });

export const staffListQuerySchema = z
    .object({
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
        search: z.string().trim().max(100).optional(),
        isActive: z.enum(["true", "false"]).optional(),
    });

export const staffStatusSchema = z
    .object({
        isActive: z.boolean(),
    });

export const assignStaffServicesSchema = z
    .object({
        serviceIds: z.array(z.string()).max(100),
    });

const timeSchema = z
    .string()
    .regex(
        /^([01]\d|2[0-3]):([0-5]\d)$/,
        "Invalid time format. Use HH:mm",
    );

const staffWorkingHourSchema = z
    .strictObject({
        dayOfWeek: z.enum(DayOfWeek),
        isWorking: z.boolean(),

        startTime: timeSchema.nullable().optional(),
        endTime: timeSchema.nullable().optional(),

        breakStart: timeSchema.nullable().optional(),
        breakEnd: timeSchema.nullable().optional(),
    })
    .superRefine((data, ctx) => {
        const {
            isWorking,
            startTime,
            endTime,
            breakStart,
            breakEnd,
        } = data;

        if (!isWorking) {
            if (
                startTime || endTime ||
                breakStart || breakEnd
            ) {
                ctx.addIssue({
                    code: "custom",
                    message: "Non-working days cannot have working or break times",
                    path: ["isWorking"],
                });
            }

            return;
        }

        if (!startTime || !endTime) {
            ctx.addIssue({
                code: "custom",
                message: "Start time and end time are required",
                path: ["startTime"],
            });

            return;
        }

        if (startTime >= endTime) {
            ctx.addIssue({
                code: "custom",
                message: "End time must be after start time",
                path: ["endTime"],
            });
        }

        if (Boolean(breakStart) !== Boolean(breakEnd)) {
            ctx.addIssue({
                code: "custom",
                message: "Both break start and break end are required",
                path: ["breakStart"],
            });
        }

        if (breakStart && breakEnd) {
            if (
                breakStart >= breakEnd ||
                breakStart < startTime ||
                breakEnd > endTime
            ) {
                ctx.addIssue({
                    code: "custom",
                    message: "Break must be within working hours",
                    path: ["breakStart"],
                });
            }
        }
    });

export const updateStaffWorkingHoursSchema = z
    .strictObject({
        workingHours: z
            .array(staffWorkingHourSchema)
            .length(7),
    })
    .superRefine((data, ctx) => {
        const days = new Set(
            data.workingHours.map(
                (hour) => hour.dayOfWeek,
            ),
        );

        if (days.size !== 7) {
            ctx.addIssue({
                code: "custom",
                message: "All seven unique days are required",
                path: ["workingHours"],
            });
        }
    });

export type UpdateStaffWorkingHoursInput = z.infer<typeof updateStaffWorkingHoursSchema>;
export type CreateStaffInput = z.infer<typeof createStaffSchema>;
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;
export type StaffListQuery = z.infer<typeof staffListQuerySchema>;
export type AssignStaffServicesInput = z.infer<typeof assignStaffServicesSchema>;