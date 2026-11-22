import { NextResponse } from "next/server";
import { z } from "zod";
import { AppError, ValidationError } from "./errors";

/** Wraps a route handler: returns its result as JSON and maps errors to status codes. */
export function handle<Args extends unknown[]>(fn: (...args: Args) => Promise<unknown>) {
  return async (...args: Args) => {
    try {
      const result = await fn(...args);
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true });
    } catch (err) {
      if (err instanceof AppError) {
        return NextResponse.json({ error: { code: err.code, message: err.message, details: err.details } }, { status: err.status });
      }
      console.error(err);
      return NextResponse.json({ error: { code: "internal_error", message: "Something went wrong" } }, { status: 500 });
    }
  };
}

export async function parseBody<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new ValidationError("Request body must be JSON");
  }
  return parse(schema, json);
}

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new ValidationError("Invalid input", z.flattenError(result.error));
  return result.data;
}

/** Parses a numeric route param such as `[id]`. */
export function idParam(value: string) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new ValidationError("Invalid id");
  return id;
}
