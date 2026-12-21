import { conversationStateService } from "../conversation-state/conversation-state.container.js";
import { intentDetector } from "../intent/intent.container.js";
import { bookingHandler, bookingService } from "../booking/booking.container.js";
import { IncomingMessageHandler } from "./incoming-message.handler.js";

export const incomingMessageHandler =
    new IncomingMessageHandler(
        conversationStateService,
        intentDetector,
        bookingHandler,
        bookingService,
    );