import {
    ConversationIntent,
    ConversationState,
    ConversationStep,
} from "@prisma/client";

import { ConversationStateService } from "../conversation-state/conversation-state.service.js";
import { IncomingMessageContext } from "../incoming/incoming-message.types.js";
import { BookingService } from "./booking.service.js";
import { BookingContext } from "./booking.types.js";

import {
    createBookingContext,
    parseBookingContext,
    isBookingSessionExpired,
    canTransitionBookingStep,
    refreshBookingSession,
} from "./booking.context.js";

export class BookingHandler {
    constructor(
        private readonly bookingService: BookingService,
        private readonly conversationStateService: ConversationStateService,
    ) {}

    async start(
        context: IncomingMessageContext,
        state: ConversationState,
    ): Promise<void> {
        if (
            !canTransitionBookingStep(
                state.step,
                ConversationStep.WAITING_FOR_SERVICE,
            )
        ) {
            throw new Error("Invalid booking state transition");
        }

        const services =
            await this.bookingService.getAvailableServices(
                context.organizationId,
            );

        if (services.length === 0) {
            await this.bookingService.sendReply(
                context,
                "No services are currently available. Please try again later.",
            );

            return;
        }

        const bookingContext: BookingContext = {
            ...createBookingContext(),
            serviceOptions: services,
        };

        await this.conversationStateService.updateState({
            conversationId: context.conversationId,
            expectedVersion: state.version,
            intent: ConversationIntent.BOOK_APPOINTMENT,
            step: ConversationStep.WAITING_FOR_SERVICE,
            context: bookingContext,
        });

        await this.bookingService.sendReply(
            context,
            this.bookingService.buildServiceSelectionMessage(
                services,
            ),
        );
    }

    async handle(
        context: IncomingMessageContext,
        state: ConversationState,
    ): Promise<void> {
        const bookingContext =
            parseBookingContext(state.context);

        if (
            !bookingContext ||
            isBookingSessionExpired(bookingContext)
        ) {
            await this.resetBooking(context, state);

            await this.bookingService.sendReply(
                context,
                'Your booking session has expired. Type "book" to start again.',
            );

            return;
        }

        const message = context.message.body
            ?.trim()
            .toLowerCase();

        if (
            message === "exit" ||
            message === "stop" ||
            message === "cancel"
        ) {
            await this.resetBooking(context, state);

            await this.bookingService.sendReply(
                context,
                'Booking session ended. Type "book" to start again.',
            );

            return;
        }

        switch (state.step) {
            case ConversationStep.WAITING_FOR_SERVICE:
                await this.handleServiceSelection(
                    context,
                    state,
                    bookingContext,
                );
                break;

            case ConversationStep.WAITING_FOR_STAFF: {
                const service =
                    bookingContext.serviceOptions?.find(
                        (option) =>
                            option.id === bookingContext.serviceId,
                    );

                const staff = bookingContext.staffOptions ?? [];

                if (!service || staff.length === 0) {
                    await this.resetBooking(context, state);

                    await this.bookingService.sendReply(
                        context,
                        'Booking options are unavailable. Type "book" to restart.',
                    );

                    return;
                }

                await this.bookingService.sendReply(
                    context,
                    this.bookingService.buildStaffSelectionMessage(
                        service,
                        staff,
                    ),
                );

                break;
            }

            default:
                await this.bookingService.sendReply(
                    context,
                    'This booking step is not available yet. Type "exit" to restart.',
                );
        }
    }

    private async handleServiceSelection(
        context: IncomingMessageContext,
        state: ConversationState,
        bookingContext: BookingContext,
    ): Promise<void> {
        const services =
            bookingContext.serviceOptions ?? [];

        if (services.length === 0) {
            await this.resetBooking(context, state);

            await this.bookingService.sendReply(
                context,
                'Service options are unavailable. Type "book" to restart.',
            );

            return;
        }

        const selectedIndex =
            this.bookingService.parseOptionSelection(
                context.message.body ?? "",
                services.length,
            );

        if (selectedIndex === null) {
            await this.bookingService.sendReply(
                context,
                [
                    "Invalid selection. Please enter a valid service number.",
                    "",
                    this.bookingService.buildServiceSelectionMessage(
                        services,
                    ),
                ].join("\n"),
            );

            return;
        }

        const selectedOption = services[selectedIndex];

        if (!selectedOption) {
            throw new Error("Selected service option not found");
        }

        const service =
            await this.bookingService.getActiveService(
                context.organizationId,
                selectedOption.id,
            );

        if (!service) {
            await this.refreshServiceOptions(
                context,
                state,
                bookingContext,
                "The selected service is no longer available.",
            );

            return;
        }

        const staff =
            await this.bookingService.getAvailableStaff(
                context.organizationId,
                service.id,
            );

        if (staff.length === 0) {
            await this.bookingService.sendReply(
                context,
                [
                    "No active staff members are assigned to this service.",
                    "Please select another service.",
                    "",
                    this.bookingService.buildServiceSelectionMessage(
                        services,
                    ),
                ].join("\n"),
            );

            return;
        }

        if (
            !canTransitionBookingStep(
                state.step,
                ConversationStep.WAITING_FOR_STAFF,
            )
        ) {
            throw new Error("Invalid booking state transition");
        }

        const updatedContext = refreshBookingSession({
            ...bookingContext,
            serviceId: service.id,
            serviceOptions: services.map((option) =>
                option.id === service.id ? service : option,
            ),
            staffOptions: staff,
        });

        await this.conversationStateService.updateState({
            conversationId: context.conversationId,
            expectedVersion: state.version,
            step: ConversationStep.WAITING_FOR_STAFF,
            context: updatedContext,
        });

        await this.bookingService.sendReply(
            context,
            this.bookingService.buildStaffSelectionMessage(
                service,
                staff,
            ),
        );
    }

    private async refreshServiceOptions(
        context: IncomingMessageContext,
        state: ConversationState,
        bookingContext: BookingContext,
        reason: string,
    ): Promise<void> {
        const services =
            await this.bookingService.getAvailableServices(
                context.organizationId,
            );

        if (services.length === 0) {
            await this.resetBooking(context, state);

            await this.bookingService.sendReply(
                context,
                "No services are currently available. Please try again later.",
            );

            return;
        }

        const updatedContext = refreshBookingSession({
            sessionId: bookingContext.sessionId,
            startedAt: bookingContext.startedAt,
            expiresAt: bookingContext.expiresAt,
            serviceOptions: services,
        });

        await this.conversationStateService.updateState({
            conversationId: context.conversationId,
            expectedVersion: state.version,
            step: ConversationStep.WAITING_FOR_SERVICE,
            context: updatedContext,
        });

        await this.bookingService.sendReply(
            context,
            [
                reason,
                "",
                this.bookingService.buildServiceSelectionMessage(
                    services,
                ),
            ].join("\n"),
        );
    }

    private async resetBooking(
        context: IncomingMessageContext,
        state: ConversationState,
    ): Promise<void> {
        await this.conversationStateService.updateState({
            conversationId: context.conversationId,
            expectedVersion: state.version,
            intent: ConversationIntent.NONE,
            step: ConversationStep.IDLE,
            context: {},
        });
    }
}