import { z } from "zod";
import {
    bookingContextSchema,
    bookingServiceOptionSchema,
    bookingStaffOptionSchema,
    bookingSlotOptionSchema,
} from "./booking.schema.js";

export type BookingContext = z.infer<
    typeof bookingContextSchema
>;

export type BookingServiceOption = z.infer<
    typeof bookingServiceOptionSchema
>;

export type BookingStaffOption = z.infer<
    typeof bookingStaffOptionSchema
>;

export type BookingSlotOption = z.infer<
    typeof bookingSlotOptionSchema
>;