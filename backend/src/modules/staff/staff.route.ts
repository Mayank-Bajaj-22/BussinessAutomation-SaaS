import express from "express";
import { MembershipRole } from "@prisma/client";
import {
    assignStaffServices,
    createStaff,
    getStaffById,
    listStaff,
    updateStaff,
    updateStaffStatus,
    getStaffWorkingHours,
    updateStaffWorkingHours,
} from "./staff.controller.js";
import { authMiddleware } from "../../common/middlewares/auth.middleware.js";
import { organizationMiddleware } from "../../common/middlewares/organization.middleware.js";
import { authorize } from "../../common/middlewares/authorize.middleware.js";

const router = express.Router();

router.use(authMiddleware);
router.use(organizationMiddleware);

const canManageStaff = authorize(
    MembershipRole.OWNER,
    MembershipRole.ADMIN,
);

router
    .route("/")
    .post(canManageStaff, createStaff)
    .get(listStaff);

router
    .route("/:staffId")
    .get(getStaffById)
    .patch(canManageStaff, updateStaff);

router
    .route("/:staffId/status")
    .patch(canManageStaff, updateStaffStatus);

router
    .route("/:staffId/services")
    .put(canManageStaff, assignStaffServices);

router
    .route("/:staffId/working-hours")
    .get(getStaffWorkingHours)
    .put(canManageStaff, updateStaffWorkingHours);

export default router;