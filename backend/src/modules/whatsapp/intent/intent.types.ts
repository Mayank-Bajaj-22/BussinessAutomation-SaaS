import { ConversationIntent } from "@prisma/client";

export interface IntentDetectionResult {
    intent: ConversationIntent;
    matchedKeyword: string | null;
}

export interface IIntentDetector {
    detect(message: string): IntentDetectionResult;
}