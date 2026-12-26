import { Prisma, Appointment, AppointmentStatus } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import {
    IAppointmentRepository,
    ICreateAppointmentData,
    IListAppointmentsInput,
    IUpdateAppointmentStatusData,
    } from "./appointment.repository.interface.js";
import { AppError } from "../../common/errors/AppError.js";
import { formatInTimeZone } from "date-fns-tz";
import { getDayOfWeek, timeToMinutes, validateTimezone } from "../availability/availability.helper.js";

export class AppointmentRepository implements IAppointmentRepository {
    async create(data: ICreateAppointmentData): Promise<Appointment> {
        const startAt = new Date(data.startAt);

        return prisma.$transaction(async (tx) => {
            const [contact, service, staff, settings] = await Promise.all([
                tx.contact.findFirst({
                    where: {
                        id: data.contactId,
                        organizationId: data.organizationId,
                    },
                }),

                tx.service.findFirst({
                    where: {
                        id: data.serviceId,
                        organizationId: data.organizationId,
                        isActive: true,
                    },
                }),

                tx.staff.findFirst({
                    where: {
                        id: data.staffId,
                        organizationId: data.organizationId,
                        isActive: true,
                    },
                }),

                tx.organizationSettings.findUnique({
                    where: {
                        organizationId: data.organizationId,
                    },
                }),
            ]);

            if (!contact) {
                throw new AppError("Contact not found", 404);
            }

            if (!service) {
                throw new AppError("Active service not found", 404);
            }

            if (!staff) {
                throw new AppError("Active staff member not found", 404);
            }

            if (!settings) {
                throw new AppError(
                    "Organization settings are not configured",
                    500,
                    false
                );
            }

            const assignment = await tx.staffService.findUnique({
                where: {
                    staffId_serviceId: {
                        staffId: staff.id,
                        serviceId: service.id,
                    },
                },
            });

            if (!assignment) {
                throw new AppError("Staff member is not assigned to this service", 400);
            }

            if (startAt <= new Date()) {
                throw new AppError("Cannot book an appointment in the past", 400);
            }

            const endAt = new Date(
                startAt.getTime() + service.durationMinutes * 60_000
            );

            const timezone = settings.timezone;

            validateTimezone(timezone);

            const localDate = formatInTimeZone(startAt, timezone, "yyyy-MM-dd");

            const localEndDate = formatInTimeZone(endAt, timezone, "yyyy-MM-dd");

            if (localDate !== localEndDate) {
                throw new AppError("Appointment must end on the same working day", 400);
            }

            const dayOfWeek = getDayOfWeek(localDate);

            const [organizationHours, staffHours] = await Promise.all([
                tx.organizationWorkingHour.findUnique({
                    where: {
                        organizationId_dayOfWeek: {
                        organizationId: data.organizationId,
                        dayOfWeek,
                        },
                    },
                }),

                tx.staffWorkingHour.findFirst({
                    where: {
                        staffId: staff.id,
                        dayOfWeek,
                    },
                }),
            ]);

            if (!organizationHours || organizationHours.isClosed) {
                throw new AppError("Organization is closed on this day", 409);
            }

            if (
                !staffHours ||
                !staffHours.isWorking ||
                !staffHours.startTime ||
                !staffHours.endTime
            ) {
                throw new AppError("Staff member is not working on this day", 409);
            }

            const startMinute = timeToMinutes(
                formatInTimeZone(startAt, timezone, "HH:mm")
            );

            const endMinute = timeToMinutes(
                formatInTimeZone(endAt, timezone, "HH:mm")
            );

            const availableStart = Math.max(
                timeToMinutes(organizationHours.openTime),
                timeToMinutes(staffHours.startTime)
            );

            const availableEnd = Math.min(
                timeToMinutes(organizationHours.closeTime),
                timeToMinutes(staffHours.endTime)
            );

            if (
                startMinute < availableStart ||
                endMinute > availableEnd ||
                endMinute <= startMinute
            ) {
                throw new AppError("Appointment is outside working hours", 409);
            }

            if (
                startAt.getUTCSeconds() !== 0 ||
                startAt.getUTCMilliseconds() !== 0 ||
                (startMinute - availableStart) % 15 !== 0 ||
                endMinute - startMinute !== service.durationMinutes
            ) {
                throw new AppError("Invalid appointment time slot", 400);
            }

            if (Boolean(staffHours.breakStart) !== Boolean(staffHours.breakEnd)) {
                throw new AppError("Invalid staff break configuration", 409);
            }

            if (staffHours.breakStart && staffHours.breakEnd) {
                const breakStart = timeToMinutes(staffHours.breakStart);

                const breakEnd = timeToMinutes(staffHours.breakEnd);

                if (
                    breakEnd <= breakStart ||
                    breakStart < timeToMinutes(staffHours.startTime) ||
                    breakEnd > timeToMinutes(staffHours.endTime)
                ) {
                    throw new AppError("Invalid staff break configuration", 409);
                }

                if (startMinute < breakEnd && endMinute > breakStart) {
                    throw new AppError("Appointment overlaps staff break", 409);
                }
            }

        const conflict = await tx.appointment.findFirst({
                where: {
                    organizationId: data.organizationId,
                    staffId: staff.id,
                    status: {
                        in: [AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED],
                    },
                    startAt: { lt: endAt },
                    endAt: { gt: startAt },
                },
                select: {
                    id: true,
                },
            });

            if (conflict) {
                throw new AppError(
                    "Staff member already has an overlapping appointment",
                    409
                );
            }

            return tx.appointment.create({
                data: {
                    organizationId: data.organizationId,
                    contactId: contact.id,
                    serviceId: service.id,
                    staffId: staff.id,

                    startAt,
                    endAt,

                    serviceName: service.name,
                    durationMinutes: service.durationMinutes,
                    price: service.price,

                    customerNote: data.customerNote ?? null,
                    idempotencyKey: data.idempotencyKey ?? null,

                    status: AppointmentStatus.PENDING,
                },
            });
        });
    }

