import { ServiceService } from "../../service/service.service.js";
import { StaffService } from "../../staff/staff.service.js";
import { MessageService } from "../message/message.service.js";
import { IncomingMessageContext } from "../incoming/incoming-message.types.js";
import {
    BookingServiceOption,
    BookingStaffOption,
} from "./booking.types.js";
import { AppError } from "../../../common/errors/AppError.js";

export class BookingService {
    constructor(
        private readonly serviceService: ServiceService,
        private readonly messageService: MessageService,
        private readonly staffService: StaffService,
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
}