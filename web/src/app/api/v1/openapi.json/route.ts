import { openapi } from "@/lib/openapi";

/** The API description, for Postman, Swagger and code generators. No key needed. */
export function GET() {
  return Response.json(openapi);
}
