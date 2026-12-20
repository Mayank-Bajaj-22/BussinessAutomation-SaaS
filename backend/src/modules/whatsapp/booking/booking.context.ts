import { randomUUID } from "node:crypto";
import { ConversationStep } from "@prisma/client";
import {
    BOOKING_SESSION_TTL_MS,
    BOOKING_STEP_TRANSITIONS,
} from "./booking.constants.js";
import { bookingContextSchema } from "./booking.schema.js";
import { BookingContext } from "./booking.types.js";

export function createBookingContext(): BookingContext {
    const now = new Date();

    return {
        sessionId: randomUUID(),
        startedAt: now.toISOString(),
        expiresAt: new Date(
            now.getTime() + BOOKING_SESSION_TTL_MS,
        ).toISOString(),
    };
}

export function parseBookingContext(
    context: unknown,
): BookingContext | null {
    const result = bookingContextSchema.safeParse(context);

    return result.success ? result.data : null;
}

export function isBookingSessionExpired(
    context: BookingContext,
): boolean {
    return Date.now() >= new Date(
        context.expiresAt,
    ).getTime();
}

export function refreshBookingSession(
    context: BookingContext,
): BookingContext {
    return {
        ...context,
        expiresAt: new Date(
            Date.now() + BOOKING_SESSION_TTL_MS,
        ).toISOString(),
    };
}

export function canTransitionBookingStep(
    currentStep: ConversationStep,
    nextStep: ConversationStep,
): boolean {
    return BOOKING_STEP_TRANSITIONS[currentStep]
        .includes(nextStep);
}