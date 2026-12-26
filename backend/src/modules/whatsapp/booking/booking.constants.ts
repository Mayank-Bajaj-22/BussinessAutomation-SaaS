import { ConversationStep } from "@prisma/client";

export const BOOKING_SESSION_TTL_MS =
    30 * 60 * 1000;

export const MAX_ADVANCE_BOOKING_DAYS = 90;

export const BOOKING_STEP_TRANSITIONS:
    Record<ConversationStep, readonly ConversationStep[]> = {
        IDLE: [
            ConversationStep.WAITING_FOR_SERVICE,
        ],

        WAITING_FOR_SERVICE: [
            ConversationStep.WAITING_FOR_STAFF,
            ConversationStep.IDLE,
        ],

        WAITING_FOR_STAFF: [
            ConversationStep.WAITING_FOR_SERVICE,
            ConversationStep.WAITING_FOR_DATE,
            ConversationStep.IDLE,
        ],

        WAITING_FOR_DATE: [
            ConversationStep.WAITING_FOR_SERVICE,
            ConversationStep.WAITING_FOR_STAFF,
            ConversationStep.WAITING_FOR_TIME,
            ConversationStep.IDLE,
        ],

        WAITING_FOR_TIME: [
            ConversationStep.WAITING_FOR_SERVICE,
            ConversationStep.WAITING_FOR_STAFF,
            ConversationStep.WAITING_FOR_DATE,
            ConversationStep.WAITING_FOR_CONFIRMATION,
            ConversationStep.IDLE,
        ],

        WAITING_FOR_CONFIRMATION: [
            ConversationStep.COMPLETED,
            ConversationStep.WAITING_FOR_TIME,
            ConversationStep.WAITING_FOR_DATE,
            ConversationStep.IDLE,
        ],

        COMPLETED: [
            ConversationStep.IDLE,
        ],
    };