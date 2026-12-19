import { Request } from "express";
import { AppError } from "../../common/errors/AppError.js";

function getOrganizationId(req: Request): string {
    const organizationId = req.organization?.id;

    if (!organizationId) {
        throw new AppError(
            "Organization context is missing.",
            403,
        );
    }

    return organizationId;
}

export { getOrganizationId };