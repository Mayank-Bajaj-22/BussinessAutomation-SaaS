import { ServiceService } from "../../service/service.service.js";
import { StaffService } from "../../staff/staff.service.js";
import { MessageService } from "../message/message.service.js";
import { IncomingMessageContext } from "../incoming/incoming-message.types.js";
import {
    BookingServiceOption,
    BookingSlotOption,
    BookingStaffOption,
} from "./booking.types.js";
import { AppError } from "../../../common/errors/AppError.js";
import { AvailabilityService } from "../../availability/availability.service.js";
import { OrganizationSettingsService } from "../../organization-settings/organization-settings.service.js";
import { validateTimezone } from "../../availability/availability.helper.js";
import z from "zod";
import { formatInTimeZone } from "date-fns-tz";

export class BookingService {
    constructor(
        private readonly serviceService: ServiceService,
        private readonly messageService: MessageService,
        private readonly staffService: StaffService,
        private readonly availabilityService: AvailabilityService,
        private readonly organizationSettingsService: OrganizationSettingsService,
    ) {}

    async getAvailableServices(
        organizationId: string,
    ): Promise<BookingServiceOption[]> {
        const result = await this.serviceService.listService(
            organizationId,
            {
                page: 1,
                limit: 20,
                isActive: "true",
            },
        );

        return result.items.map((service) => ({
            id: service.id,
            name: service.name,
            durationMinutes: service.durationMinutes,
            price: service.price.toFixed(2),
        }));
    }

    async getActiveService(
        organizationId: string,
        serviceId: string,
    ): Promise<BookingServiceOption | null> {
        try {
            const service = await this.serviceService.getService(
                organizationId,
                serviceId,
            );

            if (!service.isActive) {
                return null;
            }

            return {
                id: service.id,
                name: service.name,
                durationMinutes: service.durationMinutes,
                price: service.price.toFixed(2),
            };
        } catch (error: unknown) {
            if (
                error instanceof AppError &&
                error.statusCode === 404
            ) {
                return null;
            }

            throw error;
        }
    }

    async getAvailableStaff(
        organizationId: string,
        serviceId: string,
    ): Promise<BookingStaffOption[]> {
        return this.staffService.getActiveStaffByService(
            organizationId,
            serviceId,
        );
    }

    parseOptionSelection(
        message: string,
        totalOptions: number,
    ): number | null {
        const normalized = message.trim();

        if (!/^[1-9]\d*$/.test(normalized)) {
            return null;
        }

        const selection = Number(normalized);

        if (
            !Number.isSafeInteger(selection) ||
            selection > totalOptions
        ) {
            return null;
        }

        return selection - 1;
    }

    buildServiceSelectionMessage(
        services: BookingServiceOption[],
    ): string {
        const options = services.map(
            (service, index) =>
                `${index + 1}. ${service.name}\n` +
                `   Duration: ${service.durationMinutes} min\n` +
                `   Price: ${service.price}`,
        );

        return [
            "Welcome! Let's book your appointment.",
            "",
            "Please select a service:",
            "",
            ...options,
            "",
            "Reply with the service number.",
            'Type "exit" to stop booking.',
        ].join("\n");
    }

    buildStaffSelectionMessage(
        service: BookingServiceOption,
        staff: BookingStaffOption[],
    ): string {
        const options = staff.map(
            (member, index) =>
                `${index + 1}. ${member.name}`,
        );

        return [
            `You selected: ${service.name}`,
            `Duration: ${service.durationMinutes} min`,
            `Price: ${service.price}`,
            "",
            "Please select a staff member:",
            "",
            ...options,
            "",
            "Reply with the staff number.",
            'Type "exit" to stop booking.',
        ].join("\n");
    }

    async sendReply(
        context: IncomingMessageContext,
        body: string,
    ): Promise<void> {
        await this.messageService.sendTextMessage({
            organizationId: context.organizationId,
            whatsappAccountId: context.whatsappAccountId,
            contactId: context.contactId,
            body,
        });
    }

    buildDateSelectionMessage(
        service: BookingServiceOption,
        staff: BookingStaffOption,
    ): string {
        return [
            "Please select your appointment date.",
            "",
            `Service: ${service.name}`,
            `Staff: ${staff.name}`,
            `Duration: ${service.durationMinutes} min`,
            `Price: ${service.price}`,
            "",
            "Enter your preferred date in YYYY-MM-DD format.",
            "",
            'Type "exit" to stop booking.',
        ].join("\n");
    }

    async getOrganizationTimezone(
        organizationId: string,
    ): Promise<string> {
        const settings =
            await this.organizationSettingsService
                .getCurrentOrganizationSettings(organizationId);

        validateTimezone(settings.timezone);

        return settings.timezone;
    }

    parseBookingDate(message: string): string | null {
        const result = z.iso.date().safeParse(
            message.trim(),
        );

        return result.success ? result.data : null;
    }

    isPastDate(
        date: string,
        timezone: string,
    ): boolean {
        const today = formatInTimeZone(
            new Date(),
            timezone,
            "yyyy-MM-dd",
        );

        return date < today;
    }

    async getAvailableSlots(
        organizationId: string,
        serviceId: string,
        staffId: string,
        date: string,
    ) {
        const result =
            await this.availabilityService.getAvailableSlots({
                organizationId,
                serviceId,
                date,
            });

        return {
            date: result.date,
            timezone: result.timezone,

            slots: result.slots.filter(
                (slot) => slot.staffId === staffId,
            ),
        };
    }

    buildSlotSelectionMessage(
        service: BookingServiceOption,
        staff: BookingStaffOption,
        date: string,
        timezone: string,
        slots: BookingSlotOption[],
    ): string {
        const options = slots.map(
            (slot, index) =>
                `${index + 1}. ${slot.localStartTime} - ${slot.localEndTime}`,
        );

        return [
            "Available appointment slots",
            "",
            `Service: ${service.name}`,
            `Staff: ${staff.name}`,
            `Date: ${date}`,
            `Timezone: ${timezone}`,
            "",
            ...options,
            "",
            "Reply with your preferred slot number.",
            'Type "back" to select another date.',
            'Type "exit" to stop booking.',
        ].join("\n");
    }

    buildBookingConfirmationMessage(
        service: BookingServiceOption,
        staff: BookingStaffOption,
        date: string,
        timezone: string,
        slot: BookingSlotOption,
    ): string {
        return [
            "Please confirm your appointment.",
            "",
            `Service: ${service.name}`,
            `Staff: ${staff.name}`,
            `Date: ${date}`,
            `Time: ${slot.localStartTime} - ${slot.localEndTime}`,
            `Timezone: ${timezone}`,
            `Duration: ${service.durationMinutes} min`,
            `Price: ${service.price}`,
            "",
            'Reply "confirm" to book your appointment.',
            'Reply "back" to select another time slot.',
            'Reply "exit" to cancel the booking process.',
        ].join("\n");
    }
}