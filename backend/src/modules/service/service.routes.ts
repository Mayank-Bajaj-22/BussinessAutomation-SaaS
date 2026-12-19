import express from "express";
import { createService, getById, list, update, updateStatus } from "./service.controller.js";
import { authMiddleware } from "../../common/middlewares/auth.middleware.js";
import { organizationMiddleware } from "../../common/middlewares/organization.middleware.js";
import { authorize } from "../../common/middlewares/authorize.middleware.js";
import { MembershipRole } from "@prisma/client";

const router = express.Router();

router.use(authMiddleware);
router.use(organizationMiddleware);

router
    .route("/")
    .post(
        authorize(
            MembershipRole.OWNER,
            MembershipRole.ADMIN,
        ),
        createService,
    )
    .get(list);

router
    .route("/:serviceId")
    .get(getById)
    .patch(
        authorize(
            MembershipRole.OWNER,
            MembershipRole.ADMIN,
        ),
        update,
    );

router
    .route("/:serviceId/status")
    .patch(
        authorize(
            MembershipRole.OWNER,
            MembershipRole.ADMIN,
        ),
        updateStatus,
    );

export default router;