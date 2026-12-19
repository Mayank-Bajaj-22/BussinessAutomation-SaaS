import { NextFunction, Request, Response } from "express";
import { env } from "../../config/env.config.js";
import { ZodError } from "zod";
import { AppError } from "../errors/AppError.js";

export const globalErrorHandler = (
    err: any,
    req: Request,
    res: Response,
    next: NextFunction,
) => {
    if (res.headersSent) {
        return next(err);
    }

    if (err instanceof ZodError) {
        const message = err.issues
            .map((issue) => {
                const path = issue.path.length > 0
                    ? issue.path.join(".")
                    : "request";

                return `${path}: ${issue.message}`;
            })
            .join(", ");

        err = new AppError(message, 400);
    }

    const error = {
        ...err,
        message: err.message,
        stack: err.stack,
        statusCode: err.statusCode || 500,
        status: err.status || "error",
    };

    if (env.NODE_ENV === "development") {
        return res.status(error.statusCode).json({
            status: error.status,
            message: error.message,
            stack: error.stack,
            error,
        });
    }

    if (error.isOperational) {
        return res.status(error.statusCode).json({
            status: error.status,
            message: error.message,
        });
    }

    return res.status(500).json({
        success: false,
        message: "Something went wrong",
    });
}