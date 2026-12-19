import { DayOfWeek } from "@prisma/client";

import {
    AvailabilityAppointment,
    IAvailabilityRepository,
} from "./availability.repository.interface.js";

import {
    getDayOfWeek,
    localTimeToUtc,
    minutesToTime,
    timeToMinutes,
    isValidLocalTime,
} from "./availability.helper.js";

import { AppError } from "../../common/errors/AppError.js";

const SLOT_INTERVAL_MINUTES = 15;

interface GetAvailabilityInput {
    organizationId: string;
    serviceId: string;
    date: string;
}

interface AvailabilitySlot {
    staffId: string;
    staffName: string;
    startAt: string;
    endAt: string;
    localStartTime: string;
    localEndTime: string;
}

export class AvailabilityService {
    constructor(
        private readonly availabilityRepo:
            IAvailabilityRepository,
    ) {}

    async getAvailableSlots(
        input: GetAvailabilityInput,
    ) {
        const {
            organizationId,
            serviceId,
            date,
        } = input;

        const dayOfWeek: DayOfWeek =
            getDayOfWeek(date);

        const data =
            await this.availabilityRepo.getAvailabilityData(
                organizationId,
                serviceId,
                dayOfWeek,
                date,
            );

        const {
            timezone,
            organizationHours,
            service,
            appointments,
        } = data;

        if (!service || !service.isActive) {
            throw new AppError(
                "Service not found or inactive",
                404,
            );
        }

        const slots: AvailabilitySlot[] = [];

        const result = {
            date,
            timezone,
            service: {
                id: service.id,
                name: service.name,
                durationMinutes: service.durationMinutes,
            },
            slots,
        };

        // Closed organization or missing working hours.
        if (
            !organizationHours ||
            organizationHours.isClosed
        ) {
            return result;
        }

        if (
            !Number.isInteger(service.durationMinutes) ||
            service.durationMinutes <= 0
        ) {
            throw new AppError(
                "Invalid service duration",
                500,
                false,
            );
        }

        const orgOpen = timeToMinutes(
            organizationHours.openTime,
        );

        const orgClose = timeToMinutes(
            organizationHours.closeTime,
        );

        if (orgClose <= orgOpen) {
            throw new AppError(
                "Invalid organization working hours",
                500,
                false,
            );
        }

        const now = new Date();

        // Group appointments by staff ID.
        const appointmentsByStaff = new Map<
            string,
            AvailabilityAppointment[]
        >();

        for (const appointment of appointments) {
            const existing =
                appointmentsByStaff.get(
                    appointment.staffId,
                ) ?? [];

            existing.push(appointment);

            appointmentsByStaff.set(
                appointment.staffId,
                existing,
            );
        }

        for (const member of service.staffMembers) {
            const staff = member.staff;

            if (!staff.isActive) continue;

            const schedule = staff.workingHours[0];

            if (
                !schedule ||
                !schedule.isWorking ||
                !schedule.startTime ||
                !schedule.endTime
            ) {
                continue;
            }

            const staffOpen = timeToMinutes(
                schedule.startTime,
            );

            const staffClose = timeToMinutes(
                schedule.endTime,
            );

            if (staffClose <= staffOpen) continue;

            // Intersection of organization and staff hours.
            const availableStart = Math.max(
                orgOpen,
                staffOpen,
            );

            const availableEnd = Math.min(
                orgClose,
                staffClose,
            );

            if (availableEnd <= availableStart) {
                continue;
            }

            const breakStart = schedule.breakStart
                ? timeToMinutes(schedule.breakStart)
                : null;

            const breakEnd = schedule.breakEnd
                ? timeToMinutes(schedule.breakEnd)
                : null;

            // Reject inconsistent break configuration.
            if (
                (breakStart === null) !==
                (breakEnd === null)
            ) {
                continue;
            }

            if (
                breakStart !== null &&
                breakEnd !== null &&
                (
                    breakEnd <= breakStart ||
                    breakStart < staffOpen ||
                    breakEnd > staffClose
                )
            ) {
                continue;
            }

            const staffAppointments =
                appointmentsByStaff.get(staff.id) ?? [];

            for (
                let startMinute = availableStart;

                startMinute + service.durationMinutes
                    <= availableEnd;

                startMinute += SLOT_INTERVAL_MINUTES
            ) {
                const endMinute =
                    startMinute + service.durationMinutes;

                // Reject slots overlapping staff break.
                if (
                    breakStart !== null &&
                    breakEnd !== null &&
                    startMinute < breakEnd &&
                    endMinute > breakStart
                ) {
                    continue;
                }

                const localStart =
                    minutesToTime(startMinute);

                const localEnd =
                    minutesToTime(endMinute);

                const startAt = localTimeToUtc(
                    date,
                    localStart,
                    timezone,
                );

                const endAt = localTimeToUtc(
                    date,
                    localEnd,
                    timezone,
                );

                // Reject nonexistent local times during DST.
                if (
                    !isValidLocalTime(
                        startAt,
                        date,
                        localStart,
                        timezone,
                    ) ||
                    !isValidLocalTime(
                        endAt,
                        date,
                        localEnd,
                        timezone,
                    )
                ) {
                    continue;
                }

                // Ensure actual elapsed duration is correct.
                const actualDuration =
                    (
                        endAt.getTime() -
                        startAt.getTime()
                    ) / 60_000;

                if (
                    actualDuration !==
                    service.durationMinutes
                ) {
                    continue;
                }

                // Reject past slots.
                if (startAt <= now) continue;

                // Reject overlapping appointments.
                const hasConflict =
                    staffAppointments.some(
                        (appointment) =>
                            startAt < appointment.endAt &&
                            endAt > appointment.startAt,
                    );

                if (hasConflict) continue;

                slots.push({
                    staffId: staff.id,
                    staffName: staff.name,
                    startAt: startAt.toISOString(),
                    endAt: endAt.toISOString(),
                    localStartTime: localStart,
                    localEndTime: localEnd,
                });
            }
        }

        slots.sort(
            (a, b) =>
                new Date(a.startAt).getTime() -
                new Date(b.startAt).getTime() ||
                a.staffId.localeCompare(b.staffId),
        );

        return result;
    }
}