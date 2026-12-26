import { serviceService } from "../../service/service.container.js";
import { staffService } from "../../staff/staff.container.js";
import { availabilityService } from "../../availability/availability.container.js";
import { organizationSettingsService } from "../../organization-settings/organization-settings.container.js";
import { messageService } from "../message/message.container.js";
import { conversationStateService } from "../conversation-state/conversation-state.container.js";
import { BookingService } from "./booking.service.js";
import { BookingHandler } from "./booking.handler.js";

const bookingService = new BookingService(
    serviceService,
    messageService,
    staffService,
    availabilityService,
    organizationSettingsService,
);

const bookingHandler = new BookingHandler(
    bookingService,
    conversationStateService,
);

export {
    bookingService,
    bookingHandler,
};