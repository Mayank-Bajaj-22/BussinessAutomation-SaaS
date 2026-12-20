import { ConversationIntent } from "@prisma/client";

export const INTENT_RULES = [
    {
        intent: ConversationIntent.RESCHEDULE_APPOINTMENT,
        keywords: [
            "reschedule",
            "reschedule appointment",
            "change appointment",
            "change booking",
            "change appointment time",
            "booking change",
            "appointment change",
        ],
    },
    {
        intent: ConversationIntent.CANCEL_APPOINTMENT,
        keywords: [
            "cancel appointment",
            "cancel booking",
            "cancel my appointment",
            "cancel my booking",
            "booking cancel",
            "appointment cancel",
        ],
    },
    {
        intent: ConversationIntent.BOOK_APPOINTMENT,
        keywords: [
            "book",
            "book appointment",
            "book an appointment",
            "booking",
            "schedule appointment",
            "new appointment",
            "appointment book",
            "appointment chahiye",
            "booking karni hai",
            "appointment lena hai",
        ],
    },
    {
        intent: ConversationIntent.SUPPORT,
        keywords: [
            "help",
            "support",
            "customer support",
            "talk to someone",
            "contact support",
            "madad",
        ],
    },
] as const;