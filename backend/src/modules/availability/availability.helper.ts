import { DayOfWeek } from "@prisma/client";
import { fromZonedTime, formatInTimeZone } from "date-fns-tz";
import { AppError } from "../../common/errors/AppError.js";

const DAY_MAP: Record<number, DayOfWeek> = {
    0: DayOfWeek.SUNDAY,
    1: DayOfWeek.MONDAY,
    2: DayOfWeek.TUESDAY,
    3: DayOfWeek.WEDNESDAY,
    4: DayOfWeek.THURSDAY,
    5: DayOfWeek.FRIDAY,
    6: DayOfWeek.SATURDAY,
};

export function getDayOfWeek(date: string): DayOfWeek {
    const utcDate = new Date(`${date}T00:00:00.000Z`);

    return DAY_MAP[utcDate.getUTCDay()];
}

export function validateTimezone(timezone: string): void {
    try {
        new Intl.DateTimeFormat("en-US", {
            timeZone: timezone,
        });
    } catch {
        throw new AppError(
            "Invalid organization timezone",
            500,
            false,
        );
    }
}

export function localTimeToUtc(
    date: string,
    time: string,
    timezone: string,
): Date {
    return fromZonedTime(
        `${date}T${time}:00`,
        timezone,
    );
}

export function getNextDate(date: string): string {
    const nextDate = new Date(`${date}T00:00:00.000Z`);

    nextDate.setUTCDate(nextDate.getUTCDate() + 1);

    return nextDate.toISOString().slice(0, 10);
}

export function getLocalDayBounds(
    date: string,
    timezone: string,
): {
    dayStart: Date;
    dayEnd: Date;
} {
    validateTimezone(timezone);

    return {
        dayStart: localTimeToUtc(
            date,
            "00:00",
            timezone,
        ),

        dayEnd: localTimeToUtc(
            getNextDate(date),
            "00:00",
            timezone,
        ),
    };
}

export function isValidLocalTime(
    utcDate: Date,
    date: string,
    time: string,
    timezone: string,
): boolean {
    if (!Number.isFinite(utcDate.getTime())) {
        return false;
    }

    return (
        formatInTimeZone(
            utcDate,
            timezone,
            "yyyy-MM-dd'T'HH:mm",
        ) === `${date}T${time}`
    );
}

export function timeToMinutes(time: string): number {
    const match =
        /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);

    if (!match) {
        throw new AppError(
            `Invalid working hours time: ${time}`,
            500,
            false,
        );
    }

    return Number(match[1]) * 60 + Number(match[2]);
}

export function minutesToTime(minutes: number): string {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;

    return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}