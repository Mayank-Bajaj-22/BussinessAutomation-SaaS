import { ConversationIntent, ConversationState, ConversationStep } from "@prisma/client";
import { ConversationStateService } from "../conversation-state/conversation-state.service.js";
import { IncomingMessageContext } from "../incoming/incoming-message.types.js";
import { BookingService } from "./booking.service.js";
import { BookingContext } from "./booking.types.js";
import { createBookingContext, parseBookingContext, isBookingSessionExpired, canTransitionBookingStep, refreshBookingSession } from "./booking.context.js";
import { formatInTimeZone } from "date-fns-tz";
import { AppError } from "../../../common/errors/AppError.js";
import { MAX_ADVANCE_BOOKING_DAYS } from "./booking.constants.js";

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

            case ConversationStep.WAITING_FOR_STAFF:
                await this.handleStaffSelection(
                    context,
                    state,
                    bookingContext,
                );
                break;

            case ConversationStep.WAITING_FOR_DATE:
                await this.handleDateSelection(
                    context,
                    state,
                    bookingContext,
                );
                break;

            case ConversationStep.WAITING_FOR_TIME:
                await this.handleTimeSelection(
                    context,
                    state,
                    bookingContext,
                );
                break;

            case ConversationStep.WAITING_FOR_CONFIRMATION:
                await this.handleConfirmation(
                    context,
                    state,
                    bookingContext,
                );
                break;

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

    private async handleStaffSelection(
        context: IncomingMessageContext,
        state: ConversationState,
        bookingContext: BookingContext,
    ): Promise<void> {
        const serviceId = bookingContext.serviceId;
        const staffOptions = bookingContext.staffOptions ?? [];

        if (!serviceId || staffOptions.length === 0) {
            await this.resetBooking(context, state);

            await this.bookingService.sendReply(
                context,
                'Booking options are unavailable. Type "book" to restart.',
            );

            return;
        }

        // Revalidate selected service.
        const service =
            await this.bookingService.getActiveService(
                context.organizationId,
                serviceId,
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

        // Validate customer selection.
        const selectedIndex =
            this.bookingService.parseOptionSelection(
                context.message.body ?? "",
                staffOptions.length,
            );

        if (selectedIndex === null) {
            await this.bookingService.sendReply(
                context,
                [
                    "Invalid selection. Please enter a valid staff number.",
                    "",
                    this.bookingService.buildStaffSelectionMessage(
                        service,
                        staffOptions,
                    ),
                ].join("\n"),
            );

            return;
        }

        const selectedOption = staffOptions[selectedIndex];

        if (!selectedOption) {
            throw new Error("Selected staff option not found");
        }

        // Fetch latest active staff assignments.
        const activeStaff =
            await this.bookingService.getAvailableStaff(
                context.organizationId,
                serviceId,
            );

        const selectedStaff = activeStaff.find(
            (staff) => staff.id === selectedOption.id,
        );

        // Staff may have been removed or deactivated.
        if (!selectedStaff) {
            if (activeStaff.length === 0) {
                await this.refreshServiceOptions(
                    context,
                    state,
                    bookingContext,
                    "No active staff members are available for this service.",
                );

                return;
            }

            const updatedContext = refreshBookingSession({
                ...bookingContext,
                staffOptions: activeStaff,
            });

            await this.conversationStateService.updateState({
                conversationId: context.conversationId,
                expectedVersion: state.version,
                step: ConversationStep.WAITING_FOR_STAFF,
                context: updatedContext,
            });

            await this.bookingService.sendReply(
                context,
                [
                    "The selected staff member is no longer available.",
                    "",
                    this.bookingService.buildStaffSelectionMessage(
                        service,
                        activeStaff,
                    ),
                ].join("\n"),
            );

            return;
        }

        // Validate state transition.
        if (
            !canTransitionBookingStep(
                state.step,
                ConversationStep.WAITING_FOR_DATE,
            )
        ) {
            throw new Error("Invalid booking state transition");
        }

        const updatedContext = refreshBookingSession({
            ...bookingContext,

            serviceId: service.id,
            staffId: selectedStaff.id,

            serviceOptions: bookingContext.serviceOptions?.map(
                (option) =>
                    option.id === service.id ? service : option,
            ) ?? [service],

            staffOptions: activeStaff,
        });

        // Persist selected staff and next state.
        await this.conversationStateService.updateState({
            conversationId: context.conversationId,
            expectedVersion: state.version,
            step: ConversationStep.WAITING_FOR_DATE,
            context: updatedContext,
        });

        await this.bookingService.sendReply(
            context,
            this.bookingService.buildDateSelectionMessage(
                service,
                selectedStaff,
            ),
        );
    }

    private async handleDateSelection(
        context: IncomingMessageContext,
        state: ConversationState,
        bookingContext: BookingContext,
    ): Promise<void> {
        const { serviceId, staffId } = bookingContext;

        if (!serviceId || !staffId) {
            await this.resetBooking(context, state);

            await this.bookingService.sendReply(
                context,
                'Booking details are missing. Type "book" to restart.',
            );

            return;
        }

        // 1. Validate date format.
        const date = this.bookingService.parseBookingDate(
            context.message.body ?? "",
        );

        if (!date) {
            await this.bookingService.sendReply(
                context,
                "Invalid date. Please enter a valid date in YYYY-MM-DD format.",
            );

            return;
        }

        // 2. Fetch organization timezone.
        const timezone =
            await this.bookingService.getOrganizationTimezone(
                context.organizationId,
            );

        // 3. Reject past dates.
        if (
            this.bookingService.isPastDate(
                date,
                timezone,
            )
        ) {
            await this.bookingService.sendReply(
                context,
                "You cannot book an appointment for a past date. Please select another date.",
            );

            return;
        }

        // 4. Validate maximum advance booking date.
        const today = formatInTimeZone(
            new Date(),
            timezone,
            "yyyy-MM-dd",
        );

        const maxDate = new Date(
            `${today}T00:00:00.000Z`,
        );

        maxDate.setUTCDate(
            maxDate.getUTCDate() +
            MAX_ADVANCE_BOOKING_DAYS,
        );

        const maxDateString =
            maxDate.toISOString().slice(0, 10);

        if (date > maxDateString) {
            await this.bookingService.sendReply(
                context,
                `Appointments can only be booked up to ${MAX_ADVANCE_BOOKING_DAYS} days in advance. Please select another date.`,
            );

            return;
        }

        // 5. Revalidate selected service.
        const service =
            await this.bookingService.getActiveService(
                context.organizationId,
                serviceId,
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

        // 6. Revalidate selected staff.
        const activeStaff =
            await this.bookingService.getAvailableStaff(
                context.organizationId,
                serviceId,
            );

        const selectedStaff = activeStaff.find(
            (staff) => staff.id === staffId,
        );

        if (!selectedStaff) {
            if (activeStaff.length === 0) {
                await this.refreshServiceOptions(
                    context,
                    state,
                    bookingContext,
                    "No active staff members are available for this service.",
                );

                return;
            }

            const updatedContext = refreshBookingSession({
                sessionId: bookingContext.sessionId,
                startedAt: bookingContext.startedAt,
                expiresAt: bookingContext.expiresAt,

                serviceId,

                serviceOptions:
                    bookingContext.serviceOptions?.map(
                        (option) =>
                            option.id === service.id
                                ? service
                                : option,
                    ) ?? [service],

                staffOptions: activeStaff,
            });

            await this.conversationStateService.updateState({
                conversationId: context.conversationId,
                expectedVersion: state.version,
                step: ConversationStep.WAITING_FOR_STAFF,
                context: updatedContext,
            });

            await this.bookingService.sendReply(
                context,
                [
                    "The selected staff member is no longer available.",
                    "",
                    this.bookingService.buildStaffSelectionMessage(
                        service,
                        activeStaff,
                    ),
                ].join("\n"),
            );

            return;
        }

        // 7. Fetch available slots.
        const availability = await this.bookingService
            .getAvailableSlots(
                context.organizationId,
                serviceId,
                staffId,
                date,
            )
            .catch(async (error: unknown) => {
                if (
                    error instanceof AppError &&
                    error.statusCode === 404
                ) {
                    await this.refreshServiceOptions(
                        context,
                        state,
                        bookingContext,
                        "The selected service is no longer available.",
                    );

                    return null;
                }

                throw error;
            });

        if (!availability) return;

        // Organization timezone may have changed.
        if (availability.timezone !== timezone) {
            await this.bookingService.sendReply(
                context,
                "Business timezone has changed. Please enter your preferred date again.",
            );

            return;
        }

        // 8. Handle unavailable dates.
        if (availability.slots.length === 0) {
            await this.bookingService.sendReply(
                context,
                [
                    `No available slots for ${selectedStaff.name} on ${date}.`,
                    "",
                    "Please enter another date in YYYY-MM-DD format.",
                ].join("\n"),
            );

            return;
        }

        // 9. Validate state transition.
        if (
            !canTransitionBookingStep(
                state.step,
                ConversationStep.WAITING_FOR_TIME,
            )
        ) {
            throw new Error("Invalid booking state transition");
        }

        // 10. Save available slots in booking context.
        const updatedContext = refreshBookingSession({
            sessionId: bookingContext.sessionId,
            startedAt: bookingContext.startedAt,
            expiresAt: bookingContext.expiresAt,

            serviceId,
            staffId,

            serviceOptions:
                bookingContext.serviceOptions?.map(
                    (option) =>
                        option.id === service.id
                            ? service
                            : option,
                ) ?? [service],

            staffOptions: activeStaff,

            date,
            timezone: availability.timezone,
            slotOptions: availability.slots,
        });

        // 11. Update conversation state.
        await this.conversationStateService.updateState({
            conversationId: context.conversationId,
            expectedVersion: state.version,
            step: ConversationStep.WAITING_FOR_TIME,
            context: updatedContext,
        });

        // 12. Send available slots.
        await this.bookingService.sendReply(
            context,
            this.bookingService.buildSlotSelectionMessage(
                service,
                selectedStaff,
                date,
                availability.timezone,
                availability.slots,
            ),
        );
    }

    private async handleTimeSelection(
        context: IncomingMessageContext,
        state: ConversationState,
        bookingContext: BookingContext,
    ): Promise<void> {
        const message = context.message.body
            ?.trim()
            .toLowerCase();

        const {
            serviceId,
            staffId,
            date,
            timezone,
            slotOptions,
        } = bookingContext;

        if (
            !serviceId ||
            !staffId ||
            !date ||
            !timezone ||
            !slotOptions?.length
        ) {
            await this.resetBooking(context, state);

            await this.bookingService.sendReply(
                context,
                'Booking details are unavailable. Type "book" to restart.',
            );

            return;
        }

        // 1. Revalidate selected service.
        const service =
            await this.bookingService.getActiveService(
                context.organizationId,
                serviceId,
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

        // 2. Revalidate selected staff.
        const activeStaff =
            await this.bookingService.getAvailableStaff(
                context.organizationId,
                serviceId,
            );

        const staff = activeStaff.find(
            (member) => member.id === staffId,
        );

        if (!staff) {
            if (activeStaff.length === 0) {
                await this.refreshServiceOptions(
                    context,
                    state,
                    bookingContext,
                    "No active staff members are available for this service.",
                );

                return;
            }

            const updatedContext = refreshBookingSession({
                sessionId: bookingContext.sessionId,
                startedAt: bookingContext.startedAt,
                expiresAt: bookingContext.expiresAt,

                serviceId,

                serviceOptions:
                    bookingContext.serviceOptions?.map(
                        (option) =>
                            option.id === service.id
                                ? service
                                : option,
                    ) ?? [service],

                staffOptions: activeStaff,
            });

            await this.conversationStateService.updateState({
                conversationId: context.conversationId,
                expectedVersion: state.version,
                step: ConversationStep.WAITING_FOR_STAFF,
                context: updatedContext,
            });

            await this.bookingService.sendReply(
                context,
                [
                    "The selected staff member is no longer available.",
                    "",
                    this.bookingService.buildStaffSelectionMessage(
                        service,
                        activeStaff,
                    ),
                ].join("\n"),
            );

            return;
        }

        // 3. Prepare context without previous date or slots.
        const baseContext: BookingContext = {
            sessionId: bookingContext.sessionId,
            startedAt: bookingContext.startedAt,
            expiresAt: bookingContext.expiresAt,

            serviceId,
            staffId,

            serviceOptions:
                bookingContext.serviceOptions?.map(
                    (option) =>
                        option.id === service.id
                            ? service
                            : option,
                ) ?? [service],

            staffOptions: activeStaff,
        };

        // 4. Handle back navigation.
        if (message === "back") {
            await this.returnToDateSelection(
                context,
                state,
                baseContext,
            );

            return;
        }

        // 5. Validate numeric slot selection.
        const selectedIndex =
            this.bookingService.parseOptionSelection(
                context.message.body ?? "",
                slotOptions.length,
            );

        if (selectedIndex === null) {
            await this.bookingService.sendReply(
                context,
                [
                    "Invalid selection. Please enter a valid slot number.",
                    "",
                    this.bookingService.buildSlotSelectionMessage(
                        service,
                        staff,
                        date,
                        timezone,
                        slotOptions,
                    ),
                ].join("\n"),
            );

            return;
        }

        const selectedSlot = slotOptions[selectedIndex];

        if (!selectedSlot) {
            throw new Error("Selected slot not found");
        }

        // 6. Fetch latest availability.
        const availability = await this.bookingService
            .getAvailableSlots(
                context.organizationId,
                serviceId,
                staffId,
                date,
            )
            .catch(async (error: unknown) => {
                if (
                    error instanceof AppError &&
                    error.statusCode === 404
                ) {
                    await this.refreshServiceOptions(
                        context,
                        state,
                        bookingContext,
                        "The selected service is no longer available.",
                    );

                    return null;
                }

                throw error;
            });

        if (!availability) return;

        // 7. Handle timezone changes.
        if (availability.timezone !== timezone) {
            await this.returnToDateSelection(
                context,
                state,
                baseContext,
                "Business timezone has changed. Please select your date again.",
            );

            return;
        }

        // 8. Check whether any slots remain.
        if (availability.slots.length === 0) {
            await this.returnToDateSelection(
                context,
                state,
                baseContext,
                "No available slots remain for this date.",
            );

            return;
        }

        // 9. Match the exact selected slot.
        const availableSlot = availability.slots.find(
            (slot) =>
                slot.staffId === selectedSlot.staffId &&
                slot.startAt === selectedSlot.startAt &&
                slot.endAt === selectedSlot.endAt,
        );

        // 10. Handle unavailable selected slot.
        if (!availableSlot) {
            const updatedContext = refreshBookingSession({
                ...baseContext,
                date,
                timezone: availability.timezone,
                slotOptions: availability.slots,
            });

            await this.conversationStateService.updateState({
                conversationId: context.conversationId,
                expectedVersion: state.version,
                step: ConversationStep.WAITING_FOR_TIME,
                context: updatedContext,
            });

            await this.bookingService.sendReply(
                context,
                [
                    "The selected time slot is no longer available.",
                    "Please select another slot.",
                    "",
                    this.bookingService.buildSlotSelectionMessage(
                        service,
                        staff,
                        date,
                        availability.timezone,
                        availability.slots,
                    ),
                ].join("\n"),
            );

            return;
        }

        // 11. Ensure displayed duration matches the slot.
        const slotDuration =
            (
                new Date(availableSlot.endAt).getTime() -
                new Date(availableSlot.startAt).getTime()
            ) / 60_000;

        if (slotDuration !== service.durationMinutes) {
            await this.returnToDateSelection(
                context,
                state,
                baseContext,
                "Service duration has changed. Please select your date again.",
            );

            return;
        }

        // 12. Validate state transition.
        if (
            !canTransitionBookingStep(
                state.step,
                ConversationStep.WAITING_FOR_CONFIRMATION,
            )
        ) {
            throw new Error("Invalid booking state transition");
        }

        // 13. Save selected slot.
        const updatedContext = refreshBookingSession({
            ...baseContext,

            date,
            timezone: availability.timezone,

            startAt: availableSlot.startAt,
            endAt: availableSlot.endAt,

            slotOptions: availability.slots,
        });

        // 14. Persist conversation state.
        await this.conversationStateService.updateState({
            conversationId: context.conversationId,
            expectedVersion: state.version,
            step: ConversationStep.WAITING_FOR_CONFIRMATION,
            context: updatedContext,
        });

        // 15. Send booking confirmation summary.
        await this.bookingService.sendReply(
            context,
            this.bookingService.buildBookingConfirmationMessage(
                service,
                staff,
                date,
                availability.timezone,
                availableSlot,
            ),
        );
    }

    private async returnToDateSelection(
        context: IncomingMessageContext,
        state: ConversationState,
        bookingContext: BookingContext,
        reason?: string,
    ): Promise<void> {
        const service =
            bookingContext.serviceOptions?.find(
                (option) =>
                    option.id === bookingContext.serviceId,
            );

        const staff =
            bookingContext.staffOptions?.find(
                (option) =>
                    option.id === bookingContext.staffId,
            );

        if (!service || !staff) {
            await this.resetBooking(context, state);

            await this.bookingService.sendReply(
                context,
                'Booking details are missing. Type "book" to restart.',
            );

            return;
        }

        if (
            !canTransitionBookingStep(
                state.step,
                ConversationStep.WAITING_FOR_DATE,
            )
        ) {
            throw new Error("Invalid booking state transition");
        }

        const updatedContext = refreshBookingSession({
            sessionId: bookingContext.sessionId,
            startedAt: bookingContext.startedAt,
            expiresAt: bookingContext.expiresAt,

            serviceId: service.id,
            staffId: staff.id,

            serviceOptions:
                bookingContext.serviceOptions ?? [service],

            staffOptions:
                bookingContext.staffOptions ?? [staff],
        });

        await this.conversationStateService.updateState({
            conversationId: context.conversationId,
            expectedVersion: state.version,
            step: ConversationStep.WAITING_FOR_DATE,
            context: updatedContext,
        });

        const reply =
            this.bookingService.buildDateSelectionMessage(
                service,
                staff,
            );

        await this.bookingService.sendReply(
            context,
            reason ? `${reason}\n\n${reply}` : reply,
        );
    }

    private async handleConfirmation(
        context: IncomingMessageContext,
        state: ConversationState,
        bookingContext: BookingContext,
    ): Promise<void> {
        const message = context.message.body
            ?.trim()
            .toLowerCase();

        const service =
            bookingContext.serviceOptions?.find(
                (option) =>
                    option.id === bookingContext.serviceId,
            );

        const staff =
            bookingContext.staffOptions?.find(
                (option) =>
                    option.id === bookingContext.staffId,
            );

        const {
            date,
            timezone,
            startAt,
            endAt,
            slotOptions,
        } = bookingContext;

        const selectedSlot = slotOptions?.find(
            (slot) =>
                slot.staffId === bookingContext.staffId &&
                slot.startAt === startAt &&
                slot.endAt === endAt,
        );

        if (
            !service ||
            !staff ||
            !date ||
            !timezone ||
            !selectedSlot ||
            !slotOptions?.length
        ) {
            await this.resetBooking(context, state);

            await this.bookingService.sendReply(
                context,
                'Booking details are missing. Type "book" to restart.',
            );

            return;
        }

        if (message === "back") {
            if (
                !canTransitionBookingStep(
                    state.step,
                    ConversationStep.WAITING_FOR_TIME,
                )
            ) {
                throw new Error("Invalid booking state transition");
            }

            const updatedContext = refreshBookingSession({
                sessionId: bookingContext.sessionId,
                startedAt: bookingContext.startedAt,
                expiresAt: bookingContext.expiresAt,

                serviceId: service.id,
                staffId: staff.id,

                serviceOptions:
                    bookingContext.serviceOptions ?? [service],

                staffOptions:
                    bookingContext.staffOptions ?? [staff],

                date,
                timezone,
                slotOptions,
            });

            await this.conversationStateService.updateState({
                conversationId: context.conversationId,
                expectedVersion: state.version,
                step: ConversationStep.WAITING_FOR_TIME,
                context: updatedContext,
            });

            await this.bookingService.sendReply(
                context,
                this.bookingService.buildSlotSelectionMessage(
                    service,
                    staff,
                    date,
                    timezone,
                    slotOptions,
                ),
            );

            return;
        }

        if (message === "confirm") {
            await this.bookingService.sendReply(
                context,
                "Appointment confirmation is not available yet. Your appointment has not been booked.",
            );

            return;
        }

        await this.bookingService.sendReply(
            context,
            this.bookingService.buildBookingConfirmationMessage(
                service,
                staff,
                date,
                timezone,
                selectedSlot,
            ),
        );
    }
}