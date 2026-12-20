import {
    Appointment,
    AppointmentStatus,
    Prisma,
} from "@prisma/client";

import { AppError } from "../../common/errors/AppError.js";

import {
    IAppointmentRepository,
} from "./appointment.repository.interface.js";

import {
    CreateAppointmentDTO,
    ListAppointmentsQuery,
    UpdateAppointmentStatusDTO,
} from "./appointment.types.js";

const ALLOWED_TRANSITIONS: Record<
    AppointmentStatus,
    AppointmentStatus[]
> = {
    PENDING: [
        AppointmentStatus.CONFIRMED,
        AppointmentStatus.CANCELLED,
    ],

    CONFIRMED: [
        AppointmentStatus.CANCELLED,
        AppointmentStatus.COMPLETED,
        AppointmentStatus.NO_SHOW,
    ],

    CANCELLED: [],
    COMPLETED: [],
    NO_SHOW: [],
};

export class AppointmentService {
    constructor(
        private readonly appointmentRepo:
            IAppointmentRepository,
    ) {}

    private verifyIdempotencyPayload(
        existing: Appointment,
        input: CreateAppointmentDTO,
    ): Appointment {
        const matches =
            existing.contactId === input.contactId &&
            existing.serviceId === input.serviceId &&
            existing.staffId === input.staffId &&
            existing.startAt.getTime() ===
                new Date(input.startAt).getTime() &&
            existing.customerNote ===
                (input.customerNote ?? null);

        if (!matches) {
            throw new AppError(
                "Idempotency key already used with a different payload",
                409,
            );
        }

        return existing;
    }

    async createAppointment(
        organizationId: string,
        input: CreateAppointmentDTO,
    ) {
        if (input.idempotencyKey) {
            const existing =
                await this.appointmentRepo.findByIdempotencyKey(
                    organizationId,
                    input.idempotencyKey,
                );

            if (existing) {
                return this.verifyIdempotencyPayload(
                    existing,
                    input,
                );
            }
        }

        try {
            return await this.appointmentRepo.create({
                organizationId,
                ...input,
            });
        } catch (error: unknown) {
            // Recover concurrent retries using the same key.
            if (input.idempotencyKey) {
                const existing =
                    await this.appointmentRepo.findByIdempotencyKey(
                        organizationId,
                        input.idempotencyKey,
                    );

                if (existing) {
                    return this.verifyIdempotencyPayload(
                        existing,
                        input,
                    );
                }
            }

            if (error instanceof AppError) {
                throw error;
            }

            if (
                error instanceof
                    Prisma.PrismaClientKnownRequestError
            ) {
                const details = [
                    error.message,
                    JSON.stringify(error.meta ?? {}),
                ].join(" ");

                if (
                    details.includes(
                        "appointments_staff_no_overlap",
                    ) ||
                    details.includes("23P01")
                ) {
                    throw new AppError(
                        "Staff member already has an overlapping appointment",
                        409,
                    );
                }
            }

            throw error;
        }
    }

    async getAppointment(
        organizationId: string,
        appointmentId: string,
    ) {
        const appointment =
            await this.appointmentRepo.findById(
                organizationId,
                appointmentId,
            );

        if (!appointment) {
            throw new AppError(
                "Appointment not found",
                404,
            );
        }

        return appointment;
    }

    async listAppointments(
        organizationId: string,
        query: ListAppointmentsQuery,
    ) {
        const result =
            await this.appointmentRepo.list({
                organizationId,
                query,
            });

        return {
            ...result,
            page: query.page,
            limit: query.limit,
            totalPages: Math.ceil(
                result.total / query.limit,
            ),
        };
    }

    async updateAppointmentStatus(
        organizationId: string,
        appointmentId: string,
        input: UpdateAppointmentStatusDTO,
    ) {
        const current = await this.getAppointment(
            organizationId,
            appointmentId,
        );

        if (
            !ALLOWED_TRANSITIONS[current.status]
                .includes(input.status)
        ) {
            throw new AppError(
                `Cannot transition appointment from ${current.status} to ${input.status}`,
                409,
            );
        }

        if (
            input.status === AppointmentStatus.CANCELLED &&
            !input.cancellationReason
        ) {
            throw new AppError(
                "Cancellation reason is required",
                400,
            );
        }

        const now = new Date();

        if (
            input.status === AppointmentStatus.COMPLETED &&
            current.endAt > now
        ) {
            throw new AppError(
                "Appointment has not ended yet",
                409,
            );
        }

        if (
            input.status === AppointmentStatus.NO_SHOW &&
            current.startAt > now
        ) {
            throw new AppError(
                "Appointment has not started yet",
                409,
            );
        }

        const updated =
            await this.appointmentRepo.updateStatus({
                organizationId,
                appointmentId,
                expectedStatus: current.status,
                data: input,
            });

        if (!updated) {
            throw new AppError(
                "Appointment status changed concurrently. Please retry.",
                409,
            );
        }

        return updated;
    }
}