    async findById(
        organizationId: string,
        appointmentId: string
    ): Promise<Appointment | null> {
        return prisma.appointment.findFirst({
            where: {
                id: appointmentId,
                organizationId,
            },
        });
    }

    async findByIdempotencyKey(
        organizationId: string,
        idempotencyKey: string
    ): Promise<Appointment | null> {
        return prisma.appointment.findUnique({
            where: {
                organizationId_idempotencyKey: {
                organizationId,
                idempotencyKey,
                },
            },
        });
    }

    async list(input: IListAppointmentsInput): Promise<{
        items: Appointment[];
        total: number;
    }> {
        const { organizationId, query } = input;

        const where: Prisma.AppointmentWhereInput = {
            organizationId,

            ...(query.status ? { status: query.status } : {}),
            ...(query.staffId ? { staffId: query.staffId } : {}),
            ...(query.contactId ? { contactId: query.contactId } : {}),

            ...(query.from || query.to
                ? {
                    startAt: {
                    ...(query.from ? { gte: new Date(query.from) } : {}),
                    ...(query.to ? { lte: new Date(query.to) } : {}),
                    },
                }
                : {}),
            };

        const [items, total] = await prisma.$transaction([
            prisma.appointment.findMany({
                where,
                orderBy: { startAt: "asc" },
                skip: (query.page - 1) * query.limit,
                take: query.limit,
        }),

            prisma.appointment.count({ where }),
        ]);

        return { items, total };
    }

    async updateStatus(
        data: IUpdateAppointmentStatusData,
    ): Promise<Appointment | null> {
        const result = await prisma.appointment.updateManyAndReturn({
            where: {
                id: data.appointmentId,
                organizationId: data.organizationId,
                status: data.expectedStatus,
            },
            data: {
                status: data.data.status,

                ...(data.data.status === AppointmentStatus.CANCELLED
                    ? {
                        cancellationReason:
                            data.data.cancellationReason ?? null,
                    }
                    : {}),
            },
        });

        return result[0] ?? null;
    }
}
