import { ConversationIntent, ConversationStep, MessageDirection, MessageType } from "@prisma/client";
import { logger } from "../../../config/logger.js";
import { ConversationStateService } from "../conversation-state/conversation-state.service.js";
import { IncomingMessageContext } from "./incoming-message.types.js";
import { IIntentDetector } from "../intent/intent.types.js";
import { BookingHandler } from "../booking/booking.handler.js";
import { BookingService } from "../booking/booking.service.js";

export class IncomingMessageHandler {
    constructor(
        private readonly conversationStateService: ConversationStateService,
        private readonly intentDetector: IIntentDetector,
        private readonly bookingHandler: BookingHandler,
        private readonly bookingService: BookingService,
    ) {}

    async handle(
        context: IncomingMessageContext,
    ): Promise<void> {
        const message = context.message;

        if (
            message.direction !== MessageDirection.INBOUND ||
            message.type !== MessageType.TEXT ||
            !message.body?.trim()
        ) {
            return;
        }

        let state =
            await this.conversationStateService.getState(
                context.conversationId,
            );

        logger.info(
            "Processing incoming WhatsApp message",
            {
                messageId: message.id,
                organizationId: context.organizationId,
                conversationId: context.conversationId,
                intent: state.intent,
                step: state.step,
                version: state.version,
            },
        );

        if (state.step === ConversationStep.COMPLETED) {
            const resetState =
                await this.conversationStateService.updateState({
                    conversationId: context.conversationId,
                    expectedVersion: state.version,
                    intent: ConversationIntent.NONE,
                    step: ConversationStep.IDLE,
                    context: {},
                });

            if (!resetState) {
                throw new Error("Conversation state not found");
            }

            state = resetState;
        }

        // Continue an existing booking session.
        if (
            state.intent === ConversationIntent.BOOK_APPOINTMENT &&
            state.step !== ConversationStep.IDLE
        ) {
            await this.bookingHandler.handle(
                context,
                state,
            );

            return;
        }

        // Other active conversation flows are not implemented yet.
        if (state.step !== ConversationStep.IDLE) {
            await this.bookingService.sendReply(
                context,
                "This conversation flow is currently unavailable.",
            );

            return;
        }

        // Detect a new intent.
        const result = this.intentDetector.detect(
            message.body,
        );

        switch (result.intent) {
            case ConversationIntent.BOOK_APPOINTMENT:
                await this.bookingHandler.start(
                    context,
                    state,
                );
                break;

            case ConversationIntent.CANCEL_APPOINTMENT:
                await this.bookingService.sendReply(
                    context,
                    "Appointment cancellation through WhatsApp is not available yet.",
                );
                break;

            case ConversationIntent.RESCHEDULE_APPOINTMENT:
                await this.bookingService.sendReply(
                    context,
                    "Appointment rescheduling through WhatsApp is not available yet.",
                );
                break;

            case ConversationIntent.SUPPORT:
                await this.bookingService.sendReply(
                    context,
                    'Type "book" to book an appointment.',
                );
                break;

            default:
                await this.bookingService.sendReply(
                    context,
                    'Hello! Type "book" to book an appointment.',
                );
        }
    }
}