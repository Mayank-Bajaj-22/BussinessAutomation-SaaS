import { ConversationIntent } from "@prisma/client";
import { INTENT_RULES } from "./intent.constants.js";
import {
    IIntentDetector,
    IntentDetectionResult,
} from "./intent.types.js";

export class IntentDetector implements IIntentDetector {
    detect(message: string): IntentDetectionResult {
        const normalizedMessage = this.normalize(message);

        if (!normalizedMessage) {
            return this.getUnknownIntent();
        }

        for (const rule of INTENT_RULES) {
            const keywords = [...rule.keywords].sort(
                (a, b) => b.length - a.length,
            );

            for (const keyword of keywords) {
                if (this.matchesKeyword(normalizedMessage, keyword)) {
                    return {
                        intent: rule.intent,
                        matchedKeyword: keyword,
                    };
                }
            }
        }

        return this.getUnknownIntent();
    }

    private normalize(message: string): string {
        return message
            .normalize("NFKC")
            .toLowerCase()
            .replace(/[^\p{L}\p{N}\p{M}\s]/gu, " ")
            .replace(/\s+/g, " ")
            .trim();
    }

    private matchesKeyword(
        message: string,
        keyword: string,
    ): boolean {
        return ` ${message} `.includes(
            ` ${this.normalize(keyword)} `,
        );
    }

    private getUnknownIntent(): IntentDetectionResult {
        return {
            intent: ConversationIntent.NONE,
            matchedKeyword: null,
        };
    }
}