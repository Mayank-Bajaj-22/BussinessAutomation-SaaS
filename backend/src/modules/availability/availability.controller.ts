import { Request, Response } from "express";
import { CatchAsync } from "../../common/utils/CatchAsync.js";
import { availabilityQuerySchema } from "./availability.schema.js";
import { AppError } from "../../common/errors/AppError.js";
import { availabilityService } from "./availability.container.js";
import { sendResponse } from "../../common/utils/sendResponse.js";

export const getAvailability = CatchAsync(
    async (req: Request, res: Response) => {
        const query = availabilityQuerySchema.parse(req.query);

        const organizationId = req.organization?.id;

        if (!organizationId) {
            throw new AppError(
                "Organization context is missing",
                403,
            );
        }

        const result =
            await availabilityService.getAvailableSlots({
                organizationId,
                serviceId: query.serviceId,
                date: query.date,
            });

        sendResponse(res, 200, {
            success: true,
            message: "Availability fetched successfully",
            data: result,
        });
    },
);