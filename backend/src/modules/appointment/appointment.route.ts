import express from "express";
import {
    createAppointment,
    getAppointmentById,
    listAppointments,
    updateAppointmentStatus,
} from "./appointment.controller.js";
import { authMiddleware } from "../../common/middlewares/auth.middleware.js";
import { organizationMiddleware } from "../../common/middlewares/organization.middleware.js";

const router = express.Router();

router.use(
    authMiddleware,
);

router.use(
    organizationMiddleware,
);

router
    .route("/")
    .post(createAppointment)
    .get(listAppointments);

router
    .route("/:appointmentId")
    .get(getAppointmentById);

router
    .route("/:appointmentId/status")
    .patch(updateAppointmentStatus);

export default router;