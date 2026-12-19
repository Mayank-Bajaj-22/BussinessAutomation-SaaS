import {
    AppointmentStatus,
    DayOfWeek,
} from "@prisma/client";

import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../common/errors/AppError.js";

import {
    AvailabilityData,
    IAvailabilityRepository,
} from "./availability.repository.interface.js";

import {
    getLocalDayBounds,
} from "./availability.helper.js";

export class AvailabilityRepository
    implements IAvailabilityRepository {

    async getAvailabilityData(
        organizationId: string,
        serviceId: string,
        dayOfWeek: DayOfWeek,
        date: string,
    ): Promise<AvailabilityData> {

        const [settings, organizationHours, service] =
            await Promise.all([
                prisma.organizationSettings.findUnique({
                    where: {
                        organizationId,
                    },
                    select: {
                        timezone: true,
                    },
                }),

                prisma.organizationWorkingHour.findUnique({
                    where: {
                        organizationId_dayOfWeek: {
                            organizationId,
                            dayOfWeek,
                        },
                    },
                    select: {
                        openTime: true,
                        closeTime: true,
                        isClosed: true,
                    },
                }),

                prisma.service.findFirst({
                    where: {
                        id: serviceId,
                        organizationId,
                    },
                    select: {
                        id: true,
                        name: true,
                        durationMinutes: true,
                        isActive: true,

                        staffMembers: {
                            where: {
                                staff: {
                                    organizationId,
                                    isActive: true,
                                },
                            },
                            select: {
                                staff: {
                                    select: {
                                        id: true,
                                        name: true,
                                        isActive: true,

                                        workingHours: {
                                            where: {
                                                dayOfWeek,
                                            },
                                            select: {
                                                dayOfWeek: true,
                                                isWorking: true,
                                                startTime: true,
                                                endTime: true,
                                                breakStart: true,
                                                breakEnd: true,
                                            },
                                        },
                                    },
                                },
                            },
                        },
                    },
                }),
            ]);

        if (!settings) {
            throw new AppError(
                "Organization settings are not configured",
                500,
                false,
            );
        }

        const { dayStart, dayEnd } = getLocalDayBounds(
            date,
            settings.timezone,
        );

        const staffIds =
            service?.staffMembers.map(
                (member) => member.staff.id,
            ) ?? [];

        const appointments =
            service?.isActive &&
            organizationHours &&
            !organizationHours.isClosed &&
            staffIds.length > 0

                ? await prisma.appointment.findMany({
                    where: {
                        organizationId,

                        staffId: {
                            in: staffIds,
                        },

                        status: {
                            in: [
                                AppointmentStatus.PENDING,
                                AppointmentStatus.CONFIRMED,
                            ],
                        },

                        startAt: {
                            lt: dayEnd,
                        },

                        endAt: {
                            gt: dayStart,
                        },
                    },

                    select: {
                        id: true,
                        staffId: true,
                        startAt: true,
                        endAt: true,
                        status: true,
                    },
                })

                : [];

        return {
            timezone: settings.timezone,
            organizationHours,
            service,
            appointments,
        };
    }
}